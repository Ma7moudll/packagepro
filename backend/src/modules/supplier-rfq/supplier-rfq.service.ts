import { prisma, type DbClient } from '../../lib/prisma';
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../utils/errors';
import { AuditAction, UserRole } from '../../types';
import { evaluateSupplierCosts } from '../supplier-cost/supplier-cost.service';
import { assertRequestTransition } from '../quotes/quote.service';
import {
  assertNoOverlap,
  validatePriceTierInput,
  type VendorPriceTierInput,
} from '../admin/vendor-supplier.service';

/**
 * Mission Stage 3 (roadmap step 3) — the supplier RFQ cycle.
 *
 * The cycle: a configuration with no approved supplier price
 * (the cost engine's RFQ_REQUIRED) → an admin opens an RFQ →
 * invitations go to ELIGIBLE vendors only (the engine's vendor
 * gates: active, verified, capability-matched, MOQ-met — the
 * engine is the single eligibility source) → each invited
 * vendor records ONE response (its own price, currency, lead
 * time, terms, and the response's own validity) → the admin
 * compares responses and decides. A response NEVER becomes a
 * price by itself: approval is an explicit admin action that
 * creates the VendorPriceTier it approves (the tier store stays
 * the single price store), writes the decision to the audit
 * log, and moves the RFQ to APPROVED. Rejection is recorded;
 * expiry is time-derived and persisted lazily on read (the
 * quote lifecycle's expireIfLapsed pattern).
 *
 * Isolation, by construction:
 * - A vendor reads only its own invitation + response. Another
 *   vendor's RFQ, invitation, or response is "not found" — a
 *   forged vendor id in any parameter grants nothing, because
 *   the vendor is always resolved from the caller's userId.
 * - A vendor never sees another vendor's price, and no margin
 *   exists anywhere in this module to leak.
 * - Nothing here is serialized to a customer: the customer
 *   quote-request projection (quote.service) carries no RFQ
 *   data, so no raw vendor response or supplier cost can reach
 *   a customer payload through this cycle.
 * - Creating an RFQ against a customer quote request moves the
 *   request REQUESTED/IN_REVIEW → SOURCING through the quote
 *   service's own transition table — SOURCING is reachable from
 *   this stage on, exactly as the lifecycle vocabulary intended.
 */

export const SUPPLIER_RFQ_STATUSES = ['OPEN', 'APPROVED', 'CLOSED', 'EXPIRED'] as const;

const MAX_SNAPSHOT_BYTES = 65536;
const PRICE_KEYS = ['price', 'unitPrice', 'totalPrice', 'marginRate', 'margin', 'unitCost', 'cost', 'amount'];
/** Evaluation reasons that are VENDOR-gate failures (the price
 *  side may still be open — those vendors are the RFQ audience). */
const GATE_REASONS = new Set([
  'VENDOR_INACTIVE',
  'VENDOR_SUSPENDED',
  'VENDOR_NOT_VERIFIED',
  'CAPABILITY_MISMATCH',
  'BELOW_VENDOR_MOQ',
]);

const iso = (value: Date | string | null | undefined): string | null =>
  value === null || value === undefined ? null : new Date(value).toISOString();

async function audit(
  tx: DbClient,
  actorUserId: string,
  action: AuditAction,
  resource: string,
  details: { old: unknown; new: unknown },
) {
  await tx.auditLog.create({
    data: {
      userId: actorUserId,
      action,
      resource,
      details: details as any,
      ipAddress: 'unknown',
      userAgent: 'unknown',
      success: true,
    },
  });
}

// ---------------------------------------------------------------------------
// Views (explicit projections — no raw ORM row leaves this module)
// ---------------------------------------------------------------------------

export interface SupplierRfqResponseAdminView {
  id: string;
  vendorId: string;
  companyName: string;
  unitCost: number;
  currency: string;
  leadTimeDays: number | null;
  terms: string | null;
  validUntil: string;
  status: string;
  approvedTierId: string | null;
  decidedById: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface SupplierRfqInvitationAdminView {
  id: string;
  vendorId: string;
  companyName: string;
  status: string;
  response: SupplierRfqResponseAdminView | null;
}

export interface SupplierRfqAdminView {
  id: string;
  quoteRequestId: string | null;
  orderId: string | null;
  productId: string | null;
  productSlug: string | null;
  materialCode: string | null;
  quantity: number;
  configuration: unknown;
  currency: string;
  status: string;
  responseDeadline: string | null;
  createdById: string;
  createdAt: string;
  updatedAt: string;
  invitations: SupplierRfqInvitationAdminView[];
}

export interface SupplierRfqVendorView {
  id: string;
  productId: string | null;
  productSlug: string | null;
  materialCode: string | null;
  quantity: number;
  configuration: unknown;
  currency: string;
  status: string;
  responseDeadline: string | null;
  createdAt: string;
  invitation: { id: string; status: string };
  myResponse: {
    id: string;
    unitCost: number;
    currency: string;
    leadTimeDays: number | null;
    terms: string | null;
    validUntil: string;
    status: string;
    createdAt: string;
  } | null;
}

type RfqRow = {
  id: string;
  quoteRequestId: string | null;
  orderId: string | null;
  productId: string | null;
  productSlug: string | null;
  materialCode: string | null;
  quantity: number;
  configuration: unknown;
  currency: string;
  status: string;
  responseDeadline: Date | string | null;
  createdById: string;
  createdAt: Date | string;
  updatedAt: Date | string;
};

type InvitationRow = {
  id: string;
  rfqId: string;
  vendorId: string;
  status: string;
  createdAt: Date | string;
  updatedAt: Date | string;
};

type ResponseRow = {
  id: string;
  invitationId: string;
  rfqId: string;
  vendorId: string;
  unitCost: unknown;
  currency: string;
  leadTimeDays: number | null;
  terms: string | null;
  validUntil: Date | string;
  status: string;
  approvedTierId: string | null;
  decidedById: string | null;
  decidedAt: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
};

function responseAdminView(row: ResponseRow, companyName: string): SupplierRfqResponseAdminView {
  return {
    id: row.id,
    vendorId: row.vendorId,
    companyName,
    unitCost: Number(row.unitCost),
    currency: row.currency,
    leadTimeDays: row.leadTimeDays ?? null,
    terms: row.terms ?? null,
    validUntil: iso(row.validUntil)!,
    status: row.status,
    approvedTierId: row.approvedTierId ?? null,
    decidedById: row.decidedById ?? null,
    decidedAt: iso(row.decidedAt),
    createdAt: iso(row.createdAt)!,
  };
}

async function loadRfq(id: string): Promise<RfqRow> {
  const row = await prisma.supplierRfq.findUnique({ where: { id } });
  if (!row) throw new NotFoundError('Supplier RFQ');
  return row as RfqRow;
}

async function loadInvitations(rfqId: string): Promise<InvitationRow[]> {
  const rows = await prisma.supplierRfqInvitation.findMany({
    where: { rfqId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return rows as InvitationRow[];
}

async function loadResponses(rfqId: string): Promise<ResponseRow[]> {
  const rows = await prisma.supplierRfqResponse.findMany({
    where: { rfqId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return rows as ResponseRow[];
}

async function companyName(vendorId: string): Promise<string> {
  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });
  return vendor ? (vendor as { companyName: string }).companyName : '';
}

/** Time-derived expiry, persisted on read (the expireIfLapsed
 *  pattern): an OPEN RFQ past its response deadline lapses with
 *  its outstanding invitations; a PENDING response past its own
 *  validity lapses. No audit row: expiry is not an actor's
 *  decision. Returns the fresh RFQ row. */
async function expireRfqIfLapsed(row: RfqRow, now: Date): Promise<RfqRow> {
  let current = row;
  if (
    current.status === 'OPEN' &&
    current.responseDeadline !== null &&
    now.getTime() > new Date(current.responseDeadline).getTime()
  ) {
    await prisma.$transaction(async (tx) => {
      await tx.supplierRfq.update({ where: { id: current.id }, data: { status: 'EXPIRED' } });
      await tx.supplierRfqInvitation.updateMany({
        where: { rfqId: current.id, status: 'INVITED' },
        data: { status: 'EXPIRED' },
      });
    });
    current = await loadRfq(current.id);
  }
  const responses = await loadResponses(current.id);
  for (const response of responses) {
    if (response.status === 'PENDING' && now.getTime() > new Date(response.validUntil).getTime()) {
      await prisma.supplierRfqResponse.update({
        where: { id: response.id },
        data: { status: 'EXPIRED' },
      });
    }
  }
  return current;
}

async function adminView(row: RfqRow): Promise<SupplierRfqAdminView> {
  const invitations = await loadInvitations(row.id);
  const responses = await loadResponses(row.id);
  const byInvitation = new Map(responses.map((response) => [response.invitationId, response]));
  const views: SupplierRfqInvitationAdminView[] = [];
  for (const invitation of invitations) {
    const name = await companyName(invitation.vendorId);
    const response = byInvitation.get(invitation.id) ?? null;
    views.push({
      id: invitation.id,
      vendorId: invitation.vendorId,
      companyName: name,
      status: invitation.status,
      response: response ? responseAdminView(response, name) : null,
    });
  }
  return {
    id: row.id,
    quoteRequestId: row.quoteRequestId ?? null,
    orderId: row.orderId ?? null,
    productId: row.productId ?? null,
    productSlug: row.productSlug ?? null,
    materialCode: row.materialCode ?? null,
    quantity: row.quantity,
    configuration: row.configuration,
    currency: row.currency,
    status: row.status,
    responseDeadline: iso(row.responseDeadline),
    createdById: row.createdById,
    createdAt: iso(row.createdAt)!,
    updatedAt: iso(row.updatedAt)!,
    invitations: views,
  };
}

async function requireVendorByUser(userId: string) {
  const vendor = await prisma.vendor.findUnique({ where: { userId } });
  if (!vendor) throw new NotFoundError('Vendor');
  return vendor as { id: string; companyName: string };
}

async function loadOwnInvitation(userId: string, rfqId: string) {
  const vendor = await requireVendorByUser(userId);
  const invitation = await prisma.supplierRfqInvitation.findUnique({
    where: { rfqId_vendorId: { rfqId, vendorId: vendor.id } },
  });
  if (!invitation) throw new NotFoundError('Supplier RFQ');
  return { vendor, invitation: invitation as InvitationRow };
}

// ---------------------------------------------------------------------------
// Create (admin): spec + eligible recipients, one transaction
// ---------------------------------------------------------------------------

export interface CreateSupplierRfqInput {
  quoteRequestId: string | null;
  orderId: string | null;
  productId: string | null;
  productSlug: string | null;
  materialCode: string | null;
  quantity: number;
  configuration: Record<string, unknown>;
  currency: string;
  responseDeadline: Date | null;
  vendorIds: string[] | null;
}

const CREATE_KEYS = [
  'quoteRequestId',
  'orderId',
  'productId',
  'productSlug',
  'materialCode',
  'quantity',
  'configuration',
  'currency',
  'responseDeadline',
  'vendorIds',
];

export function validateCreateSupplierRfqInput(
  input: unknown,
  now: Date = new Date(),
): CreateSupplierRfqInput {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('an RFQ body must be an object');
  }
  const raw = input as Record<string, unknown>;
  for (const key of Object.keys(raw)) {
    if (!CREATE_KEYS.includes(key)) {
      throw new ValidationError(`field not accepted on an RFQ: ${key}`);
    }
  }
  const refText = (value: unknown, field: string, max: number): string | null => {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || value.length > max) {
      throw new ValidationError(`${field} must be a string of at most ${max} characters`);
    }
    return value;
  };
  const quoteRequestId = refText(raw.quoteRequestId, 'quoteRequestId', 100);
  const orderId = refText(raw.orderId, 'orderId', 100);
  const productId = refText(raw.productId, 'productId', 100);
  const productSlug = refText(raw.productSlug, 'productSlug', 200);
  const materialCode = refText(raw.materialCode, 'materialCode', 100);

  const quantity = raw.quantity;
  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1 || quantity > 10000000) {
    throw new ValidationError('quantity must be a positive integer');
  }
  if (productId === null && materialCode === null) {
    throw new ValidationError(
      'INSUFFICIENT_SPEC: an RFQ needs a product or a material to price against',
    );
  }

  const configuration = raw.configuration;
  if (configuration === null || typeof configuration !== 'object' || Array.isArray(configuration)) {
    throw new ValidationError('configuration must be an object — the specification snapshot being priced');
  }
  const snapshot = configuration as Record<string, unknown>;
  for (const key of Object.keys(snapshot)) {
    if (PRICE_KEYS.includes(key)) {
      throw new ValidationError(
        `configuration field not accepted: ${key} — a configuration carries specifications, never a price`,
      );
    }
  }
  if (JSON.stringify(snapshot).length > MAX_SNAPSHOT_BYTES) {
    throw new ValidationError(`configuration snapshot exceeds ${MAX_SNAPSHOT_BYTES} bytes`);
  }

  const currency = raw.currency ?? 'EGP';
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    throw new ValidationError('currency must be a three-letter ISO code (e.g. EGP)');
  }

  let responseDeadline: Date | null = null;
  if (raw.responseDeadline !== undefined && raw.responseDeadline !== null && raw.responseDeadline !== '') {
    responseDeadline = raw.responseDeadline instanceof Date ? raw.responseDeadline : new Date(raw.responseDeadline as string);
    if (Number.isNaN(responseDeadline.getTime())) {
      throw new ValidationError('responseDeadline must be a valid date');
    }
    if (responseDeadline.getTime() <= now.getTime()) {
      throw new ValidationError('responseDeadline must be in the future');
    }
  }

  let vendorIds: string[] | null = null;
  if (raw.vendorIds !== undefined && raw.vendorIds !== null) {
    if (!Array.isArray(raw.vendorIds) || raw.vendorIds.length < 1 || raw.vendorIds.length > 100) {
      throw new ValidationError('vendorIds must be an array of 1 to 100 vendor ids, or omitted');
    }
    vendorIds = raw.vendorIds.map((value, index) => {
      if (typeof value !== 'string' || value.length === 0 || value.length > 100) {
        throw new ValidationError(`vendorIds[${index}] must be a non-empty string`);
      }
      return value;
    });
    if (new Set(vendorIds).size !== vendorIds.length) {
      throw new ValidationError('vendorIds contains a duplicate');
    }
  }

  return {
    quoteRequestId,
    orderId,
    productId,
    productSlug,
    materialCode,
    quantity,
    configuration: snapshot,
    currency,
    responseDeadline,
    vendorIds,
  };
}

export async function createSupplierRfq(
  actor: { userId: string; role: UserRole },
  input: unknown,
  now: Date = new Date(),
): Promise<SupplierRfqAdminView> {
  if (actor.role !== 'ADMIN') {
    throw new AuthorizationError('Only admins can open a supplier RFQ');
  }
  const data = validateCreateSupplierRfqInput(input, now);

  if (data.productId !== null) {
    const product = await prisma.product.findUnique({ where: { id: data.productId } });
    if (!product) throw new ValidationError(`unknown productId: ${data.productId}`);
  }
  if (data.materialCode !== null) {
    const material = await prisma.material.findUnique({ where: { code: data.materialCode } });
    if (!material) throw new ValidationError(`unknown materialCode: ${data.materialCode}`);
  }
  let linkedRequest: { id: string; status: string } | null = null;
  if (data.quoteRequestId !== null) {
    const request = await prisma.quoteRequest.findUnique({ where: { id: data.quoteRequestId } });
    if (!request) throw new NotFoundError('Quote request');
    linkedRequest = request as { id: string; status: string };
    if (!['REQUESTED', 'IN_REVIEW', 'SOURCING'].includes(linkedRequest.status)) {
      throw new ValidationError(
        `a quote request in status ${linkedRequest.status} cannot enter sourcing`,
      );
    }
  }
  if (data.orderId !== null) {
    const order = await prisma.order.findUnique({ where: { id: data.orderId } });
    if (!order) throw new NotFoundError('Order');
  }

  // Resolve productSlug to the catalogue product so the matching
  // engine receives the product identity (DEC-1: product AND
  // material). An unknown slug is refused, never silently
  // downgraded to a material-only request.
  if (data.productSlug !== null && data.productId === null) {
    const product = await prisma.product.findUnique({
      where: { slug: data.productSlug },
      select: { id: true },
    });
    if (!product) {
      throw new ValidationError(`unknown productSlug: ${data.productSlug}`);
    }
    data.productId = product.id;
  }

  // Recipients: the engine's vendor gates are the single
  // eligibility source. A named vendor that fails a gate refuses
  // the whole creation by name; an unnamed list takes every
  // gate-passing vendor.
  const evaluation = await evaluateSupplierCosts({
    productId: data.productId,
    materialCode: data.materialCode,
    quantity: data.quantity,
    currency: data.currency,
    now,
  });
  const gatePassed = new Map(
    evaluation.evaluations
      .filter((entry) => !GATE_REASONS.has(entry.reason))
      .map((entry) => [entry.vendorId, entry]),
  );
  let recipients: string[];
  if (data.vendorIds !== null) {
    for (const vendorId of data.vendorIds) {
      const entry = evaluation.evaluations.find((candidate) => candidate.vendorId === vendorId);
      if (!entry) throw new NotFoundError('Vendor');
      if (GATE_REASONS.has(entry.reason)) {
        throw new ValidationError(
          `vendor ${vendorId} is not eligible for this RFQ: ${entry.reason} — ${entry.selectionReason}`,
        );
      }
    }
    recipients = data.vendorIds;
  } else {
    recipients = [...gatePassed.keys()];
    if (recipients.length === 0) {
      throw new ValidationError(
        'no eligible vendor can receive this RFQ (every vendor failed an eligibility gate)',
      );
    }
  }

  let created: RfqRow;
  await prisma.$transaction(async (tx) => {
    const row = await tx.supplierRfq.create({
      data: {
        quoteRequestId: data.quoteRequestId,
        orderId: data.orderId,
        productId: data.productId,
        productSlug: data.productSlug,
        materialCode: data.materialCode,
        quantity: data.quantity,
        configuration: data.configuration as any,
        currency: data.currency,
        status: 'OPEN',
        responseDeadline: data.responseDeadline,
        createdById: actor.userId,
      },
    });
    created = row as RfqRow;
    for (const vendorId of recipients) {
      await tx.supplierRfqInvitation.create({
        data: { rfqId: created.id, vendorId, status: 'INVITED' },
      });
    }
    if (linkedRequest && linkedRequest.status !== 'SOURCING') {
      assertRequestTransition(linkedRequest.status, 'SOURCING');
      await tx.quoteRequest.update({
        where: { id: linkedRequest.id },
        data: { status: 'SOURCING' },
      });
    }
    await audit(tx, actor.userId, AuditAction.SUPPLIER_RFQ_CREATED, `supplier-rfq:${created.id}`, {
      old: null,
      new: {
        status: 'OPEN',
        productId: data.productId,
        materialCode: data.materialCode,
        quantity: data.quantity,
        currency: data.currency,
        quoteRequestId: data.quoteRequestId,
        orderId: data.orderId,
        invitedVendorIds: recipients,
      },
    });
    // Phase B (F2): when this RFQ prices the alternative an
    // admin selected on an OPEN routing review for the same
    // order + product group, link it onto the review — the
    // review's record of which RFQ was opened to resolve it.
    // The link is bookkeeping only: it approves nothing.
    if (data.orderId !== null && data.productId !== null) {
      const product = await tx.product.findUnique({
        where: { id: data.productId },
        select: { productType: true },
      });
      if (product) {
        const review = await tx.supplierRoutingReview.findFirst({
          where: {
            orderId: data.orderId,
            productType: product.productType,
            status: 'OPEN',
            resolvedRfqId: null,
          },
        });
        if (
          review &&
          review.resolvedVendorId !== null &&
          recipients.includes(review.resolvedVendorId)
        ) {
          await tx.supplierRoutingReview.update({
            where: { id: review.id },
            data: { resolvedRfqId: created.id },
          });
        }
      }
    }
  });
  return adminView(created!);
}

// ---------------------------------------------------------------------------
// Admin reads + lifecycle
// ---------------------------------------------------------------------------

export function parseSupplierRfqListQuery(query: Record<string, unknown>): {
  page: number;
  limit: number;
  skip: number;
  status?: (typeof SUPPLIER_RFQ_STATUSES)[number];
} {
  const integer = (value: unknown, defaultValue: number) => {
    if (value === undefined) return defaultValue;
    if (typeof value !== 'string' || !/^\d+$/.test(value)) {
      throw new ValidationError('page and limit must be positive decimal integers');
    }
    return Number(value);
  };
  const page = integer(query.page, 1);
  const limit = integer(query.limit, 20);
  const skip = (page - 1) * limit;
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100 ||
    !Number.isSafeInteger(skip) ||
    skip > 2147483647
  ) {
    throw new ValidationError('Invalid page or limit: limit must be 1 to 100 and offset within supported range');
  }
  let status: (typeof SUPPLIER_RFQ_STATUSES)[number] | undefined;
  if (query.status !== undefined) {
    if (typeof query.status !== 'string' || !(SUPPLIER_RFQ_STATUSES as readonly string[]).includes(query.status)) {
      throw new ValidationError('Unknown list status');
    }
    status = query.status as (typeof SUPPLIER_RFQ_STATUSES)[number];
  }
  return { page, limit, skip, status };
}

export async function listSupplierRfqsAdmin(
  query: Record<string, unknown>,
  now: Date = new Date(),
): Promise<{ items: SupplierRfqAdminView[]; total: number; page: number; limit: number }> {
  const { page, limit, skip, status } = parseSupplierRfqListQuery(query);
  const where = status ? { status } : {};
  const [rows, total] = await Promise.all([
    prisma.supplierRfq.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip,
      take: limit,
    }),
    prisma.supplierRfq.count({ where }),
  ]);
  const items: SupplierRfqAdminView[] = [];
  for (const rawRow of rows as RfqRow[]) {
    const fresh = await expireRfqIfLapsed(rawRow, now);
    items.push(await adminView(fresh));
  }
  return { items, total, page, limit };
}

export async function getSupplierRfqAdmin(
  id: string,
  now: Date = new Date(),
): Promise<SupplierRfqAdminView> {
  const row = await loadRfq(id);
  const fresh = await expireRfqIfLapsed(row, now);
  return adminView(fresh);
}

export async function closeSupplierRfq(
  actor: { userId: string; role: UserRole },
  id: string,
  now: Date = new Date(),
): Promise<SupplierRfqAdminView> {
  if (actor.role !== 'ADMIN') {
    throw new AuthorizationError('Only admins can close a supplier RFQ');
  }
  const row = await expireRfqIfLapsed(await loadRfq(id), now);
  if (row.status !== 'OPEN') {
    throw new ConflictError(`a supplier RFQ in status ${row.status} cannot be closed`);
  }
  await prisma.$transaction(async (tx) => {
    await tx.supplierRfq.update({ where: { id }, data: { status: 'CLOSED' } });
    await audit(tx, actor.userId, AuditAction.SUPPLIER_RFQ_CLOSED, `supplier-rfq:${id}`, {
      old: { status: 'OPEN' },
      new: { status: 'CLOSED' },
    });
  });
  return getSupplierRfqAdmin(id, now);
}

// ---------------------------------------------------------------------------
// Vendor side: own invitations + own response only
// ---------------------------------------------------------------------------

function vendorView(
  row: RfqRow,
  invitation: InvitationRow,
  response: ResponseRow | null,
): SupplierRfqVendorView {
  return {
    id: row.id,
    productId: row.productId ?? null,
    productSlug: row.productSlug ?? null,
    materialCode: row.materialCode ?? null,
    quantity: row.quantity,
    configuration: row.configuration,
    currency: row.currency,
    status: row.status,
    responseDeadline: iso(row.responseDeadline),
    createdAt: iso(row.createdAt)!,
    invitation: { id: invitation.id, status: invitation.status },
    myResponse: response
      ? {
          id: response.id,
          unitCost: Number(response.unitCost),
          currency: response.currency,
          leadTimeDays: response.leadTimeDays ?? null,
          terms: response.terms ?? null,
          validUntil: iso(response.validUntil)!,
          status: response.status,
          createdAt: iso(response.createdAt)!,
        }
      : null,
  };
}

export async function listMySupplierRfqs(
  userId: string,
  now: Date = new Date(),
): Promise<SupplierRfqVendorView[]> {
  const vendor = await requireVendorByUser(userId);
  const invitations = (await prisma.supplierRfqInvitation.findMany({
    where: { vendorId: vendor.id },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  })) as InvitationRow[];
  const views: SupplierRfqVendorView[] = [];
  for (const invitation of invitations) {
    const row = await expireRfqIfLapsed(await loadRfq(invitation.rfqId), now);
    const freshInvitation = (await prisma.supplierRfqInvitation.findUnique({
      where: { id: invitation.id },
    })) as InvitationRow;
    const response = await prisma.supplierRfqResponse.findUnique({
      where: { invitationId: invitation.id },
    });
    views.push(vendorView(row, freshInvitation, (response as ResponseRow | null) ?? null));
  }
  return views;
}

export async function getMySupplierRfq(
  userId: string,
  rfqId: string,
  now: Date = new Date(),
): Promise<SupplierRfqVendorView> {
  const { invitation } = await loadOwnInvitation(userId, rfqId);
  const row = await expireRfqIfLapsed(await loadRfq(rfqId), now);
  const freshInvitation = (await prisma.supplierRfqInvitation.findUnique({
    where: { id: invitation.id },
  })) as InvitationRow;
  const response = await prisma.supplierRfqResponse.findUnique({
    where: { invitationId: invitation.id },
  });
  return vendorView(row, freshInvitation, (response as ResponseRow | null) ?? null);
}

export interface RespondSupplierRfqInput {
  unitCost: number;
  currency: string;
  leadTimeDays: number | null;
  terms: string | null;
  validUntil: Date;
}

const RESPOND_KEYS = ['unitCost', 'currency', 'leadTimeDays', 'terms', 'validUntil'];

export function validateRespondSupplierRfqInput(
  input: unknown,
  defaultCurrency: string,
  now: Date,
): RespondSupplierRfqInput {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new ValidationError('an RFQ response body must be an object');
  }
  const raw = input as Record<string, unknown>;
  for (const key of Object.keys(raw)) {
    if (!RESPOND_KEYS.includes(key)) {
      throw new ValidationError(`field not accepted on an RFQ response: ${key}`);
    }
  }
  const unitCost = raw.unitCost;
  if (typeof unitCost !== 'number' || !Number.isFinite(unitCost) || unitCost < 0) {
    throw new ValidationError('unitCost must be a number (0 or more)');
  }
  if (Math.round(unitCost * 100) / 100 !== unitCost) {
    throw new ValidationError('unitCost may have at most 2 decimal places');
  }
  const currency = raw.currency ?? defaultCurrency;
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    throw new ValidationError('currency must be a three-letter ISO code (e.g. EGP)');
  }
  const leadTimeDays = raw.leadTimeDays ?? null;
  if (leadTimeDays !== null && (typeof leadTimeDays !== 'number' || !Number.isInteger(leadTimeDays) || leadTimeDays < 0)) {
    throw new ValidationError('leadTimeDays must be a non-negative integer or null');
  }
  const terms = raw.terms ?? null;
  if (terms !== null && (typeof terms !== 'string' || terms.length > 5000)) {
    throw new ValidationError('terms must be a string of at most 5000 characters, or null');
  }
  if (raw.validUntil === undefined || raw.validUntil === null || raw.validUntil === '') {
    throw new ValidationError('validUntil is required — a response states its own validity');
  }
  const validUntil = raw.validUntil instanceof Date ? raw.validUntil : new Date(raw.validUntil as string);
  if (Number.isNaN(validUntil.getTime())) {
    throw new ValidationError('validUntil must be a valid date');
  }
  if (validUntil.getTime() <= now.getTime()) {
    throw new ValidationError('validUntil must be in the future');
  }
  return { unitCost, currency, leadTimeDays, terms, validUntil };
}

export async function respondToSupplierRfq(
  userId: string,
  rfqId: string,
  input: unknown,
  now: Date = new Date(),
): Promise<SupplierRfqVendorView> {
  const { vendor, invitation } = await loadOwnInvitation(userId, rfqId);
  const row = await expireRfqIfLapsed(await loadRfq(rfqId), now);
  if (row.status !== 'OPEN') {
    throw new ValidationError(`a supplier RFQ in status ${row.status} no longer accepts responses`);
  }
  const freshInvitation = (await prisma.supplierRfqInvitation.findUnique({
    where: { id: invitation.id },
  })) as InvitationRow;
  if (freshInvitation.status === 'DECLINED' || freshInvitation.status === 'EXPIRED') {
    throw new ValidationError(`an invitation in status ${freshInvitation.status} cannot be answered`);
  }
  const data = validateRespondSupplierRfqInput(input, row.currency, now);
  const existing = (await prisma.supplierRfqResponse.findUnique({
    where: { invitationId: invitation.id },
  })) as ResponseRow | null;
  if (existing && existing.status !== 'PENDING') {
    throw new ConflictError(
      `this response is ${existing.status} and can no longer be changed`,
    );
  }
  await prisma.$transaction(async (tx) => {
    if (existing) {
      await tx.supplierRfqResponse.update({
        where: { id: existing.id },
        data: {
          unitCost: data.unitCost,
          currency: data.currency,
          leadTimeDays: data.leadTimeDays,
          terms: data.terms,
          validUntil: data.validUntil,
        },
      });
    } else {
      await tx.supplierRfqResponse.create({
        data: {
          invitationId: invitation.id,
          rfqId: row.id,
          vendorId: vendor.id,
          unitCost: data.unitCost,
          currency: data.currency,
          leadTimeDays: data.leadTimeDays,
          terms: data.terms,
          validUntil: data.validUntil,
          status: 'PENDING',
        },
      });
    }
    await tx.supplierRfqInvitation.update({
      where: { id: invitation.id },
      data: { status: 'RESPONDED' },
    });
    await audit(tx, userId, AuditAction.SUPPLIER_RFQ_RESPONSE_RECORDED, `supplier-rfq:${row.id}`, {
      old: existing
        ? { unitCost: Number(existing.unitCost), currency: existing.currency, validUntil: iso(existing.validUntil) }
        : null,
      new: {
        vendorId: vendor.id,
        unitCost: data.unitCost,
        currency: data.currency,
        leadTimeDays: data.leadTimeDays,
        validUntil: data.validUntil.toISOString(),
      },
    });
  });
  return getMySupplierRfq(userId, rfqId, now);
}

export async function declineSupplierRfqInvitation(
  userId: string,
  rfqId: string,
  now: Date = new Date(),
): Promise<SupplierRfqVendorView> {
  const { invitation } = await loadOwnInvitation(userId, rfqId);
  const row = await expireRfqIfLapsed(await loadRfq(rfqId), now);
  const freshInvitation = (await prisma.supplierRfqInvitation.findUnique({
    where: { id: invitation.id },
  })) as InvitationRow;
  if (freshInvitation.status !== 'INVITED') {
    throw new ValidationError(
      `an invitation in status ${freshInvitation.status} cannot be declined`,
    );
  }
  if (row.status !== 'OPEN') {
    throw new ValidationError(`a supplier RFQ in status ${row.status} is no longer open`);
  }
  await prisma.supplierRfqInvitation.update({
    where: { id: invitation.id },
    data: { status: 'DECLINED' },
  });
  return getMySupplierRfq(userId, rfqId, now);
}

// ---------------------------------------------------------------------------
// Admin decision: the ONLY path from a response to a price basis
// ---------------------------------------------------------------------------

export async function decideSupplierRfqResponse(
  actor: { userId: string; role: UserRole },
  rfqId: string,
  responseId: string,
  decision: 'approve' | 'reject',
  now: Date = new Date(),
): Promise<SupplierRfqAdminView> {
  if (actor.role !== 'ADMIN') {
    throw new AuthorizationError('Only admins can approve or reject a supplier price');
  }
  const row = await expireRfqIfLapsed(await loadRfq(rfqId), now);
  if (row.status !== 'OPEN') {
    throw new ConflictError(`a supplier RFQ in status ${row.status} cannot be decided`);
  }
  const response = (await prisma.supplierRfqResponse.findUnique({
    where: { id: responseId },
  })) as ResponseRow | null;
  if (!response || response.rfqId !== rfqId) throw new NotFoundError('Supplier RFQ response');
  if (response.status !== 'PENDING') {
    throw new ConflictError(`a response in status ${response.status} cannot be decided`);
  }
  // expireRfqIfLapsed has already persisted a lapsed PENDING
  // response as EXPIRED, so reaching here means it is in-window.

  if (decision === 'reject') {
    await prisma.$transaction(async (tx) => {
      await tx.supplierRfqResponse.update({
        where: { id: response.id },
        data: { status: 'REJECTED', decidedById: actor.userId, decidedAt: now },
      });
      await audit(tx, actor.userId, AuditAction.SUPPLIER_RFQ_RESPONSE_REJECTED, `supplier-rfq:${rfqId}`, {
        old: { responseId: response.id, status: 'PENDING' },
        new: { responseId: response.id, status: 'REJECTED', vendorId: response.vendorId },
      });
    });
    return getSupplierRfqAdmin(rfqId, now);
  }

  // Approve: the response becomes a price basis ONLY as a
  // VendorPriceTier, under the tier store's own validation and
  // no-overlap discipline. The approved band is exactly the
  // quoted quantity — the price was offered for that quantity,
  // and no wider applicability is inferred from it.
  const tierInput: VendorPriceTierInput = validatePriceTierInput({
    productId: row.productId,
    materialCode: row.materialCode,
    minQuantity: row.quantity,
    maxQuantity: row.quantity,
    unitCost: Number(response.unitCost),
    approvalStatus: 'approved',
    currency: response.currency,
    leadTimeDays: response.leadTimeDays,
    validFrom: now,
    validUntil: new Date(response.validUntil),
    isActive: true,
  });
  await assertNoOverlap(response.vendorId, tierInput);

  let tierId: string;
  await prisma.$transaction(async (tx) => {
    const tier = await tx.vendorPriceTier.create({
      data: {
        vendorId: response.vendorId,
        productId: tierInput.productId,
        materialCode: tierInput.materialCode,
        minQuantity: tierInput.minQuantity,
        maxQuantity: tierInput.maxQuantity,
        unitCost: tierInput.unitCost,
        approvalStatus: tierInput.approvalStatus,
        currency: tierInput.currency,
        leadTimeDays: tierInput.leadTimeDays,
        validFrom: tierInput.validFrom ?? now,
        validUntil: tierInput.validUntil,
        isActive: tierInput.isActive,
      },
    });
    tierId = (tier as { id: string }).id;
    await tx.supplierRfqResponse.update({
      where: { id: response.id },
      data: {
        status: 'APPROVED',
        approvedTierId: tierId,
        decidedById: actor.userId,
        decidedAt: now,
      },
    });
    await tx.supplierRfq.update({ where: { id: rfqId }, data: { status: 'APPROVED' } });
    await audit(tx, actor.userId, AuditAction.VENDOR_PRICE_TIER_CHANGED, `vendor:${response.vendorId}:price-tier:${tierId}`, {
      old: null,
      new: {
        source: 'supplier-rfq-response',
        responseId: response.id,
        unitCost: tierInput.unitCost,
        currency: tierInput.currency,
        minQuantity: tierInput.minQuantity,
        maxQuantity: tierInput.maxQuantity,
        validUntil: iso(tierInput.validUntil),
      },
    });
    await audit(tx, actor.userId, AuditAction.SUPPLIER_RFQ_RESPONSE_APPROVED, `supplier-rfq:${rfqId}`, {
      old: { responseId: response.id, status: 'PENDING' },
      new: {
        responseId: response.id,
        status: 'APPROVED',
        vendorId: response.vendorId,
        approvedTierId: tierId,
      },
    });
  });
  return getSupplierRfqAdmin(rfqId, now);
}
