import { describe, it, expect, beforeAll } from 'vitest';
import { prisma } from '../../lib/prisma';
import { pricingService } from './pricing.service';

// Batch T70 — regression tests for the quoteCatalog dimension range
// check. The seeded mailer-class product stores its limits in cm
// (sizeUnit 'cm', min 2x2x1, max 60x50x40). Before the fix, a request
// in mm was compared raw against the cm limits, so in-range sizes
// were rejected, and the error interpolated the limit objects,
// printing "[object Object]..[object Object]".
describe('quoteCatalog dimension range check (T70)', () => {
  let slug: string;
  let moq: number;
  let max: { length: number; width: number; height: number };
  let min: { length: number; width: number; height: number };
  let config: Record<string, string> = {};

  beforeAll(async () => {
    const product = await prisma.product.findFirst({
      where: { boxType: 'mailer-box', sizeUnit: 'cm', isActive: true },
    });
    if (!product) throw new Error('seeded cm mailer product not found');
    slug = product.slug;
    moq = product.moq;
    max = product.maxDimensions as typeof max;
    min = product.minDimensions as typeof min;
    // Pick a valid value for every option the real catalogue defines
    // (default value if there is one, else the first), so the test does
    // not depend on option codes of a stub.
    const options = await prisma.productOption.findMany({
      where: { productId: product.id },
      include: { values: { orderBy: { sortOrder: 'asc' } } },
    });
    config = {};
    for (const o of options) {
      const v = o.values.find((x) => x.isDefault) ?? o.values[0];
      if (v) config[o.key] = v.value;
    }
  });

  const mid = () => ({
    length: (min.length + max.length) / 2,
    width: (min.width + max.width) / 2,
    height: (min.height + max.height) / 2,
  });

  it('in-range custom size passes the range check and is quote-only (no approved card)', async () => {
    const cm = mid();
    const err: any = await pricingService.quoteCatalog({
      slug,
      quantity: moq,
      dimensions: { length: cm.length * 10, width: cm.width * 10, height: cm.height * 10, unit: 'mm' },
      config,
    }).then(() => null, (e) => e);
    // Range accepted (not DIMENSIONS_OUT_OF_RANGE); custom dimensions
    // have no approved specification key, so QUOTE_REQUIRED.
    expect(err?.reason).toBe('QUOTE_REQUIRED');
  });

  it('rejects an out-of-range mm size with a readable message naming the limits and unit', async () => {
    const cm = mid();
    await expect(
      pricingService.quoteCatalog({
        slug, quantity: moq,
        dimensions: { length: (max.length + 10) * 10, width: cm.width * 10, height: cm.height * 10, unit: 'mm' },
        config,
      })
    ).rejects.toThrow(/length between .* cm/);
    await expect(
      pricingService.quoteCatalog({
        slug, quantity: moq,
        dimensions: { length: (max.length + 10) * 10, width: cm.width * 10, height: cm.height * 10, unit: 'mm' },
        config,
      })
    ).rejects.not.toThrow(/\[object Object\]/);
  });

  it('still rejects an out-of-range cm size, with the readable message', async () => {
    const cm = mid();
    await expect(
      pricingService.quoteCatalog({
        slug, quantity: moq,
        dimensions: { length: max.length + 10, width: cm.width, height: cm.height, unit: 'cm' },
        config,
      })
    ).rejects.toThrow(/length between .* cm/);
  });
});
