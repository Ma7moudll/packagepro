import { prisma, type DbClient } from '../../lib/prisma';
import { NotFoundError, ValidationError } from '../../utils/errors';
import { AuditAction } from '../../types';

/**
 * Batch T210m — roadmap step 1 (T205m §5.3.1): the supplier
 * model extension's admin maintenance.
 *
 * The decided model (managed packaging platform, never a
 * marketplace) needs an internal supplier profile the tree did
 * not have: a classification (Primary / Secondary /
 * Specialized), a verification status lifecycle, a monthly
 * capacity, a specialization mapping (VendorCapability), and a
 * per-supplier price list (VendorPriceTier). This service is
 * the ONLY writer of that data, on the settings pattern:
 * validated input, a transactional write, and an audit row with
 * old + new values in the same commit.
 *
 * BOUNDARIES KEPT BY THIS BATCH:
 * - Admin only. Every route that reaches this service is behind
 *   requireAdmin (admin.routes.ts), like the rest of the admin
 *   vendors surface.
 * - A supplier price is never shown to a customer: nothing here
 *   is read by the pricing engine, the cart, or any public or
 *   customer serializer, and the vendor portal's profile
 *   serializer is an allowlist this batch does not widen — a
 *   vendor does not receive its price tiers, its capabilities,
 *   or its classification through the portal.
 * - Consumption (Mission Stage 3): the supplier-cost engine
 *   (modules/supplier-cost) reads the tiers as the ONLY supplier
 *   cost basis — approved, active, in-window tiers only — and
 *   PO costing reads them through that engine. The CUSTOMER
 *   pricing engine never reads them: a supplier cost is not a
 *   customer price, and no customer price is derived from one.
 */

export const VENDOR_CLASSIFICATIONS = ['PRIMARY', 'SECONDARY', 'SPECIALIZED'] as const;
export const VENDOR_STATUSES = ['pending', 'verified', 'suspended'] as const;
/** Mission Stage 3: a tier is a cost basis only when APPROVED.
 *  Entry through this admin service defaults to 'approved' (the
 *  entry IS the approval act — this service is the only writer);
 *  an admin may park a tier at 'pending' or mark it 'rejected',
 *  and the cost engine then refuses it by name. */
export const TIER_APPROVAL_STATUSES = ['pending', 'approved', 'rejected'] as const;
/** The catalogue's own vocabulary (shared/catalog/products.ts). */
export const PRICING_FAMILIES = ['box', 'bag', 'label'] as const;

export interface SupplierProfileFields {
  classification: string | null;
  status: string;
  monthlyCapacity: number | null;
}

export interface VendorCapabilityView {
  id: string;
  vendorId: string;
  productId: string | null;
  boxType: string | null;
  pricingFamily: string | null;
  /** Phase B (DEC-1): the material dimension. NULL on a stored
   *  row = material capability unverified (B1) — the view
   *  reports it as-is; nothing infers a material here. */
  materialCode: string | null;
  isActive: boolean;
}

export interface VendorPriceTierView {
  id: string;
  vendorId: string;
  productId: string | null;
  materialCode: string | null;
  minQuantity: number;
  maxQuantity: number | null;
  unitCost: number;
  approvalStatus: string;
  currency: string;
  leadTimeDays: number | null;
  validFrom: string;
  validUntil: string | null;
  isActive: boolean;
}

export interface VendorSupplierProfileView extends SupplierProfileFields {
  vendorId: string;
  capabilities: VendorCapabilityView[];
  priceTiers: VendorPriceTierView[];
}

async function requireVendor(vendorId: string) {
  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId } });
  if (!vendor) throw new NotFoundError('Vendor');
  return vendor;
}

function profileFieldsOf(vendor: {
  classification: unknown;
  status: unknown;
  monthlyCapacity: unknown;
}): SupplierProfileFields {
  return {
    classification: (vendor.classification as string | null) ?? null,
    status: vendor.status as string,
    monthlyCapacity: (vendor.monthlyCapacity as number | null) ?? null,
  };
}

function capabilityView(row: {
  id: string;
  vendorId: string;
  productId: string | null;
  boxType: string | null;
  pricingFamily: string | null;
  materialCode?: string | null;
  isActive: boolean;
}): VendorCapabilityView {
  return {
    id: row.id,
    vendorId: row.vendorId,
    productId: row.productId ?? null,
    boxType: row.boxType ?? null,
    pricingFamily: row.pricingFamily ?? null,
    materialCode: row.materialCode ?? null,
    isActive: row.isActive,
  };
}

function tierView(row: {
  id: string;
  vendorId: string;
  productId: string | null;
  materialCode: string | null;
  minQuantity: number;
  maxQuantity: number | null;
  unitCost: unknown;
  approvalStatus?: string | null;
  currency?: string | null;
  leadTimeDays: number | null;
  validFrom: Date | string;
  validUntil: Date | string | null;
  isActive: boolean;
}): VendorPriceTierView {
  return {
    id: row.id,
    vendorId: row.vendorId,
    productId: row.productId ?? null,
    materialCode: row.materialCode ?? null,
    minQuantity: row.minQuantity,
    maxQuantity: row.maxQuantity ?? null,
    unitCost: Number(row.unitCost),
    // Rows written before the Stage-3 columns existed carry the
    // schema defaults; the fallbacks state the same defaults.
    approvalStatus: row.approvalStatus ?? 'approved',
    currency: row.currency ?? 'EGP',
    leadTimeDays: row.leadTimeDays ?? null,
    validFrom: new Date(row.validFrom).toISOString(),
    validUntil: row.validUntil ? new Date(row.validUntil).toISOString() : null,
    isActive: row.isActive,
  };
}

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
// Supplier profile fields (classification / status / monthly capacity)
// ---------------------------------------------------------------------------

const has = (input: Record<string, unknown>, key: string) =>
  Object.prototype.hasOwnProperty.call(input, key);

export function validateSupplierProfileInput(input: {
  classification?: unknown;
  status?: unknown;
  monthlyCapacity?: unknown;
}): Partial<SupplierProfileFields> {
  const raw = input as Record<string, unknown>;
  const out: Partial<SupplierProfileFields> = {};
  if (!has(raw, 'classification') && !has(raw, 'status') && !has(raw, 'monthlyCapacity')) {
    throw new ValidationError('No supplier profile fields provided');
  }
  if (has(raw, 'classification')) {
    const value = raw.classification;
    if (value !== null && !(VENDOR_CLASSIFICATIONS as readonly unknown[]).includes(value)) {
      throw new ValidationError(
        `classification must be one of ${VENDOR_CLASSIFICATIONS.join(', ')} or null`,
      );
    }
    out.classification = value as string | null;
  }
  if (has(raw, 'status')) {
    const value = raw.status;
    if (!(VENDOR_STATUSES as readonly unknown[]).includes(value)) {
      throw new ValidationError(`status must be one of ${VENDOR_STATUSES.join(', ')}`);
    }
    out.status = value as string;
  }
  if (has(raw, 'monthlyCapacity')) {
    const value = raw.monthlyCapacity;
    if (value !== null && (typeof value !== 'number' || !Number.isInteger(value) || value < 0)) {
      throw new ValidationError('monthlyCapacity must be a non-negative integer (units per month) or null');
    }
    out.monthlyCapacity = value as number | null;
  }
  return out;
}

export async function updateVendorSupplierProfile(
  actorUserId: string,
  vendorId: string,
  input: { classification?: unknown; status?: unknown; monthlyCapacity?: unknown },
): Promise<SupplierProfileFields> {
  const patch = validateSupplierProfileInput(input);
  const existing = await requireVendor(vendorId);
  const before = profileFieldsOf(existing);
  const after = { ...before, ...patch };
  await prisma.$transaction(async (tx) => {
    await tx.vendor.update({ where: { id: vendorId }, data: patch as any });
    await audit(tx, actorUserId, AuditAction.VENDOR_SUPPLIER_PROFILE_CHANGED, `vendor:${vendorId}`, {
      old: before,
      new: after,
    });
  });
  return after;
}

// ---------------------------------------------------------------------------
// Capabilities (the specialization mapping) — replace-set writes
// ---------------------------------------------------------------------------

export interface VendorCapabilityInput {
  productId: string | null;
  boxType: string | null;
  pricingFamily: string | null;
  /** Phase B (DEC-1): the material dimension of the row. A row
   *  may be product-scoped, material-scoped, or both; a row with
   *  NO scope at all stays impossible. */
  materialCode: string | null;
  isActive: boolean;
}

export function validateCapabilityRows(input: unknown): VendorCapabilityInput[] {
  if (!Array.isArray(input)) {
    throw new ValidationError('capabilities must be an array');
  }
  const rows = input.map((raw, index) => {
    const row = (raw ?? {}) as Record<string, unknown>;
    const text = (value: unknown, field: string): string | null => {
      if (value === undefined || value === null || value === '') return null;
      if (typeof value !== 'string' || value.length > 100) {
        throw new ValidationError(`capabilities[${index}].${field} must be a string of at most 100 characters`);
      }
      return value;
    };
    const productId = text(row.productId, 'productId');
    const boxType = text(row.boxType, 'boxType');
    const pricingFamily = text(row.pricingFamily, 'pricingFamily');
    // Phase B: the material scope parses with the same text
    // rules. Existence against the Material table is checked in
    // replaceVendorCapabilities (the validator stays pure, like
    // the tier writer's split). A frontend-only code such as
    // 'egyptian-white' is not a Material row and is refused
    // there — never mapped, never merged with another code.
    const materialCode = text(row.materialCode, 'materialCode');
    if (pricingFamily !== null && !(PRICING_FAMILIES as readonly string[]).includes(pricingFamily)) {
      throw new ValidationError(
        `capabilities[${index}].pricingFamily must be one of ${PRICING_FAMILIES.join(', ')}`,
      );
    }
    if (productId === null && boxType === null && pricingFamily === null && materialCode === null) {
      throw new ValidationError(
        `capabilities[${index}] must name at least one of productId, boxType, pricingFamily, materialCode`,
      );
    }
    if (row.isActive !== undefined && typeof row.isActive !== 'boolean') {
      throw new ValidationError(`capabilities[${index}].isActive must be a boolean`);
    }
    return { productId, boxType, pricingFamily, materialCode, isActive: row.isActive ?? true };
  });
  const seen = new Set<string>();
  for (const row of rows) {
    const key = `${row.productId ?? ''}|${row.boxType ?? ''}|${row.pricingFamily ?? ''}|${row.materialCode ?? ''}`;
    if (seen.has(key)) {
      throw new ValidationError(
        'capabilities contain a duplicate row (same productId, boxType, pricingFamily and materialCode)',
      );
    }
    seen.add(key);
  }
  return rows;
}

export async function listVendorCapabilities(vendorId: string): Promise<VendorCapabilityView[]> {
  const rows = await prisma.vendorCapability.findMany({
    where: { vendorId },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return rows.map(capabilityView);
}

export async function replaceVendorCapabilities(
  actorUserId: string,
  vendorId: string,
  input: unknown,
): Promise<VendorCapabilityView[]> {
  const rows = validateCapabilityRows(input);
  await requireVendor(vendorId);
  for (const productId of new Set(rows.map((row) => row.productId).filter(Boolean))) {
    const product = await prisma.product.findUnique({ where: { id: productId as string } });
    if (!product) {
      throw new ValidationError(`capabilities reference an unknown productId: ${productId}`);
    }
  }
  // Phase B: material references validate against the Material
  // table, exactly like the tier writer's check — an unknown
  // code (including frontend-only codes) refuses the WHOLE
  // replace before anything is written.
  for (const materialCode of new Set(rows.map((row) => row.materialCode).filter(Boolean))) {
    const material = await prisma.material.findUnique({ where: { code: materialCode as string } });
    if (!material) {
      throw new ValidationError(`capabilities reference an unknown materialCode: ${materialCode}`);
    }
  }
  const before = await listVendorCapabilities(vendorId);
  await prisma.$transaction(async (tx) => {
    await tx.vendorCapability.deleteMany({ where: { vendorId } });
    if (rows.length > 0) {
      await tx.vendorCapability.createMany({
        data: rows.map((row) => ({ vendorId, ...row })),
      });
    }
    await audit(tx, actorUserId, AuditAction.VENDOR_CAPABILITY_CHANGED, `vendor:${vendorId}:capabilities`, {
      old: before,
      new: rows,
    });
  });
  return listVendorCapabilities(vendorId);
}

// ---------------------------------------------------------------------------
// Price tiers (the per-supplier price list)
// ---------------------------------------------------------------------------

export interface VendorPriceTierInput {
  productId: string | null;
  materialCode: string | null;
  minQuantity: number;
  maxQuantity: number | null;
  unitCost: number;
  approvalStatus: string;
  currency: string;
  leadTimeDays: number | null;
  validFrom: Date | null;
  validUntil: Date | null;
  isActive: boolean;
}

function isTwoDp(value: number): boolean {
  return Math.round(value * 100) / 100 === value;
}

function parseDate(value: unknown, field: string): Date | null {
  if (value === undefined || value === null || value === '') return null;
  const date = value instanceof Date ? value : new Date(value as string);
  if (Number.isNaN(date.getTime())) {
    throw new ValidationError(`${field} must be a valid date`);
  }
  return date;
}

export function validatePriceTierInput(
  input: Record<string, unknown>,
  base?: VendorPriceTierInput,
): VendorPriceTierInput {
  const merged: Record<string, unknown> = base
    ? {
        productId: base.productId,
        materialCode: base.materialCode,
        minQuantity: base.minQuantity,
        maxQuantity: base.maxQuantity,
        unitCost: base.unitCost,
        approvalStatus: base.approvalStatus,
        currency: base.currency,
        leadTimeDays: base.leadTimeDays,
        validFrom: base.validFrom,
        validUntil: base.validUntil,
        isActive: base.isActive,
        ...input,
      }
    : { ...input };

  const refText = (value: unknown, field: string): string | null => {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value !== 'string' || value.length > 100) {
      throw new ValidationError(`${field} must be a string of at most 100 characters`);
    }
    return value;
  };
  const productId = refText(merged.productId, 'productId');
  const materialCode = refText(merged.materialCode, 'materialCode');

  const minQuantity = merged.minQuantity;
  if (typeof minQuantity !== 'number' || !Number.isInteger(minQuantity) || minQuantity < 1) {
    throw new ValidationError('minQuantity must be a positive integer');
  }
  const maxQuantity = merged.maxQuantity ?? null;
  if (maxQuantity !== null && (typeof maxQuantity !== 'number' || !Number.isInteger(maxQuantity) || maxQuantity < minQuantity)) {
    throw new ValidationError('maxQuantity must be an integer at or above minQuantity, or null (open-ended)');
  }
  const unitCost = merged.unitCost;
  if (typeof unitCost !== 'number' || !Number.isFinite(unitCost) || unitCost < 0) {
    throw new ValidationError('unitCost must be a number (EGP, 0 or more)');
  }
  if (!isTwoDp(unitCost)) {
    throw new ValidationError('unitCost may have at most 2 decimal places');
  }
  const approvalStatus = merged.approvalStatus ?? 'approved';
  if (!(TIER_APPROVAL_STATUSES as readonly unknown[]).includes(approvalStatus)) {
    throw new ValidationError(`approvalStatus must be one of ${TIER_APPROVAL_STATUSES.join(', ')}`);
  }
  const currency = merged.currency ?? 'EGP';
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    throw new ValidationError('currency must be a three-letter ISO code (e.g. EGP)');
  }
  const leadTimeDays = merged.leadTimeDays ?? null;
  if (leadTimeDays !== null && (typeof leadTimeDays !== 'number' || !Number.isInteger(leadTimeDays) || leadTimeDays < 0)) {
    throw new ValidationError('leadTimeDays must be a non-negative integer or null');
  }
  const validFrom = parseDate(merged.validFrom, 'validFrom');
  const validUntil = parseDate(merged.validUntil, 'validUntil');
  if (validFrom && validUntil && validUntil <= validFrom) {
    throw new ValidationError('validUntil must be after validFrom');
  }
  if (merged.isActive !== undefined && typeof merged.isActive !== 'boolean') {
    throw new ValidationError('isActive must be a boolean');
  }
  return {
    productId,
    materialCode,
    minQuantity,
    maxQuantity,
    unitCost,
    approvalStatus: approvalStatus as string,
    currency: currency as string,
    leadTimeDays,
    validFrom,
    validUntil,
    isActive: (merged.isActive as boolean | undefined) ?? true,
  };
}

async function assertTierReferences(input: VendorPriceTierInput) {
  if (input.productId !== null) {
    const product = await prisma.product.findUnique({ where: { id: input.productId } });
    if (!product) throw new ValidationError(`unknown productId: ${input.productId}`);
  }
  if (input.materialCode !== null) {
    const material = await prisma.material.findUnique({ where: { code: input.materialCode } });
    if (!material) throw new ValidationError(`unknown materialCode: ${input.materialCode}`);
  }
}

/** Exported for the Stage-3 RFQ approval path, which creates a
 *  tier from an approved response and must hold the same
 *  no-overlap discipline as a direct admin entry. */
export async function assertNoOverlap(vendorId: string, input: VendorPriceTierInput, excludeTierId?: string) {
  if (!input.isActive) return;
  const tiers = await prisma.vendorPriceTier.findMany({ where: { vendorId } });
  const candidateMax = input.maxQuantity ?? Number.POSITIVE_INFINITY;
  for (const other of tiers) {
    if (other.id === excludeTierId || !other.isActive) continue;
    if ((other.productId ?? null) !== input.productId) continue;
    if ((other.materialCode ?? null) !== input.materialCode) continue;
    const otherMax = other.maxQuantity ?? Number.POSITIVE_INFINITY;
    if (input.minQuantity <= otherMax && other.minQuantity <= candidateMax) {
      throw new ValidationError(
        'the quantity range overlaps an existing active price tier for the same product and material',
      );
    }
  }
}

function tierCreateData(vendorId: string, input: VendorPriceTierInput) {
  return {
    vendorId,
    productId: input.productId,
    materialCode: input.materialCode,
    minQuantity: input.minQuantity,
    maxQuantity: input.maxQuantity,
    unitCost: input.unitCost,
    approvalStatus: input.approvalStatus,
    currency: input.currency,
    leadTimeDays: input.leadTimeDays,
    ...(input.validFrom ? { validFrom: input.validFrom } : {}),
    validUntil: input.validUntil,
    isActive: input.isActive,
  };
}

export async function listVendorPriceTiers(vendorId: string): Promise<VendorPriceTierView[]> {
  const rows = await prisma.vendorPriceTier.findMany({
    where: { vendorId },
    orderBy: [{ minQuantity: 'asc' }, { id: 'asc' }],
  });
  return rows.map(tierView);
}

export async function createVendorPriceTier(
  actorUserId: string,
  vendorId: string,
  input: Record<string, unknown>,
): Promise<VendorPriceTierView> {
  const tier = validatePriceTierInput(input);
  await requireVendor(vendorId);
  await assertTierReferences(tier);
  await assertNoOverlap(vendorId, tier);
  let created: ReturnType<typeof tierView>;
  await prisma.$transaction(async (tx) => {
    const row = await tx.vendorPriceTier.create({ data: tierCreateData(vendorId, tier) as any });
    created = tierView(row as any);
    await audit(tx, actorUserId, AuditAction.VENDOR_PRICE_TIER_CHANGED, `vendor:${vendorId}:price-tier:${created.id}`, {
      old: null,
      new: created,
    });
  });
  return created!;
}

async function requireTier(vendorId: string, tierId: string) {
  const tier = await prisma.vendorPriceTier.findUnique({ where: { id: tierId } });
  if (!tier || tier.vendorId !== vendorId) throw new NotFoundError('Price tier');
  return tier;
}

export async function updateVendorPriceTier(
  actorUserId: string,
  vendorId: string,
  tierId: string,
  input: Record<string, unknown>,
): Promise<VendorPriceTierView> {
  await requireVendor(vendorId);
  const existing = await requireTier(vendorId, tierId);
  const before = tierView(existing as any);
  const base: VendorPriceTierInput = {
    productId: before.productId,
    materialCode: before.materialCode,
    minQuantity: before.minQuantity,
    maxQuantity: before.maxQuantity,
    unitCost: before.unitCost,
    approvalStatus: before.approvalStatus,
    currency: before.currency,
    leadTimeDays: before.leadTimeDays,
    validFrom: new Date(before.validFrom),
    validUntil: before.validUntil ? new Date(before.validUntil) : null,
    isActive: before.isActive,
  };
  const tier = validatePriceTierInput(input, base);
  await assertTierReferences(tier);
  await assertNoOverlap(vendorId, tier, tierId);
  let updated: ReturnType<typeof tierView>;
  await prisma.$transaction(async (tx) => {
    const row = await tx.vendorPriceTier.update({
      where: { id: tierId },
      data: tierCreateData(vendorId, tier) as any,
    });
    updated = tierView(row as any);
    await audit(tx, actorUserId, AuditAction.VENDOR_PRICE_TIER_CHANGED, `vendor:${vendorId}:price-tier:${tierId}`, {
      old: before,
      new: updated,
    });
  });
  return updated!;
}

export async function deleteVendorPriceTier(
  actorUserId: string,
  vendorId: string,
  tierId: string,
): Promise<{ deleted: true; tierId: string }> {
  await requireVendor(vendorId);
  const existing = await requireTier(vendorId, tierId);
  const before = tierView(existing as any);
  await prisma.$transaction(async (tx) => {
    await tx.vendorPriceTier.delete({ where: { id: tierId } });
    await audit(tx, actorUserId, AuditAction.VENDOR_PRICE_TIER_CHANGED, `vendor:${vendorId}:price-tier:${tierId}`, {
      old: before,
      new: null,
    });
  });
  return { deleted: true, tierId };
}

// ---------------------------------------------------------------------------
// The aggregate admin read
// ---------------------------------------------------------------------------

export async function getVendorSupplierProfile(vendorId: string): Promise<VendorSupplierProfileView> {
  const vendor = await requireVendor(vendorId);
  const [capabilities, priceTiers] = await Promise.all([
    listVendorCapabilities(vendorId),
    listVendorPriceTiers(vendorId),
  ]);
  return { vendorId, ...profileFieldsOf(vendor), capabilities, priceTiers };
}
