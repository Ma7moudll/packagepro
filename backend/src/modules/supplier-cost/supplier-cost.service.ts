import { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { NotFoundError, ValidationError } from '../../utils/errors';

/**
 * Mission Stage 3 (roadmap step 3) — the supplier cost engine.
 *
 * THE single reader of VendorPriceTier as a cost basis. Before
 * this stage, PO costing derived a vendor's cost as 60% of the
 * customer-facing group subtotal (po.service.ts) — a percentage
 * of a SALE price, not a cost. That rule is gone: a supplier
 * cost exists only where a tier row states it.
 *
 * Rules (all mandatory, all enforced here):
 * - A tier prices a request only when it is active, APPROVED,
 *   in its validity window (validFrom <= now <= validUntil),
 *   in the request's currency, and its quantity band covers the
 *   quantity. An expired, unapproved, inactive, foreign-currency
 *   or out-of-band tier is refused BY NAME (the reason codes
 *   below) — never silently replaced by another vendor's tier,
 *   a percentage, or an estimate.
 * - Spec matching uses exactly the dimensions the tier model
 *   carries: productId and materialCode. A null tier field is
 *   unscoped (the tier writer's semantics: the tier applies
 *   generally); when both a specific and an unscoped tier can
 *   price, the specific one wins.
 * - Vendor eligibility is gated BEFORE price: the vendor must
 *   be active, not suspended, and verified (Vendor.status is
 *   the verification lifecycle); the capability gate below must
 *   pass; the vendor-level MOQ (Vendor.minOrderQuantity) must
 *   be met. Monthly capacity is reported where the data
 *   carries it, never invented.
 * - Phase B (F2, DEC-1 + B1 + B2): capability has TWO
 *   independent dimensions — product and material — and the
 *   gate is conjunctive over them. A vendor with no active
 *   capability rows is refused (the Stage-3 skip is abolished);
 *   a NULL row materialCode is UNKNOWN, never a wildcard, and
 *   a material is never inferred from a price tier; a product
 *   capability never satisfies a material demand. "Verified
 *   capability" = a row written through the audited admin
 *   completion workflow, active, on a verified vendor, matching
 *   the request on every dimension the request carries.
 * - Every eligible vendor is evaluated INDEPENDENTLY. Selection
 *   ranks the vendors that CAN price (lowest total cost first);
 *   an ineligible vendor is never picked at any price.
 * - Money is Prisma.Decimal end to end: total = unitCost ×
 *   quantity, exact decimal arithmetic, no float math.
 * - When nothing prices the request the result is the typed
 *   status RFQ_REQUIRED with per-vendor reasons — the signal
 *   the RFQ workflow (modules/supplier-rfq) acts on. Supplier
 *   cost, the platform margin, and the customer price remain
 *   three separate things: this module's output is internal
 *   (admin / PO costing) and is never serialized to a customer.
 */

export const SUPPLIER_COST_REASONS = {
  APPROVED_TIER_MATCH: 'APPROVED_TIER_MATCH',
  INSUFFICIENT_SPEC: 'INSUFFICIENT_SPEC',
  VENDOR_INACTIVE: 'VENDOR_INACTIVE',
  VENDOR_SUSPENDED: 'VENDOR_SUSPENDED',
  VENDOR_NOT_VERIFIED: 'VENDOR_NOT_VERIFIED',
  CAPABILITY_MISMATCH: 'CAPABILITY_MISMATCH',
  BELOW_VENDOR_MOQ: 'BELOW_VENDOR_MOQ',
  NO_MATCHING_TIER: 'NO_MATCHING_TIER',
  BELOW_TIER_MINIMUM: 'BELOW_TIER_MINIMUM',
  ABOVE_QUANTITY_BAND: 'ABOVE_QUANTITY_BAND',
  CURRENCY_MISMATCH: 'CURRENCY_MISMATCH',
  PRICE_NOT_APPROVED: 'PRICE_NOT_APPROVED',
  PRICE_INACTIVE: 'PRICE_INACTIVE',
  PRICE_EXPIRED: 'PRICE_EXPIRED',
  PRICE_NOT_YET_VALID: 'PRICE_NOT_YET_VALID',
  QUANTITY_BAND_GAP: 'QUANTITY_BAND_GAP',
  NO_ELIGIBLE_VENDOR: 'NO_ELIGIBLE_VENDOR',
} as const;
export type SupplierCostReason = (typeof SUPPLIER_COST_REASONS)[keyof typeof SUPPLIER_COST_REASONS];

export interface SupplierCostRequest {
  /** Catalogue product id, or null for a product-less spec. */
  productId?: string | null;
  /** Material.code, or null for a material-less spec. */
  materialCode?: string | null;
  quantity: number;
  /** ISO currency the cost must be stated in. Default 'EGP'. */
  currency?: string;
  /** Scope the evaluation to one vendor when given. */
  vendorId?: string;
  now?: Date;
}

export interface VendorCostEvaluation {
  vendorId: string;
  companyName: string;
  eligible: boolean;
  status: 'COST_FOUND' | 'RFQ_REQUIRED';
  reason: SupplierCostReason;
  priceTierId: string | null;
  unitCost: string | null; // Decimal string, 2dp
  totalCost: string | null; // Decimal string, 2dp
  currency: string;
  quantity: number;
  leadTimeDays: number | null;
  monthlyCapacity: number | null;
  validFrom: string | null;
  validUntil: string | null;
  matchedSpec: {
    productId: string | null;
    materialCode: string | null;
    minQuantity: number | null;
    maxQuantity: number | null;
  };
  selectionReason: string;
}

export interface SupplierCostResult {
  status: 'COST_FOUND' | 'RFQ_REQUIRED' | 'INSUFFICIENT_SPEC';
  reason: SupplierCostReason;
  quantity: number;
  currency: string;
  /** One entry per evaluated vendor, independently computed,
   *  ranked: COST_FOUND first (total cost, then lead time, then
   *  vendor id), then the rest by vendor id. */
  evaluations: VendorCostEvaluation[];
  /** The selection: the top-ranked COST_FOUND evaluation. */
  best: VendorCostEvaluation | null;
}

type VendorRow = {
  id: string;
  companyName: string;
  isActive: boolean;
  status: string;
  minOrderQuantity: number | null;
  monthlyCapacity: number | null;
};

type TierRow = {
  id: string;
  vendorId: string;
  productId: string | null;
  materialCode: string | null;
  minQuantity: number;
  maxQuantity: number | null;
  unitCost: unknown; // Prisma.Decimal at runtime
  approvalStatus?: string | null;
  currency?: string | null;
  leadTimeDays: number | null;
  validFrom: Date | string;
  validUntil: Date | string | null;
  isActive: boolean;
};

type CapabilityRow = {
  productId: string | null;
  boxType: string | null;
  pricingFamily: string | null;
  /** Phase B: the material dimension. NULL = unverified (B1). */
  materialCode: string | null;
  isActive: boolean;
};

const iso = (value: Date | string | null | undefined): string | null =>
  value === null || value === undefined ? null : new Date(value).toISOString();

function emptyEvaluation(
  vendor: VendorRow,
  request: { quantity: number; currency: string },
  reason: SupplierCostReason,
  selectionReason: string,
): VendorCostEvaluation {
  return {
    vendorId: vendor.id,
    companyName: vendor.companyName,
    eligible: false,
    status: 'RFQ_REQUIRED',
    reason,
    priceTierId: null,
    unitCost: null,
    totalCost: null,
    currency: request.currency,
    quantity: request.quantity,
    leadTimeDays: null,
    monthlyCapacity: vendor.monthlyCapacity ?? null,
    validFrom: null,
    validUntil: null,
    matchedSpec: { productId: null, materialCode: null, minQuantity: null, maxQuantity: null },
    selectionReason,
  };
}

/** A tier is spec-compatible when each of its spec fields is
 *  either unscoped (null) or equal to the request's. */
function specCompatible(tier: TierRow, productId: string | null, materialCode: string | null): boolean {
  return (
    (tier.productId === null || tier.productId === productId) &&
    (tier.materialCode === null || tier.materialCode === materialCode)
  );
}

function specificity(tier: TierRow): number {
  return (tier.productId !== null ? 1 : 0) + (tier.materialCode !== null ? 1 : 0);
}

function evaluateVendor(
  vendor: VendorRow,
  tiers: TierRow[],
  capabilities: CapabilityRow[],
  product: { productType: string; boxType: string | null } | null,
  request: { productId: string | null; materialCode: string | null; quantity: number; currency: string },
  now: Date,
): VendorCostEvaluation {
  const base = { quantity: request.quantity, currency: request.currency };

  if (!vendor.isActive) {
    return emptyEvaluation(vendor, base, 'VENDOR_INACTIVE', 'vendor is not active');
  }
  if (vendor.status === 'suspended') {
    return emptyEvaluation(vendor, base, 'VENDOR_SUSPENDED', 'vendor is suspended');
  }
  if (vendor.status !== 'verified') {
    return emptyEvaluation(
      vendor,
      base,
      'VENDOR_NOT_VERIFIED',
      `vendor status is '${vendor.status}', not 'verified'`,
    );
  }

  // Phase B (F2, DEC-1 + B1 + B2): the capability gate.
  // Product capability and material capability are SEPARATE
  // conditions and both must hold (conjunctive):
  //  - zero active capability rows → CAPABILITY_MISMATCH. The
  //    Stage-3 skip (a vendor declaring nothing passed the
  //    gate) is abolished in every automatic path; the only
  //    route back is the admin capability completion workflow.
  //  - a NULL row materialCode NEVER satisfies a material
  //    demand: unknown is not a wildcard, and a material is
  //    never inferred from a price tier.
  //  - a product capability never satisfies a material demand;
  //    for a product-less material request the matching row
  //    must carry NO product claim (its scope is a product).
  // A product-only request makes no material demand (the row's
  // material field is not consulted). A dimensionless request
  // (product- and material-less, reachable only vendorId-scoped
  // from the PO path) is matched by any active row — the
  // vendor's unscoped tiers then decide.
  const activeCaps = capabilities.filter((cap) => cap.isActive);
  if (activeCaps.length === 0) {
    return emptyEvaluation(
      vendor,
      base,
      'CAPABILITY_MISMATCH',
      'vendor declares no active capabilities',
    );
  }
  const materialOk = (cap: CapabilityRow) =>
    request.materialCode === null || cap.materialCode === request.materialCode;
  const productOk = (cap: CapabilityRow) => {
    if (request.productId !== null) {
      return (
        (cap.productId !== null && cap.productId === request.productId) ||
        (cap.productId === null &&
          product !== null &&
          cap.boxType !== null &&
          product.boxType !== null &&
          cap.boxType === product.boxType) ||
        (cap.productId === null &&
          product !== null &&
          cap.pricingFamily !== null &&
          cap.pricingFamily === product.productType)
      );
    }
    if (request.materialCode === null) return true; // dimensionless: any active row
    return cap.productId === null && cap.boxType === null && cap.pricingFamily === null;
  };
  if (!activeCaps.some((cap) => materialOk(cap) && productOk(cap))) {
    // Name the failing dimension: prefer a row that fails
    // exactly one dimension, so the recorded reason is the
    // truthful, remediable one. The reason CODE stays
    // CAPABILITY_MISMATCH either way.
    let selectionReason = 'no active capability of this vendor matches the product and material';
    const failsProductOnly = activeCaps.filter((cap) => materialOk(cap) && !productOk(cap));
    const failsMaterialOnly = activeCaps.filter((cap) => productOk(cap) && !materialOk(cap));
    if (failsProductOnly.length > 0) {
      selectionReason =
        request.productId !== null
          ? 'no active capability of this vendor matches the product'
          : 'no material-only capability of this vendor matches the request';
    } else if (request.materialCode !== null) {
      // The material dimension is implicated: either a row
      // failed ONLY on material, or every row failed both
      // dimensions. A NULL row material is reported as what it
      // is — unverified (B1), the remediable state.
      const unverified =
        failsMaterialOnly.some((cap) => cap.materialCode === null) ||
        (failsMaterialOnly.length === 0 && activeCaps.some((cap) => cap.materialCode === null));
      selectionReason = unverified
        ? `material capability unverified: no active capability records material '${request.materialCode}'`
        : `no active capability of this vendor matches material '${request.materialCode}'`;
    }
    return emptyEvaluation(vendor, base, 'CAPABILITY_MISMATCH', selectionReason);
  }

  if (vendor.minOrderQuantity !== null && request.quantity < vendor.minOrderQuantity) {
    return emptyEvaluation(
      vendor,
      base,
      'BELOW_VENDOR_MOQ',
      `quantity ${request.quantity} is below the vendor MOQ ${vendor.minOrderQuantity}`,
    );
  }

  const compatible = tiers.filter((tier) => specCompatible(tier, request.productId, request.materialCode));
  if (compatible.length === 0) {
    return emptyEvaluation(vendor, base, 'NO_MATCHING_TIER', 'no price tier matches the product/material spec');
  }

  const inBand = (tier: TierRow) =>
    request.quantity >= tier.minQuantity &&
    (tier.maxQuantity === null || request.quantity <= tier.maxQuantity);
  const inWindow = (tier: TierRow) =>
    new Date(tier.validFrom).getTime() <= now.getTime() &&
    (tier.validUntil === null || now.getTime() <= new Date(tier.validUntil).getTime());
  const tierCurrency = (tier: TierRow) => tier.currency ?? 'EGP';
  const tierApproval = (tier: TierRow) => tier.approvalStatus ?? 'approved';

  const usable = compatible
    .filter(
      (tier) =>
        tier.isActive &&
        tierApproval(tier) === 'approved' &&
        tierCurrency(tier) === request.currency &&
        inBand(tier) &&
        inWindow(tier),
    )
    .sort(
      (a, b) =>
        specificity(b) - specificity(a) ||
        new Prisma.Decimal(a.unitCost as any).comparedTo(new Prisma.Decimal(b.unitCost as any)) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );

  if (usable.length > 0) {
    const tier = usable[0];
    const unitCost = new Prisma.Decimal(tier.unitCost as any);
    const totalCost = unitCost.times(request.quantity);
    return {
      vendorId: vendor.id,
      companyName: vendor.companyName,
      eligible: true,
      status: 'COST_FOUND',
      reason: 'APPROVED_TIER_MATCH',
      priceTierId: tier.id,
      unitCost: unitCost.toFixed(2),
      totalCost: totalCost.toFixed(2),
      currency: tierCurrency(tier),
      quantity: request.quantity,
      leadTimeDays: tier.leadTimeDays ?? null,
      monthlyCapacity: vendor.monthlyCapacity ?? null,
      validFrom: iso(tier.validFrom),
      validUntil: iso(tier.validUntil),
      matchedSpec: {
        productId: tier.productId ?? null,
        materialCode: tier.materialCode ?? null,
        minQuantity: tier.minQuantity,
        maxQuantity: tier.maxQuantity ?? null,
      },
      selectionReason:
        `approved tier ${tier.id} matches the spec and the quantity band ` +
        `${tier.minQuantity}..${tier.maxQuantity ?? 'open'}; cost = unitCost ${unitCost.toFixed(2)} ` +
        `x ${request.quantity}, computed independently for this vendor`,
    };
  }

  // No usable tier: name the closest failure, in a fixed
  // precedence, so the RFQ decision is explainable.
  const banded = compatible.filter(inBand);
  const bandedCurrency = banded.filter((tier) => tierCurrency(tier) === request.currency);
  let reason: SupplierCostReason = 'NO_MATCHING_TIER';
  let selectionReason = 'no price tier matches the product/material spec';
  if (bandedCurrency.some((tier) => tier.isActive && tierApproval(tier) === 'approved' && !inWindow(tier))) {
    const lapsed = bandedCurrency.find(
      (tier) => tier.isActive && tierApproval(tier) === 'approved' && !inWindow(tier),
    )!;
    reason =
      new Date(lapsed.validFrom).getTime() > now.getTime() ? 'PRICE_NOT_YET_VALID' : 'PRICE_EXPIRED';
    selectionReason = `the matching approved tier ${lapsed.id} is outside its validity window`;
  } else if (bandedCurrency.some((tier) => tier.isActive && tierApproval(tier) !== 'approved')) {
    reason = 'PRICE_NOT_APPROVED';
    selectionReason = 'the matching tier is not approved';
  } else if (bandedCurrency.some((tier) => !tier.isActive)) {
    reason = 'PRICE_INACTIVE';
    selectionReason = 'the matching tier is inactive';
  } else if (banded.length > 0) {
    reason = 'CURRENCY_MISMATCH';
    selectionReason = `the matching tier is priced in a different currency than ${request.currency}`;
  } else if (compatible.every((tier) => request.quantity < tier.minQuantity)) {
    reason = 'BELOW_TIER_MINIMUM';
    selectionReason = `quantity ${request.quantity} is below every matching tier's minimum`;
  } else if (
    compatible.every((tier) => tier.maxQuantity !== null && request.quantity > tier.maxQuantity)
  ) {
    reason = 'ABOVE_QUANTITY_BAND';
    selectionReason = `quantity ${request.quantity} is above every matching tier's maximum`;
  } else if (
    compatible.some((tier) => tier.maxQuantity !== null && request.quantity > tier.maxQuantity) &&
    compatible.some((tier) => request.quantity < tier.minQuantity)
  ) {
    reason = 'QUANTITY_BAND_GAP';
    selectionReason = `quantity ${request.quantity} falls between tier bands`;
  }
  return { ...emptyEvaluation(vendor, base, reason, selectionReason), monthlyCapacity: vendor.monthlyCapacity ?? null };
}

/**
 * The read surface the engine needs. The global Prisma client
 * satisfies it, and so does a transaction client — Phase B's PO
 * final guard runs the SAME engine inside the PO-creation
 * transaction, so the eligibility + approved-cost verdict that
 * commits a PO is computed on the transaction's own reads, not
 * on an earlier pre-flight's.
 */
export interface SupplierCostClient {
  product: { findUnique: (args: any) => Promise<any> };
  material: { findUnique: (args: any) => Promise<any> };
  vendor: {
    findUnique: (args: any) => Promise<any>;
    findMany: (args: any) => Promise<any>;
  };
  vendorPriceTier: { findMany: (args: any) => Promise<any> };
  vendorCapability: { findMany: (args: any) => Promise<any> };
}

export async function evaluateSupplierCosts(
  request: SupplierCostRequest,
  client?: SupplierCostClient,
): Promise<SupplierCostResult> {
  const db: SupplierCostClient = client ?? (prisma as unknown as SupplierCostClient);
  const quantity = request.quantity;
  if (typeof quantity !== 'number' || !Number.isInteger(quantity) || quantity < 1) {
    throw new ValidationError('quantity must be a positive integer');
  }
  const currency = request.currency ?? 'EGP';
  if (!/^[A-Z]{3}$/.test(currency)) {
    throw new ValidationError('currency must be a three-letter ISO code (e.g. EGP)');
  }
  const productId = request.productId ?? null;
  const materialCode = request.materialCode ?? null;
  const now = request.now ?? new Date();

  // A spec with no product and no material anchor cannot be
  // priced or capability-matched across vendors — UNLESS the
  // caller has already chosen the vendor (the PO path, where an
  // order line may carry neither): then the vendor's unscoped
  // tiers are the spec, and they decide.
  if (
    productId === null &&
    materialCode === null &&
    (request.vendorId === undefined || request.vendorId === null)
  ) {
    return {
      status: 'INSUFFICIENT_SPEC',
      reason: 'INSUFFICIENT_SPEC',
      quantity,
      currency,
      evaluations: [],
      best: null,
    };
  }

  let product: { productType: string; boxType: string | null } | null = null;
  if (productId !== null) {
    product = (await db.product.findUnique({ where: { id: productId } })) as typeof product;
    if (!product) throw new NotFoundError('Catalog product');
  }
  if (materialCode !== null) {
    const material = await db.material.findUnique({ where: { code: materialCode } });
    if (!material) throw new ValidationError(`unknown materialCode: ${materialCode}`);
  }

  let vendors: VendorRow[];
  if (request.vendorId !== undefined && request.vendorId !== null) {
    const vendor = (await db.vendor.findUnique({
      where: { id: request.vendorId },
    })) as VendorRow | null;
    if (!vendor) throw new NotFoundError('Vendor');
    vendors = [vendor];
  } else {
    vendors = (await db.vendor.findMany({ orderBy: [{ id: 'asc' }] })) as VendorRow[];
  }

  const evaluations: VendorCostEvaluation[] = [];
  for (const vendor of vendors) {
    const [tiers, capabilities] = await Promise.all([
      db.vendorPriceTier.findMany({ where: { vendorId: vendor.id } }),
      db.vendorCapability.findMany({ where: { vendorId: vendor.id } }),
    ]);
    evaluations.push(
      evaluateVendor(
        vendor,
        tiers as TierRow[],
        capabilities as CapabilityRow[],
        product,
        { productId, materialCode, quantity, currency },
        now,
      ),
    );
  }

  const found = evaluations
    .filter((evaluation) => evaluation.status === 'COST_FOUND')
    .sort(
      (a, b) =>
        new Prisma.Decimal(a.totalCost as string).comparedTo(new Prisma.Decimal(b.totalCost as string)) ||
        (a.leadTimeDays ?? Number.POSITIVE_INFINITY) - (b.leadTimeDays ?? Number.POSITIVE_INFINITY) ||
        (a.vendorId < b.vendorId ? -1 : a.vendorId > b.vendorId ? 1 : 0),
    );
  const rest = evaluations
    .filter((evaluation) => evaluation.status !== 'COST_FOUND')
    .sort((a, b) => (a.vendorId < b.vendorId ? -1 : a.vendorId > b.vendorId ? 1 : 0));
  const ranked = [...found, ...rest];
  const best = found[0] ?? null;

  return {
    status: best ? 'COST_FOUND' : 'RFQ_REQUIRED',
    reason: best
      ? 'APPROVED_TIER_MATCH'
      : ranked.length > 0 && ranked.every((evaluation) => evaluation.reason === ranked[0].reason)
        ? ranked[0].reason
        : 'NO_ELIGIBLE_VENDOR',
    quantity,
    currency,
    evaluations: ranked,
    best,
  };
}

/** The selection on its own: the best eligible vendor's cost, or
 *  the RFQ_REQUIRED result explaining why no vendor qualifies.
 *  Lowest cost ranks first ONLY among vendors that already
 *  passed every eligibility gate. */
export async function selectSupplierCost(
  request: SupplierCostRequest,
  client?: SupplierCostClient,
): Promise<SupplierCostResult> {
  return evaluateSupplierCosts(request, client);
}
