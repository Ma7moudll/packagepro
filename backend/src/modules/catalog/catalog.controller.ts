import { FastifyRequest, FastifyReply } from 'fastify';
import { z } from 'zod';
import { catalogService } from './catalog.service';

const listQuerySchema = z.object({
  category: z.string().optional(),
  subcategory: z.string().optional(),
});

const quoteSchema = z.object({
  variantId: z.string().optional(),
  quantity: z.number().int().min(1),
  dimensions: z
    .object({
      length: z.number().positive(),
      width: z.number().positive(),
      height: z.number().optional(),
      unit: z.enum(['cm', 'mm', 'inch']),
    })
    .optional(),
  config: z.record(z.string(), z.string()).optional(),
  complexity: z.enum(['simple', 'medium', 'complex']).optional(),
  // No caller-supplied taxRate (T160 F-13 / T178): the rate is decided
  // server-side — the pricing engine falls back to getEffectiveTaxRate()
  // (the admin VAT setting) when no rate is passed, and this public route
  // never passes one. An undeclared field here is stripped by zod, like
  // every other undeclared field in this API.
});

export class CatalogController {
  async list(request: FastifyRequest, reply: FastifyReply) {
    const query = listQuerySchema.parse(request.query ?? {});
    const data = await catalogService.listCategories(query);
    return reply.send({ success: true, data });
  }

  async getBySlug(request: FastifyRequest, reply: FastifyReply) {
    const { slug } = request.params as { slug: string };
    const data = await catalogService.getProductBySlug(slug);
    return reply.send({ success: true, data });
  }

  async quote(request: FastifyRequest, reply: FastifyReply) {
    const { slug } = request.params as { slug: string };
    const body = quoteSchema.parse(request.body);
    const data = await catalogService.quote({
      slug,
      variantId: body.variantId,
      quantity: body.quantity,
      dimensions: body.dimensions,
      config: body.config,
      complexity: body.complexity,
    });
    return reply.send({ success: true, data });
  }

  async editorConfig(request: FastifyRequest, reply: FastifyReply) {
    const { slug } = request.params as { slug: string };
    const query = z.object({ quantity: z.coerce.number().int().min(1).optional() }).parse(request.query ?? {});
    const data = await catalogService.getEditorConfig(slug, query.quantity);
    return reply.send({ success: true, data });
  }
}

export const catalogController = new CatalogController();