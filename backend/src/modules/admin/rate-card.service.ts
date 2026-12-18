import { z } from 'zod';
import { prisma, type DbClient } from '../../lib/prisma';
import { AuditAction } from '../../types';
import { ConflictError, AuthorizationError, NotFoundError, ValidationError } from '../../utils/errors';

/**
 * P1A-2 Phase A: Rate Card lifecycle / approval / audit integrity.
 * Approved cards are immutable through this service. Archive, replace,
 * effective-date policy and order snapshots are later phases.
 */
const optionalCode = z.string().trim().min(1).max(120).nullable().optional();
const optionalQuantity = z.number().int().positive().max(100000000).nullable().optional();
const optionalDate = z.union([z.string().datetime({ offset: true }), z.date()]).nullable().optional()
  .transform((v) => (v == null ? v : new Date(v)));

const cardFields = {
  productId: z.string().trim().min(1).max(120),
  materialCode: z.string().trim().min(1).max(120),
  unitPrice: z.union([z.number(), z.string()]).transform(Number)
    .pipe(z.number().finite().positive().max(100000000)),
  currency: z.literal('EGP').optional(),
  minQuantity: optionalQuantity,
  maxQuantity: optionalQuantity,
  variantId: optionalCode,
  sizeCode: optionalCode,
  validFrom: optionalDate,
  validUntil: optionalDate,
};
const createSchema = z.object(cardFields).strict();
const updateSchema = z.object(cardFields).partial().strict()
  .refine((v) => Object.keys(v).length > 0, 'At least one field is required');

type CardInput = z.infer<typeof createSchema>;
type CardPatch = z.infer<typeof updateSchema>;

function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    throw new ValidationError(result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  }
  return result.data;
}
function validateMerged(v: {
  minQuantity?: number | null; maxQuantity?: number | null;
  validFrom?: Date | null; validUntil?: Date | null;
}) {
  if (v.minQuantity != null && v.maxQuantity != null && v.minQuantity > v.maxQuantity) {
    throw new ValidationError('minQuantity must not exceed maxQuantity');
  }
  if (v.validFrom && v.validUntil && v.validFrom >= v.validUntil) {
    throw new ValidationError('validFrom must be before validUntil');
  }
}
async function audit(tx: DbClient, actorId: string, card: any, operation: string,
  oldStatus: string | null, reason?: string | null) {
  await tx.auditLog.create({
    data: {
      userId: actorId,
      action: AuditAction.RATE_CARD_CHANGED,
      resource: `rate-card:${card.id}`,
      details: {
        operation, oldStatus, newStatus: card.status, reason: reason ?? null,
        productId: card.productId, materialCode: card.materialCode,
        unitPrice: String(card.unitPrice), currency: card.currency,
        minQuantity: card.minQuantity, maxQuantity: card.maxQuantity,
        variantId: card.variantId, sizeCode: card.sizeCode,
        validFrom: card.validFrom?.toISOString?.() ?? card.validFrom ?? null,
        validUntil: card.validUntil?.toISOString?.() ?? card.validUntil ?? null,
        createdById: card.createdById,
      } as any,
    },
  });
}
async function requireProduct(tx: DbClient, productId: string) {
  const product = await tx.product.findUnique({ where: { id: productId } });
  if (!product) throw new NotFoundError('Product');
}

export async function createRateCard(actorId: string, body: unknown) {
  const input: CardInput = parse(createSchema, body);
  validateMerged(input);
  return prisma.$transaction(async (tx) => {
    await requireProduct(tx, input.productId);
    const card = await tx.rateCard.create({
      data: { ...input, currency: 'EGP', status: 'draft', createdById: actorId },
    });
    await audit(tx, actorId, card, 'create', null);
    return card;
  });
}

async function transition(
  actorId: string, id: string, operation: string,
  allowed: string[], data: Record<string, unknown>,
  guard: (card: any) => void, reason?: string | null,
) {
  return prisma.$transaction(async (tx) => {
    const card = await tx.rateCard.findUnique({ where: { id } });
    if (!card) throw new NotFoundError('Rate card');
    if (!allowed.includes(card.status)) {
      const code = operation === 'submit' ? 'RATE_CARD_NOT_SUBMITTABLE'
        : operation === 'withdraw' ? 'RATE_CARD_NOT_WITHDRAWABLE' : 'RATE_CARD_NOT_PENDING';
      throw new ConflictError(`${code}:${card.status}`);
    }
    guard(card);
    // Conditional update is the concurrency boundary: a racing transition
    // changes status first, so this update matches zero rows and the whole
    // transaction (including any audit row) is abandoned.
    const result = await tx.rateCard.updateMany({
      where: { id, status: card.status }, data: data as any,
    });
    if (result.count !== 1) throw new ConflictError('RATE_CARD_CONCURRENT_TRANSITION');
    const updated = { ...card, ...data };
    await audit(tx, actorId, updated, operation, card.status, reason);
    return updated;
  });
}

export async function updateRateCard(actorId: string, id: string, body: unknown) {
  const patch: CardPatch = parse(updateSchema, body);
  return prisma.$transaction(async (tx) => {
    const card = await tx.rateCard.findUnique({ where: { id } });
    if (!card) throw new NotFoundError('Rate card');
    if (card.createdById !== actorId) throw new AuthorizationError('Only the creator can edit this rate card');
    if (card.status !== 'draft' && card.status !== 'rejected') {
      throw new ConflictError(`RATE_CARD_NOT_EDITABLE:${card.status}`);
    }
    if (patch.productId && patch.productId !== card.productId) await requireProduct(tx, patch.productId);
    validateMerged({ ...card, ...patch });
    const data: Record<string, unknown> = { ...patch, currency: 'EGP' };
    if (card.status === 'rejected') {
      // Editing a rejected card returns it to draft; rejection history
      // remains in the audit log.
      data.status = 'draft';
      data.rejectReason = null; data.rejectedById = null; data.rejectedAt = null;
    }
    const result = await tx.rateCard.updateMany({
      where: { id, status: card.status, createdById: actorId }, data: data as any,
    });
    if (result.count !== 1) throw new ConflictError('RATE_CARD_CONCURRENT_TRANSITION');
    const updated = { ...card, ...data };
    await audit(tx, actorId, updated, 'update', card.status);
    return updated;
  });
}

export const submitRateCard = (actorId: string, id: string) =>
  transition(actorId, id, 'submit', ['draft', 'rejected'],
    { status: 'pending_approval', rejectReason: null, rejectedById: null, rejectedAt: null },
    () => undefined);

export const withdrawRateCard = (actorId: string, id: string, reason?: string) =>
  transition(actorId, id, 'withdraw', ['draft', 'pending_approval'],
    { status: 'withdrawn' },
    (card) => {
      if (card.createdById !== actorId) throw new AuthorizationError('Only the creator can withdraw this rate card');
    }, reason?.trim() || null);

export const approveRateCard = (actorId: string, id: string) =>
  transition(actorId, id, 'approve', ['pending_approval'],
    { status: 'approved', approvedById: actorId, approvedAt: new Date() },
    (card) => {
      if (card.createdById === actorId) throw new AuthorizationError('Creator cannot approve own rate card');
    });

export async function rejectRateCard(actorId: string, id: string, reason: unknown) {
  if (typeof reason !== 'string' || reason.trim().length === 0) {
    throw new ValidationError('Reject reason is required');
  }
  const trimmed = reason.trim();
  return transition(actorId, id, 'reject', ['pending_approval'],
    { status: 'rejected', rejectReason: trimmed, rejectedById: actorId, rejectedAt: new Date() },
    (card) => {
      if (card.createdById === actorId) throw new AuthorizationError('Creator cannot reject own rate card');
    }, trimmed);
}
