// Pricing calculation utilities

export interface Dimensions {
  length: number;
  width: number;
  height?: number;
  unit: 'cm' | 'mm' | 'inch';
}

// P1A-1: the legacy estimator (surface-area material cost, heuristic
// conversion table, margin application, generic calculatePrice) is
// removed. The only commercial price is an approved Rate Card price;
// this module now only carries dimensions, shipping and tax helpers
// applied on top of that approved subtotal.

/**
 * Shipping-rate configuration (Batch T209m): the full structure
 * the estimate below prices from — weight bands plus the
 * dimensional-weight divisor and the overweight surcharge.
 */
export interface ShippingRateBand {
  /**
   * Inclusive upper bound of the band, in kg of TOTAL weight.
   * null = no upper bound; only the last band may be open-ended,
   * and the last band must be, so every weight is priced.
   */
  maxWeightKg: number | null;
  /** Band price in EGP. */
  priceEgp: number;
}

export interface ShippingRateConfig {
  bands: ShippingRateBand[];
  /** Dimensional weight = volume (cm3) / this divisor. */
  dimensionalDivisor: number;
  /** Chargeable weight above this many kg is surcharged. */
  surchargeThresholdKg: number;
  /** EGP per chargeable kg above the surcharge threshold. */
  surchargePerKgEgp: number;
}

/**
 * The built-in fallback rates: the values the pre-T209m
 * calculation hardcoded (~55 EGP light parcels up to ~150 EGP
 * heavy, in line with Egyptian courier rates of the Bosta/Mylerz
 * class). Since T209m these are ONLY the fallback: the admin
 * shipping-rate setting (shipping-rate-settings.service) governs
 * once an admin saves rows, and its read path returns exactly
 * this config until then — no behaviour or rate changes until a
 * save happens.
 */
export const DEFAULT_SHIPPING_RATES: ShippingRateConfig = {
  bands: [
    { maxWeightKg: 2, priceEgp: 55 },
    { maxWeightKg: 5, priceEgp: 75 },
    { maxWeightKg: 10, priceEgp: 100 },
    { maxWeightKg: null, priceEgp: 150 },
  ],
  dimensionalDivisor: 5000,
  surchargeThresholdKg: 5,
  surchargePerKgEgp: 10,
};

/**
 * Calculate shipping cost estimate based on dimensions and
 * weight, priced from an explicit rate config (Batch T209m).
 */
export function estimateShippingCostWithRates(
  dimensions: Dimensions,
  quantity: number,
  weightPerUnit: number = 0.1, // kg per unit (default)
  rates: ShippingRateConfig = DEFAULT_SHIPPING_RATES
): number {
  // Simplified shipping calculation
  // In production, this should integrate with shipping APIs
  const totalWeight = quantity * weightPerUnit;

  // Base shipping cost in EGP: the first band whose bound covers
  // the total weight (the open-ended last band covers the rest).
  let baseShipping = rates.bands[rates.bands.length - 1].priceEgp;
  for (const band of rates.bands) {
    if (band.maxWeightKg === null || totalWeight <= band.maxWeightKg) {
      baseShipping = band.priceEgp;
      break;
    }
  }

  // Add dimensional weight calculation
  const { length, width, height, unit } = dimensions;
  let l = length;
  let w = width;
  let h = height || 1;

  if (unit === 'mm') {
    l = l / 10;
    w = w / 10;
    h = h / 10;
  } else if (unit === 'inch') {
    l = l * 2.54;
    w = w * 2.54;
    h = h * 2.54;
  }

  const dimensionalWeight = (l * w * h) / rates.dimensionalDivisor; // DHL formula
  const chargeableWeight = Math.max(totalWeight, dimensionalWeight);

  if (chargeableWeight > rates.surchargeThresholdKg) {
    baseShipping +=
      (chargeableWeight - rates.surchargeThresholdKg) * rates.surchargePerKgEgp; // EGP per extra kg
  }

  return Math.round(baseShipping * 100) / 100;
}

/**
 * The fallback estimate: the pre-T209m behaviour, kept for the
 * synchronous callers. Async pricing paths resolve the admin
 * setting instead (see pricing.service) and call
 * estimateShippingCostWithRates with it.
 */
export function estimateShippingCost(
  dimensions: Dimensions,
  quantity: number,
  weightPerUnit: number = 0.1 // kg per unit (default)
): number {
  return estimateShippingCostWithRates(dimensions, quantity, weightPerUnit, DEFAULT_SHIPPING_RATES);
}

export interface ShippingLine {
  productType: string;
  /** Per-line shipping estimate (already rounded by the pricing engine). */
  shipping: number;
}

/**
 * Pure shipping split (Step-4 Piece 4c): one entry per productType group —
 * the same grouping that multi-vendor purchase orders use (4b) — so a
 * mixed-vendor cart can show shipping per vendor group. The sum of the
 * groups equals the original total by construction. First-seen group
 * order; each group rounded to the cent.
 */
export function groupShippingByProductType(
  lines: ShippingLine[]
): Array<{ productType: string; shipping: number }> {
  const groups = new Map<string, number>();

  for (const line of lines) {
    groups.set(line.productType, (groups.get(line.productType) ?? 0) + line.shipping);
  }

  return Array.from(groups.entries()).map(([productType, shipping]) => ({
    productType,
    shipping: Math.round(shipping * 100) / 100,
  }));
}

/**
 * Calculate tax (simplified - adjust based on business logic)
 */
/**
 * Server-configured default tax rate (DEFAULT_TAX_RATE env, decimal 0-1,
 * e.g. 0.14 for Egyptian VAT). Applied whenever a caller does not pass an
 * explicit taxRate, so cart quotes, order totals and the public calculator
 * all agree. Unset means 0 (pre-change behavior).
 */
export function getConfiguredTaxRate(): number {
  const raw = process.env.DEFAULT_TAX_RATE;
  if (!raw) {
    return 0;
  }
  const rate = Number(raw);
  if (!Number.isFinite(rate) || rate < 0 || rate > 1) {
    throw new Error('DEFAULT_TAX_RATE must be a decimal between 0 and 1');
  }
  return rate;
}

export function calculateTax(subtotal: number, taxRate: number = 0.0): number {
  return subtotal * taxRate;
}
