import { ERROR_REASONS } from '../../utils/error-reasons';
import { prisma } from '../../lib/prisma';
import { NotFoundError, ValidationError } from '../../utils/errors';
import {
  calculateTax,
  estimateShippingCostWithRates,
  Dimensions,
} from './calculations';
import { getEffectiveTaxRate, getTaxShippingApplies } from '../../modules/settings/tax-settings.service';
import { getEffectiveShippingRates } from '../../modules/settings/shipping-rate-settings.service';
import { assertCommerciallyAvailable } from '../../modules/catalog/product-lifecycle';
import { resolveRateCardPricing } from '../../modules/catalog/rate-card';

export interface PricingRequest {
  productType: 'box' | 'bag' | 'label';
  quantity: number;
  dimensions: Dimensions;
  materialCode?: string;
  complexity?: 'simple' | 'medium' | 'complex';
  taxRate?: number;
  weightPerUnit?: number;
}

/**
 * Customer-facing pricing fields: totals, tax and shipping. Cost and margin internals
 * (materialCost, conversionCost, optionsMarkup, marginAmount, discountFactor, surfaceArea)
 * are computed inside the engine and never returned.
 */
export interface PublicPricingBreakdown {
  subtotal: number;
  discountApplied?: number;
  tax: number;
  taxRate?: number;
  shippingEstimate: number;
  total: number;
}

export interface PricingResponse {
  totalPrice: number;
  unitPrice: number;
  breakdown: PublicPricingBreakdown;
  material: {
    code: string;
    name: string;
    /** ISO currency of the material rate card; lets clients label the price
     *  instead of hardcoding one. The rate-card price itself is internal. */
    currency: string;
  };
  productType: string;
  quantity: number;
  dimensions: Dimensions;
}

// ---------------------------------------------------------------------------
// Catalog pricing (Packhelp-style configurator quotes)
// ---------------------------------------------------------------------------

export interface CatalogQuoteRequest {
  productId?: string;
  slug?: string;
  variantId?: string;
  quantity: number;
  dimensions?: Dimensions;
  config?: Record<string, string>; // option key -> selected value
  complexity?: 'simple' | 'medium' | 'complex';
  taxRate?: number;
  /**
   * Display-only callers (the cart view re-quotes lines already in the cart)
   * may price a variant that has since been archived. Every purchase path
   * (cart add, order creation) leaves this unset and is rejected.
   */
  allowInactiveVariant?: boolean;
  /**
   * Display-only callers (the cart view re-quotes lines already in the cart)
   * may price a product that is no longer Published, so the line stays
   * visible and removable. Every commercial path (catalogue quote, editor
   * configuration, cart add/update, order creation, checkout via order)
   * leaves this unset and is rejected for non-Published products.
   */
  allowNonPublishedForDisplay?: boolean;
}

export interface ResolvedCatalogOption {
  key: string;
  label: string;
  value: string;
  optionLabel: string;
  priceDelta: number | null;
  priceType: string;
}

export interface CatalogQuoteResult {
  product: {
    id: string;
    slug: string;
    name: string;
    productType: string;
    boxType: string | null;
    customisation: string;
    moq: number;
    thumbnail: string | null;
  };
  variant: {
    id: string | null;
    sku: string;
    sizeCode: string | null;
    dimensions: Dimensions;
    custom: boolean;
    /** false when the variant row has been archived (isActive = false). */
    available: boolean;
  };
  quantity: number;
  moq: number;
  config: ResolvedCatalogOption[];
  material: {
    code: string;
    name: string;
    currency: string;
  };
  breakdown: PublicPricingBreakdown;
  totalPrice: number;
  unitPrice: number;
  tiers: Array<{ minQuantity: number; factor: number }>;
}

export class PricingService {
  /**
   * Get all active materials
   */
  async getMaterials(): Promise<Array<{ code: string; name: string; currency: string }>> {
    const materials = await prisma.material.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });

    // Names/currency only: the internal material rate is never a
    // customer price and must not leave the engine.
    return materials.map((m) => ({
      code: m.code,
      name: m.name,
      currency: m.currency,
    }));
  }

  /**
   * Calculate price for a product
   */
  async calculatePrice(request: PricingRequest): Promise<PricingResponse> {
    if (request.quantity < 1) {
      throw new ValidationError('Quantity must be at least 1', undefined, ERROR_REASONS.QUANTITY_MIN);
    }
    if (request.dimensions.length <= 0 || request.dimensions.width <= 0) {
      throw new ValidationError('Invalid dimensions', undefined, ERROR_REASONS.DIMENSIONS_INVALID);
    }
    // P1A-1: the generic estimator is shut down. A request without a
    // catalogue product identity can never match an approved Rate Card,
    // so it can never produce a commercial number. The endpoint is kept
    // for compatibility and always answers QUOTE_REQUIRED; the customer
    // path for such a specification is a separate RFQ, never an order.
    throw new ValidationError(
      'QUOTE_REQUIRED: No approved rate card matches this request',
      undefined,
      ERROR_REASONS.QUOTE_REQUIRED
    );
  }

  /**
   * Quote a catalog product with a variant/custom dimensions + option config.
   * This is the authoritative pricing path for the marketplace configurator.
   */
  async quoteCatalog(request: CatalogQuoteRequest): Promise<CatalogQuoteResult> {
    if (!request.quantity || request.quantity < 1) {
      throw new ValidationError('Quantity must be at least 1', undefined, ERROR_REASONS.QUANTITY_MIN);
    }

    // 1. Load product
    let product: any;
    if (request.slug) {
      product = await prisma.product.findUnique({
        where: { slug: request.slug },
      });
    } else if (request.productId) {
      product = await prisma.product.findUnique({
        where: { id: request.productId },
      });
    }
    if (!product) {
      throw new NotFoundError('Catalog product', ERROR_REASONS.PRODUCT_NOT_FOUND);
    }
    // P0 lifecycle: status is the sole commercial truth. The deprecated
    // isActive mirror is never consulted for pricing; only Published
    // products may be configured/priced/bought.
    // Status is read from the product row here, never from the client.
    if (!request.allowNonPublishedForDisplay) {
      assertCommerciallyAvailable(product);
    }
    if(product.editorDefaults?.readiness?.pricing==='quote_required')throw new ValidationError('QUOTE_REQUIRED: No product-specific rates exist for this product', undefined, ERROR_REASONS.QUOTE_REQUIRED);
    if (request.quantity < product.moq) {
      throw new ValidationError(
        `Minimum order quantity for "${product.name}" is ${product.moq}`, undefined, ERROR_REASONS.MOQ_NOT_MET
      );
    }

    // 2. Load product options
    const optionRows = await prisma.productOption.findMany({
      where: { productId: product.id },
      include: { values: { orderBy: { sortOrder: 'asc' } } },
      orderBy: { sortOrder: 'asc' },
    });

    // 4. Resolve dimensions (variant preset -> base size -> custom dims) so the
    //    option loop below can fall back to variant-derived defaults.
    const config = request.config ?? {};
    const configSize = config.size;
    let variant: any = null;
    if (request.variantId) {
      variant = await prisma.productVariant.findUnique({
        where: { id: request.variantId },
      });
      if (!variant || variant.productId !== product.id) {
        throw new ValidationError('Variant does not belong to this product', undefined, ERROR_REASONS.VARIANT_MISMATCH);
      }
      if (!variant.isActive && !request.allowInactiveVariant) {
        throw new ValidationError(`VARIANT_UNAVAILABLE: Variant "${variant.sku ?? variant.id}" is no longer available`, undefined, ERROR_REASONS.VARIANT_UNAVAILABLE);
      }
      variant = { ...variant, dimensions: variant.dimensions as Dimensions };
    }

    // 3. Resolve selected config against the defined options. Config may come
    //    from the editor's designConfig, which uses frontend alias keys
    //    (selectedMaterial/selectedFinish/selectedSize) and omits keys that a
    //    seeded variant pins (material/printColors/printSides/finish) — those
    //    fall back to the variant so a design saved from the editor quotes,
    //    displays and orders identically to the configurator.
    const resolved: ResolvedCatalogOption[] = [];
    for (const opt of optionRows) {
      let chosen: string | undefined = config[opt.key];
      if (chosen === undefined && opt.key === 'material') chosen = config['selectedMaterial'];
      if (chosen === undefined && opt.key === 'finish') chosen = config['selectedFinish'];
      if (chosen === undefined && opt.key === 'size') chosen = config['selectedSize'];
      if (chosen === undefined && variant) {
        if (opt.key === 'material') chosen = variant.materialCode ?? undefined;
        else if (opt.key === 'printColors') {
          chosen = variant.printMode !== undefined && variant.printMode !== null
            ? String(variant.printMode)
            : undefined;
        } else if (opt.key === 'printSides') {
          chosen = variant.printSides !== undefined && variant.printSides !== null
            ? String(variant.printSides)
            : undefined;
        } else if (opt.key === 'finish') {
          chosen = variant.finish ?? undefined;
        }
      }
      if (chosen === undefined) {
        const def = opt.values.find((v) => v.isDefault);
        chosen = def?.value;
      }
      if (!chosen && opt.required) {
        throw new ValidationError(`"${opt.label}" is required for this product`, undefined, ERROR_REASONS.OPTION_REQUIRED);
      }
      if (chosen) {
        const value = opt.values.find((v) => v.value === chosen);
        if (!value) {
          throw new ValidationError(
            `Invalid value "${chosen}" for option "${opt.label}"`, undefined, ERROR_REASONS.OPTION_INVALID
          );
        }
        resolved.push({
          key: opt.key,
          label: opt.label,
          value: value.value,
          optionLabel: value.label,
          priceDelta: value.priceDelta !== null ? Number(value.priceDelta) : null,
          priceType: value.priceType,
        });
      }
    }

    let dimensions: Dimensions;
    let sizeCode: string | null = null;
    let custom = false;

    if (variant) {
      dimensions = variant.dimensions;
      sizeCode = variant.sizeCode ?? null;
    } else if (configSize && Array.isArray(product.baseSizes)) {
      const baseSize = (product.baseSizes as any[]).find(
        (s) => s.code === configSize
      );
      if (!baseSize) {
        throw new ValidationError(`Unknown size "${configSize}"`, undefined, ERROR_REASONS.SIZE_UNKNOWN);
      }
      dimensions = {
        length: baseSize.length,
        width: baseSize.width,
        height: baseSize.height,
        unit: product.sizeUnit as any,
      };
      sizeCode = baseSize.code;
    } else if (request.dimensions) {
      const min = (product.minDimensions ?? {}) as any;
      const max = (product.maxDimensions ?? {}) as any;
      const d = request.dimensions;
      const len = d.length;
      const wid = d.width;
      const hei = d.height ?? 0;
      // The stored limits are in the product's sizeUnit (schema default
      // cm); the request may arrive in any unit. Compare in cm on both
      // sides — the same conversion calculateSurfaceArea applies — so an
      // in-range size is never rejected for its unit. The priced
      // dimensions below keep the request's own values and unit, so
      // prices for inputs that already worked do not change.
      const toCm = (v: number, unit: string | undefined): number =>
        unit === 'mm' ? v / 10 : unit === 'inch' ? v * 2.54 : v;
      const sizeUnit = (product.sizeUnit as string | undefined) ?? 'cm';
      const reqUnit = d.unit ?? sizeUnit;
      const inRange = (value: number, axis: 'length' | 'width' | 'height'): boolean => {
        const cm = toCm(value, reqUnit);
        if (min[axis] != null && cm < toCm(min[axis], sizeUnit)) return false;
        if (max[axis] != null && cm > toCm(max[axis], sizeUnit)) return false;
        return true;
      };
      if (!inRange(len, 'length') || !inRange(wid, 'width') || !inRange(hei, 'height')) {
        const range = (axis: 'length' | 'width' | 'height'): string | null => {
          if (min[axis] == null && max[axis] == null) return null;
          if (min[axis] != null && max[axis] != null) return `${axis} between ${min[axis]} and ${max[axis]} ${sizeUnit}`;
          return min[axis] != null ? `${axis} at least ${min[axis]} ${sizeUnit}` : `${axis} at most ${max[axis]} ${sizeUnit}`;
        };
        const ranges = (['length', 'width', 'height'] as const).map(range).filter(Boolean).join(', ');
        throw new ValidationError(
          `Dimensions outside the allowed range for this product (${ranges})`, undefined, ERROR_REASONS.DIMENSIONS_OUT_OF_RANGE
        );
      }
      dimensions = { length: len, width: wid, height: hei, unit: d.unit };
      custom = true;
    } else {
      throw new ValidationError('Provide a variant, size or custom dimensions', undefined, ERROR_REASONS.SIZE_REQUIRED);
    }

    // 5. Resolve material from the resolved options first (so the
    // selectedMaterial alias prices the material actually shown), then
    // raw config, variant, and editor default. Never substitute another
    // material: unresolved means QUOTE_REQUIRED.
    const materialCode =
      resolved.find((o) => o.key === 'material')?.value ??
      config.material ??
      config.selectedMaterial ??
      variant?.materialCode ??
      (product.editorDefaults as any)?.defaultMaterial ??
      undefined;
    if (!materialCode) {
      throw new ValidationError(
        'QUOTE_REQUIRED: No approved rate card matches this product and specification',
        undefined,
        ERROR_REASONS.QUOTE_REQUIRED
      );
    }

    // 5a. Approved Rate Card pricing is the ONLY commercial pricing
    // path (P1A-1): exactly one approved card matching product,
    // material, variant/size specification, quantity range and
    // validity may produce a price. Custom dimensions never match a
    // null-size card. Anything else is QUOTE_REQUIRED with no number
    // and no legacy fallback. The card unit price is the customer
    // price: no supplier cost or margin is computed or exposed here.
    {
      const cards = await prisma.rateCard.findMany({ where: { productId: product.id, materialCode } });
      const resolution = resolveRateCardPricing(cards, {
        productId: product.id,
        materialCode,
        quantity: request.quantity,
        variantId: variant?.id ?? null,
        sizeCode: sizeCode ?? null,
        customDimensions: custom,
      });
      const hasPricedOptions = resolved.some(
        (o) => o.priceDelta != null && o.priceDelta !== 0
      );
      if (resolution.kind === 'quote_required' || (resolution.kind === 'priced' && hasPricedOptions)) {
        throw new ValidationError(
          'QUOTE_REQUIRED: No approved rate card matches this product, material, specification and quantity',
          undefined,
          ERROR_REASONS.QUOTE_REQUIRED
        );
      }
      if (resolution.kind === 'priced') {
        const card = resolution.card;
        if ((card.currency ?? 'EGP') !== 'EGP') {
          throw new ValidationError(
            'QUOTE_REQUIRED: Approved rate card is not EGP',
            undefined,
            ERROR_REASONS.QUOTE_REQUIRED
          );
        }
        const unitPrice = Number(card.unitPrice);
        if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
          throw new ValidationError(
            'QUOTE_REQUIRED: Approved rate card price is not usable',
            undefined,
            ERROR_REASONS.QUOTE_REQUIRED
          );
        }
        const quantity = request.quantity;
        const subtotal = Math.round(unitPrice * quantity * 100) / 100;
        const shippingEstimate = estimateShippingCostWithRates(
          dimensions,
          quantity,
          product.boxType === 'label' || product.boxType === 'poly-mailer' ? 0.03 : undefined,
          await getEffectiveShippingRates()
        );
        const taxRate = request.taxRate ?? (await getEffectiveTaxRate());
        const tax = calculateTax(
          (await getTaxShippingApplies()) ? subtotal + shippingEstimate : subtotal,
          taxRate
        );
        const total = Math.round((subtotal + tax + shippingEstimate) * 100) / 100;
        const printMode = config.printColors ?? variant?.printMode ?? 'none';
        const finish = config.finish ?? variant?.finish ?? 'none';
        const sku = [
          product.productType,
          product.boxType ?? product.productType,
          sizeCode ?? 'custom',
          materialCode,
          `print-${printMode}`,
          `finish-${finish}`,
        ].join('--');
        return {
          product: {
            id: product.id,
            slug: product.slug,
            name: product.name,
            productType: product.productType,
            boxType: product.boxType,
            customisation: product.customisation,
            moq: product.moq,
            thumbnail: product.thumbnail,
            status: product.status ?? 'draft',
            catalogPreview: product.catalogPreview ?? false,
            previewOnly: (product.status ?? 'draft') !== 'published',
          } as any,
          variant: {
            id: variant?.id ?? null,
            sku,
            sizeCode,
            dimensions,
            custom,
            available: variant ? variant.isActive !== false : true,
          },
          quantity,
          moq: product.moq,
          config: resolved.map((o) => ({ ...o, priceDelta: null })),
          material: { code: materialCode, name: materialCode, currency: 'EGP' },
          breakdown: {
            subtotal,
            tax: Math.round(tax * 100) / 100,
            taxRate,
            shippingEstimate: Math.round(shippingEstimate * 100) / 100,
            total,
          },
          totalPrice: total,
          unitPrice: Math.round(unitPrice * 100) / 100,
          // Discount tiers are not part of any approved card; never expose factors.
          tiers: [],
        };
      }
    }

    // Unreachable: resolution is priced (returned above) or
    // quote_required (thrown above). Kept as a fail-closed guard so no
    // future edit can silently reintroduce an estimated price.
    throw new ValidationError(
      'QUOTE_REQUIRED: No approved rate card matches this product, material, specification and quantity',
      undefined,
      ERROR_REASONS.QUOTE_REQUIRED
    );
  }

  /**
   * Get pricing breakdown for multiple quantities (for quantity selection UI)
   */
  async getQuantityPricing(
    _baseRequest: Omit<PricingRequest, 'quantity'>,
    _quantities: number[] = [100, 250, 500, 1000, 2500, 5000]
  ): Promise<Array<{ quantity: number; total: number; unitPrice: number }>> {
    // Same shutdown as calculatePrice: no product identity, no approved
    // Rate Card match, no number.
    throw new ValidationError(
      'QUOTE_REQUIRED: No approved rate card matches this request',
      undefined,
      ERROR_REASONS.QUOTE_REQUIRED
    );
  }
}

export const pricingService = new PricingService();
