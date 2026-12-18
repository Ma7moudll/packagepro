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
  async calculatePrice(request: FastifyRequest, _reply: FastifyReply) {
    const body = calculatePriceSchema.parse(request.body);
    // P1A-1: endpoint kept for compatibility; without a catalogue
    // product identity no approved Rate Card can match, so the service
    // always answers QUOTE_REQUIRED with no number.
    return pricingService.calculatePrice(body);
  }

  async getMaterials(_request: FastifyRequest, reply: FastifyReply) {
    const materials = await pricingService.getMaterials();

    // Public pricing surface: names and currency only, never the internal rate-card price.
    return reply.send({
      success: true,
      data: materials.map(({ code, name, currency }) => ({ code, name, currency })),
    });
  }

  async getQuantityPricing(request: FastifyRequest, _reply: FastifyReply) {
    const body = calculatePriceSchema.omit({ quantity: true }).parse(request.body);
    const quantities = request.query as { quantities?: string };
    const qtyArray = quantities?.quantities === undefined ? undefined : parseQuantityList(quantities.quantities);
    return pricingService.getQuantityPricing(body, qtyArray);
  }
}

export const pricingController = new PricingController();
