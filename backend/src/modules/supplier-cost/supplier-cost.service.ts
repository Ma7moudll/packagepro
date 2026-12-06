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
 *   the verification lifecycle); where the vendor declares
 *   capabilities, one must match the product; the vendor-level
 *   MOQ (Vendor.minOrderQuantity) must be met. Monthly capacity
 *   is reported where the data carries it, never invented.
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

  const activeCaps = capabilities.filter((cap) => cap.isActive);
  if (activeCaps.length > 0) {
    const matches = activeCaps.some(
      (cap) =>
        (cap.productId !== null && cap.productId === request.productId) ||
        (cap.productId === null &&
          product !== null &&
          cap.boxType !== null &&
          product.boxType !== null &&
          cap.boxType === product.boxType) ||
        (cap.productId === null &&
          product !== null &&
          cap.pricingFamily !== null &&
          cap.pricingFamily === product.productType),
    );
    if (!matches) {
      return emptyEvaluation(
        vendor,
        base,
        'CAPABILITY_MISMATCH',
        'no active capability of this vendor matches the product',
      );
    }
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

export async function evaluateSupplierCosts(request: SupplierCostRequest): Promise<SupplierCostResult> {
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
    product = (await prisma.product.findUnique({ where: { id: productId } })) as typeof product;
    if (!product) throw new NotFoundError('Catalog product');
  }
  if (materialCode !== null) {
    const material = await prisma.material.findUnique({ where: { code: materialCode } });
    if (!material) throw new ValidationError(`unknown materialCode: ${materialCode}`);
  }

  let vendors: VendorRow[];
  if (request.vendorId !== undefined && request.vendorId !== null) {
    const vendor = (await prisma.vendor.findUnique({
      where: { id: request.vendorId },
    })) as VendorRow | null;
    if (!vendor) throw new NotFoundError('Vendor');
    vendors = [vendor];
  } else {
    vendors = (await prisma.vendor.findMany({ orderBy: [{ id: 'asc' }] })) as VendorRow[];
  }

  const evaluations: VendorCostEvaluation[] = [];
  for (const vendor of vendors) {
    const [tiers, capabilities] = await Promise.all([
      prisma.vendorPriceTier.findMany({ where: { vendorId: vendor.id } }),
      prisma.vendorCapability.findMany({ where: { vendorId: vendor.id } }),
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
export async function selectSupplierCost(request: SupplierCostRequest): Promise<SupplierCostResult> {
  return evaluateSupplierCosts(request);
}
