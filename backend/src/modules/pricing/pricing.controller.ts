import { FastifyRequest, FastifyReply } from 'fastify';
import { pricingService } from '../../services/pricing-engine/pricing.service';
import { z } from 'zod';
import { ValidationError } from '../../utils/errors';

const calculatePriceSchema = z.object({
  productType: z.enum(['box', 'bag', 'label']),
  quantity: z.number().int().positive(),
  dimensions: z.object({
    length: z.number().positive(),
    width: z.number().positive(),
    height: z.number().optional(),
    unit: z.enum(['cm', 'mm', 'inch']),
  }),
  materialCode: z.string().optional(),
  complexity: z.enum(['simple', 'medium', 'complex']).optional(),
  // No caller-supplied taxRate (T160 F-13 follow-up / T182b): the rate is
  // decided server-side — the pricing engine falls back to
  // getEffectiveTaxRate() (the admin VAT setting) when no rate is passed,
  // and these public routes never pass one. This one schema serves both
  // /pricing/calculate and /pricing/quantities (the latter via .omit), so
  // removing the field here closes both. An undeclared field is stripped
  // by zod, like every other undeclared field in this API.
  weightPerUnit: z.number().positive().optional(),
});

/** Public route: bound the fan-out (each entry is a priced calculation) and refuse non-integer input. */
export function parseQuantityList(raw: unknown, max = 12): number[] {
  if (typeof raw !== 'string') throw new ValidationError('Invalid quantities');
  const parts = raw.split(',');
  if (parts.length < 1 || parts.length > max) throw new ValidationError('Invalid quantities');
  return parts.map((p) => {
    if (!/^\d{1,7}$/.test(p.trim())) throw new ValidationError('Invalid quantities');
    const n = Number(p.trim());
    if (n < 1) throw new ValidationError('Invalid quantities');
    return n;
  });
}

export class PricingController {
  async calculatePrice(request: FastifyRequest, reply: FastifyReply) {
    const body = calculatePriceSchema.parse(request.body);
    const result = await pricingService.calculatePrice(body);

    // Simple-quote trim (T182b addition): the public simple quote shows
    // the total, the unit price and the VAT line only. Subtotal and
    // shipping stay hidden, and internal cost and margin fields stay out
    // of the public response. The trim lives HERE, at the response
    // construction. Note the service method in this tree already returns
    // its public breakdown (subtotal/tax/shipping/totals, no cost or
    // margin internals); this trim narrows the route further to total,
    // unit price and VAT. The full internal chain exists only in the
    // pure engine function (services/pricing-engine/calculations). The VAT line keeps its existing
    // composition (amount + the applied rate). Unit price is
    // totalPrice / quantity at 2dp, the catalog quote's rounding.
    return reply.send({
      success: true,
      data: {
        totalPrice: result.totalPrice,
        unitPrice: Math.round((result.totalPrice / result.quantity) * 100) / 100,
        breakdown: {
          tax: result.breakdown.tax,
          taxRate: result.breakdown.taxRate,
          total: result.breakdown.total,
        },
        material: {
          code: result.material.code,
          name: result.material.name,
          currency: result.material.currency,
        },
        productType: result.productType,
        quantity: result.quantity,
        dimensions: result.dimensions,
      },
    });
  }

  async getMaterials(_request: FastifyRequest, reply: FastifyReply) {
    const materials = await pricingService.getMaterials();

    // Public pricing surface: names and currency only, never the internal rate-card price.
    return reply.send({
      success: true,
      data: materials.map(({ code, name, currency }) => ({ code, name, currency })),
    });
  }

  async getQuantityPricing(request: FastifyRequest, reply: FastifyReply) {
    const body = calculatePriceSchema.omit({ quantity: true }).parse(request.body);
    const quantities = request.query as { quantities?: string };

    const qtyArray = quantities?.quantities === undefined ? undefined : parseQuantityList(quantities.quantities);

    const result = await pricingService.getQuantityPricing(body, qtyArray);

    // Simple-quote trim (T182b addition): this response already carries
    // exactly the trimmed fields per row — quantity, total, unitPrice —
    // with no subtotal, shipping or internal field, so nothing is
    // removed here; the shape is pinned by
    // pricing-simple-quote-trim-t182b.test.ts so it cannot leak later.
    return reply.send({
      success: true,
      data: result,
    });
  }
}

export const pricingController = new PricingController();
