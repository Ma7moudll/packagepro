import { prisma } from '../../lib/prisma';
import { ValidationError } from '../../utils/errors';

/**
 * Central productSlug -> productId resolution, shared by the RFQ,
 * quote-acceptance and purchase-order paths. An unknown slug is
 * refused explicitly; there is never a material-only fallback.
 */
export async function resolveProductIdBySlug(slug: string): Promise<string> {
  const product = await prisma.product.findUnique({ where: { slug } });
  if (!product) {
    throw new ValidationError(`unknown product slug: ${slug}`);
  }
  return product.id;
}
