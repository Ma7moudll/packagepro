import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '../../lib/prisma';
import { pricingService } from './pricing.service';
import { clearTaxSettingCache } from '../../modules/settings/tax-settings.service';

// Batch T99 — the shipping VAT switch, proven against the REAL
// pricing service on the isolated test database (the brief for
// this batch requires a real Postgres, not mocks: the switch
// changes the tax base inside pricing, and the mocked suites
// cannot see it). The rate below is a labelled TEST fixture
// (10%), not a business value — the launch rate is set from the
// admin page. This file WRITES the TaxSetting singleton, so it
// refuses to run anywhere but a local isolated test database,
// and restores whatever row it found when it finishes.
const TEST_RATE_PERCENT = 10;
const round2 = (n: number) => Math.round(n * 100) / 100;

let slug: string;
let seededConfig: Record<string, string> = {};
let moq: number;
let originalRow: any = undefined;
let createdPricingRuleId: string | null = null;
let createdMaterialId: string | null = null;

async function setSetting(enabled: boolean, taxShipping: boolean) {
  await prisma.taxSetting.upsert({
    where: { id: 'singleton' },
    create: { id: 'singleton', enabled, ratePercent: TEST_RATE_PERCENT, taxShipping },
    update: { enabled, ratePercent: TEST_RATE_PERCENT, taxShipping },
  });
  clearTaxSettingCache();
}

beforeAll(async () => {
  const url = new URL(process.env.DATABASE_URL || '');
  if (!['127.0.0.1', 'localhost'].includes(url.hostname) || !/(test|detail)/.test(url.pathname)) {
    throw new Error('T99 pricing tax-base fixtures require a local isolated test database');
  }
  const product = await prisma.product.findFirst({
    where: { boxType: 'mailer-box', sizeUnit: 'cm', isActive: true },
  });
  if (!product) throw new Error('seeded cm mailer product not found');
  slug = product.slug;
  moq = product.moq;
  // Use the seeded product's own first value for every required option (the
  // draft assumed a material value the real seed does not have).
  const options = await prisma.productOption.findMany({
    where: { productId: product.id },
    include: { values: true },
  });
  for (const opt of options) {
    const v = opt.values.find((x: any) => x.isDefault) ?? opt.values[0];
    if (opt.required && v) seededConfig[opt.key] = v.value;
  }
  originalRow = await prisma.taxSetting.findUnique({ where: { id: 'singleton' } });
  // Local fixture: labelled test margin rule for product type
  // "box" when the isolated test database has none. Never
  // replaces an existing rule; removed in afterAll.
  const existingRule = await prisma.pricingRule.findFirst({
    where: { productType: 'box', ruleType: 'margin', isActive: true },
  });
  if (!existingRule) {
    const rule = await prisma.pricingRule.create({
      data: { productType: 'box', ruleType: 'margin', value: '0.3000' },
    });
    createdPricingRuleId = rule.id;
  }
  // Local fixture: labelled test material for calculatePrice.
  const existingMaterial = await prisma.material.findUnique({ where: { code: 'cardboard-kraft' } });
  if (!existingMaterial) {
    const material = await prisma.material.create({
      data: { name: 'Test Cardboard Kraft', code: 'cardboard-kraft', unitPrice: '0.001000' },
    });
    createdMaterialId = material.id;
  }
});

afterAll(async () => {
  if (originalRow === null) {
    await prisma.taxSetting.deleteMany({ where: { id: 'singleton' } });
  } else if (originalRow) {
    await prisma.taxSetting.upsert({
      where: { id: 'singleton' },
      create: originalRow,
      update: originalRow,
    });
  }
  clearTaxSettingCache();
  if (createdPricingRuleId) {
    await prisma.pricingRule.deleteMany({ where: { id: createdPricingRuleId } });
    createdPricingRuleId = null;
  }
  if (createdMaterialId) {
    await prisma.material.deleteMany({ where: { id: createdMaterialId } });
    createdMaterialId = null;
  }
});

const quoteReq = () => ({
  slug,
  quantity: moq,
  dimensions: { length: 30, width: 20, height: 10, unit: 'cm' as const },
  config: seededConfig,
});

describe('quoteCatalog tax base (T99)', () => {
  it('switch OFF: tax is on the subtotal alone (the pre-T99 total)', async () => {
    await setSetting(true, false);
    const quote = await pricingService.quoteCatalog(quoteReq());
    expect(quote.breakdown.shippingEstimate).toBeGreaterThan(0);
    expect(quote.breakdown.tax).toBe(round2(quote.breakdown.subtotal * (TEST_RATE_PERCENT / 100)));
    expect(quote.breakdown.total).toBe(
      round2(quote.breakdown.subtotal + quote.breakdown.tax + quote.breakdown.shippingEstimate),
    );
  });

  it('switch ON: tax is on subtotal + shipping, rounded once on the combined base', async () => {
    await setSetting(true, true);
    const quote = await pricingService.quoteCatalog(quoteReq());
    // The exact-equality assertion IS the rounding pin: one
    // rounding, applied to (subtotal + shipping) x rate — not
    // the sum of two separately rounded taxes.
    expect(quote.breakdown.tax).toBe(
      round2((quote.breakdown.subtotal + quote.breakdown.shippingEstimate) * (TEST_RATE_PERCENT / 100)),
    );
    expect(quote.breakdown.total).toBe(
      round2(quote.breakdown.subtotal + quote.breakdown.tax + quote.breakdown.shippingEstimate),
    );
  });

  it('switch ON charges strictly more than switch OFF when shipping is positive', async () => {
    await setSetting(true, false);
    const off = await pricingService.quoteCatalog(quoteReq());
    await setSetting(true, true);
    const on = await pricingService.quoteCatalog(quoteReq());
    expect(on.breakdown.subtotal).toBe(off.breakdown.subtotal);
    expect(on.breakdown.shippingEstimate).toBe(off.breakdown.shippingEstimate);
    expect(on.breakdown.tax).toBeGreaterThan(off.breakdown.tax);
  });

  it('VAT off: the switch is inert and the tax is zero', async () => {
    await setSetting(false, true);
    const quote = await pricingService.quoteCatalog(quoteReq());
    expect(quote.breakdown.tax).toBe(0);
  });
});

describe('generic calculatePrice tax base (T99)', () => {
  const genericReq = () => ({
    productType: 'box' as const,
    quantity: 500,
    dimensions: { length: 300, width: 200, height: 100, unit: 'mm' as const },
    materialCode: 'cardboard-kraft',
  });

  it('switch ON: tax is on subtotal + shipping', async () => {
    await setSetting(true, true);
    const result = await pricingService.calculatePrice(genericReq());
    // The service rounds once on the UNROUNDED combined base; the breakdown shows
    // already-rounded parts, so recomputing from them can differ by one cent.
    expect(
      Math.abs(
        result.breakdown.tax -
          (result.breakdown.subtotal + result.breakdown.shippingEstimate) * (TEST_RATE_PERCENT / 100),
      ),
    ).toBeLessThanOrEqual(0.0101);
    expect(result.breakdown.tax).toBeGreaterThan(round2(result.breakdown.subtotal * (TEST_RATE_PERCENT / 100)));
  });

  it('switch OFF: tax is on the subtotal alone', async () => {
    await setSetting(true, false);
    const result = await pricingService.calculatePrice(genericReq());
    expect(result.breakdown.tax).toBe(round2(result.breakdown.subtotal * (TEST_RATE_PERCENT / 100)));
  });
});
