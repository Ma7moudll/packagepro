// Pricing calculation utilities

export interface Dimensions {
  length: number;
  width: number;
  height?: number;
  unit: 'cm' | 'mm' | 'inch';
}

export interface MaterialCost {
  code: string;
  name: string;
  unitPrice: number;
  currency: string;
}

export interface PricingBreakdown {
  surfaceArea: number;
  materialCost: number;
  conversionCost: number;
  // Catalog-aware additions (present when pricing a catalog product/variant):
  optionsMarkup?: number; // total option upcharges (per-unit deltas x qty)
  optionsMarkupPerUnit?: number; // per-unit option upcharge
  discountFactor?: number; // applied quantity-discount factor (1 = none)
  discountApplied?: number; // dollar value of the quantity discount
  marginAmount: number;
  subtotal: number;
  tax: number;
  shippingEstimate: number;
  total: number;
  taxRate?: number; // Batch T81: effective rate behind `tax`, when known
}

/**
 * Calculate surface area of a box/bag in square units
 */
export function calculateSurfaceArea(
  dimensions: Dimensions,
  productType: 'box' | 'bag' | 'label'
): number {
  const { length, width, height, unit } = dimensions;

  // Convert to cm for consistency
  let l = length;
  let w = width;
  let h = height || 0;

  if (unit === 'mm') {
    l = l / 10;
    w = w / 10;
    h = h / 10;
  } else if (unit === 'inch') {
    l = l * 2.54;
    w = w * 2.54;
    h = h * 2.54;
  }

  let area = 0;

  if (productType === 'box' && h > 0) {
    // Box surface area: 2*(l*w + l*h + w*h)
    area = 2 * (l * w + l * h + w * h);
  } else if (productType === 'bag') {
    // Bag: front + back + sides + bottom
    // Simplified: 2*(l*w) + 2*(l*h) + w*h (if height exists)
    if (h > 0) {
      area = 2 * (l * w + l * h) + w * h;
    } else {
      area = 2 * l * w; // Flat bag
    }
  } else if (productType === 'label') {
    // Label: simple area
    area = l * w;
  }

  return Math.round(area * 100) / 100; // Round to 2 decimal places
}

/**
 * Calculate material cost based on surface area and material price
 */
export function calculateMaterialCost(
  surfaceArea: number,
  material: MaterialCost,
  quantity: number
): number {
  const costPerUnit = surfaceArea * material.unitPrice;
  return costPerUnit * quantity;
}

/**
 * Calculate conversion cost (printing, die-cutting, labor)
 */
export function calculateConversionCost(
  productType: string,
  quantity: number,
  surfaceArea: number,
  complexity: 'simple' | 'medium' | 'complex' = 'medium'
): number {
  // Base conversion costs per unit (in EGP), calibrated to Egyptian
  // die-cutting/printing labor at low quantities.
  const baseCosts: Record<string, Record<string, number>> = {
    box: {
      simple: 5,
      medium: 8,
      complex: 12,
    },
    bag: {
      simple: 3,
      medium: 4.5,
      complex: 7,
    },
    label: {
      simple: 0.4,
      medium: 0.6,
      complex: 0.9,
    },
  };

  const baseCost =
    baseCosts[productType]?.[complexity] || baseCosts.box.medium;

  // Add area-based adjustment (larger items cost more)
  const areaMultiplier = Math.max(1, surfaceArea / 1000); // Base 1000 sq cm

  // Quantity discount
  let quantityMultiplier = 1;
  if (quantity >= 1000) {
    quantityMultiplier = 0.85; // 15% discount
  } else if (quantity >= 500) {
    quantityMultiplier = 0.90; // 10% discount
  } else if (quantity >= 250) {
    quantityMultiplier = 0.95; // 5% discount
  }

  return baseCost * areaMultiplier * quantityMultiplier * quantity;
}

/**
 * Apply margin to cost
 */
export function applyMargin(
  cost: number,
  marginPercent: number
): { cost: number; margin: number } {
  const margin = cost * marginPercent;
  return {
    cost: cost + margin,
    margin,
  };
}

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

/**
 * Complete pricing calculation
 */
export function calculatePrice(
  dimensions: Dimensions,
  productType: 'box' | 'bag' | 'label',
  quantity: number,
  material: MaterialCost,
  marginPercent: number,
  complexity: 'simple' | 'medium' | 'complex' = 'medium',
  taxRate: number = 0.0,
  weightPerUnit?: number,
  // Batch T99: when true, the tax base is subtotal + shipping
  // (the admin shipping VAT switch). Default false preserves the
  // pre-T99 base for every other caller.
  taxShipping: boolean = false,
  // Batch T209m: the shipping rates to price from. Optional and
  // defaulted to the built-in fallback so every existing caller
  // keeps its exact behaviour; the async pricing service passes
  // the admin setting it resolved.
  shippingRates: ShippingRateConfig = DEFAULT_SHIPPING_RATES
): PricingBreakdown {
  // 1. Calculate surface area
  const surfaceArea = calculateSurfaceArea(dimensions, productType);

  // 2. Calculate material cost
  const materialCost = calculateMaterialCost(surfaceArea, material, quantity);

  // 3. Calculate conversion cost
  const conversionCost = calculateConversionCost(
    productType,
    quantity,
    surfaceArea,
    complexity
  );

  // 4. Total cost before margin
  const baseCost = materialCost + conversionCost;

  // 5. Apply margin
  const { cost: subtotal, margin: marginAmount } = applyMargin(
    baseCost,
    marginPercent
  );

  // 6. Estimate shipping (Batch T99: computed before tax,
  // because the shipping switch makes it part of the tax base)
  const shippingEstimate = estimateShippingCostWithRates(
    dimensions,
    quantity,
    weightPerUnit,
    shippingRates
  );

  // 7. Calculate tax — on the subtotal alone, or on subtotal +
  // shipping when the admin shipping VAT switch is on. Rounded
  // once, on the combined base, when the breakdown is assembled.
  const tax = calculateTax(taxShipping ? subtotal + shippingEstimate : subtotal, taxRate);

  // 8. Total
  const total = subtotal + tax + shippingEstimate;

  return {
    surfaceArea,
    materialCost: Math.round(materialCost * 100) / 100,
    conversionCost: Math.round(conversionCost * 100) / 100,
    marginAmount: Math.round(marginAmount * 100) / 100,
    subtotal: Math.round(subtotal * 100) / 100,
    tax: Math.round(tax * 100) / 100,
    // Batch T81: the effective rate that produced this tax, so
    // customer surfaces can label the VAT line with its rate.
    taxRate,
    shippingEstimate: Math.round(shippingEstimate * 100) / 100,
    total: Math.round(total * 100) / 100,
  };
}
