import { beforeEach, describe, expect, it, vi } from 'vitest';

// Mission Phase B (F2) — the capability gate, dimension-aware.
// Mocked-prisma unit style, mirroring supplier-cost-rfq.test.ts.
// All vendors, tiers and prices here are fixtures.
//
// These legs pin the REVISED plan §4.4 outcomes for the six
// discovery rig legs (PB-1..PB-6) plus the brief's capability /
// cost matrix. The base behaviour they replace (the discovery
// rig, run failing-first on ad27948): PB-2 COST_FOUND and PB-6
// best = the capability-less vendor — the selection inversion
// that DEC-1 + B1 + B2 abolish.

const MockDecimal = vi.hoisted(
  () =>
    class MockDecimal {
      v: number;
      constructor(value: unknown) {
        this.v = value instanceof MockDecimal ? value.v : Number(value ?? 0);
      }
      plus(other: unknown) {
        return new MockDecimal(this.v + Number((other as MockDecimal)?.v ?? other));
      }
      times(other: unknown) {
        return new MockDecimal(this.v * Number((other as MockDecimal)?.v ?? other));
      }
      comparedTo(other: unknown) {
        const d = this.v - Number((other as MockDecimal)?.v ?? other);
        return d < 0 ? -1 : d > 0 ? 1 : 0;
      }
      toFixed(dp: number) {
        return this.v.toFixed(dp);
      }
      toString() {
        return String(this.v);
      }
    },
);

vi.mock('@prisma/client', () => ({
  Prisma: { Decimal: MockDecimal },
  PrismaClient: class {},
}));

const db = vi.hoisted(() => ({
  vendors: [] as any[],
  tiers: [] as any[],
  capabilities: [] as any[],
  products: new Map<string, any>(),
  materials: new Map<string, any>(),
}));

vi.mock('../../lib/prisma', () => ({
  prisma: {
    product: { findUnique: vi.fn(async ({ where }: any) => db.products.get(where.id) ?? null) },
    material: { findUnique: vi.fn(async ({ where }: any) => db.materials.get(where.code) ?? null) },
    vendor: {
      findUnique: vi.fn(async ({ where }: any) => db.vendors.find((v) => v.id === where.id) ?? null),
      findMany: vi.fn(async () => [...db.vendors].sort((a, b) => (a.id < b.id ? -1 : 1))),
    },
    vendorPriceTier: {
      findMany: vi.fn(async ({ where }: any) => db.tiers.filter((t) => t.vendorId === where.vendorId)),
    },
    vendorCapability: {
      findMany: vi.fn(async ({ where }: any) =>
        db.capabilities.filter((c) => c.vendorId === where.vendorId),
      ),
    },
  },
}));

import { evaluateSupplierCosts } from './supplier-cost.service';

const NOW = new Date('2026-06-01T00:00:00.000Z');
const PAST = new Date('2026-01-01T00:00:00.000Z');
const FUTURE = new Date('2027-01-01T00:00:00.000Z');

function vendor(id: string, overrides: Record<string, unknown> = {}) {
  db.vendors.push({
    id,
    companyName: `Company ${id}`,
    isActive: true,
    status: 'verified',
    minOrderQuantity: null,
    monthlyCapacity: null,
    ...overrides,
  });
}

function tier(id: string, vendorId: string, overrides: Record<string, unknown> = {}) {
  db.tiers.push({
    id,
    vendorId,
    productId: null,
    materialCode: 'corrugated-kraft',
    minQuantity: 1,
    maxQuantity: null,
    unitCost: new MockDecimal(10),
    approvalStatus: 'approved',
    currency: 'EGP',
    leadTimeDays: 5,
    validFrom: PAST,
    validUntil: FUTURE,
    isActive: true,
    ...overrides,
  });
}

function cap(vendorId: string, overrides: Record<string, unknown> = {}) {
  db.capabilities.push({
    vendorId,
    productId: null,
    boxType: null,
    pricingFamily: null,
    materialCode: null,
    isActive: true,
    ...overrides,
  });
}

const MATERIAL_ONLY = {
  productId: null,
  materialCode: 'corrugated-kraft',
  quantity: 100,
  currency: 'EGP',
  now: NOW,
};

beforeEach(() => {
  db.vendors = [];
  db.tiers = [];
  db.capabilities = [];
  db.products = new Map([['prod-1', { id: 'prod-1', productType: 'box', boxType: 'mailer' }]]);
  db.materials = new Map([
    ['corrugated-kraft', { code: 'corrugated-kraft' }],
    ['corrugated_kraft', { code: 'corrugated_kraft' }],
  ]);
  // The discovery rig's market: A declares a product capability,
  // B declares nothing, C declares a boxType capability; all
  // three hold the same approved material tier.
  vendor('v-a');
  vendor('v-b');
  vendor('v-c');
  cap('v-a', { productId: 'prod-1' });
  cap('v-c', { boxType: 'mailer' });
  tier('t-a', 'v-a');
  tier('t-b', 'v-b');
  tier('t-c', 'v-c');
});

describe('PB legs — revised plan §4.4 outcomes', () => {
  it('PB-1: a product capability with NULL material refuses a material-only request (B1)', async () => {
    const result = await evaluateSupplierCosts({ ...MATERIAL_ONLY, vendorId: 'v-a' });
    const evaluation = result.evaluations[0];
    expect(evaluation.reason).toBe('CAPABILITY_MISMATCH');
    expect(evaluation.selectionReason).toMatch(/material capability unverified/);
  });

  it('PB-2 FLIPS: the capability-less vendor is refused, never selected (B2)', async () => {
    const result = await evaluateSupplierCosts({ ...MATERIAL_ONLY, vendorId: 'v-b' });
    const evaluation = result.evaluations[0];
    expect(evaluation.status).toBe('RFQ_REQUIRED');
    expect(evaluation.reason).toBe('CAPABILITY_MISMATCH');
    expect(evaluation.selectionReason).toMatch(/no active capabilities/);
  });

  it('PB-3: a boxType capability does not satisfy a product-less material request', async () => {
    const result = await evaluateSupplierCosts({ ...MATERIAL_ONLY, vendorId: 'v-c' });
    expect(result.evaluations[0].reason).toBe('CAPABILITY_MISMATCH');
  });

  it('PB-4 control: a product-only request makes no material demand', async () => {
    tier('t-a2', 'v-a', { productId: 'prod-1', materialCode: null });
    const result = await evaluateSupplierCosts({
      productId: 'prod-1',
      materialCode: null,
      quantity: 100,
      currency: 'EGP',
      vendorId: 'v-a',
      now: NOW,
    });
    expect(result.evaluations[0].status).toBe('COST_FOUND');
  });

  it('PB-5: an unknown materialCode throws before evaluation (Material-table boundary)', async () => {
    await expect(
      evaluateSupplierCosts({ ...MATERIAL_ONLY, materialCode: 'egyptian-white' }),
    ).rejects.toThrow(/unknown materialCode/);
  });

  it('PB-6: whole-market — best is null and every vendor is CAPABILITY_MISMATCH', async () => {
    const result = await evaluateSupplierCosts({ ...MATERIAL_ONLY });
    expect(result.status).toBe('RFQ_REQUIRED');
    expect(result.best).toBeNull();
    expect(result.evaluations).toHaveLength(3);
    expect(result.evaluations.every((e) => e.reason === 'CAPABILITY_MISMATCH')).toBe(true);
    expect(result.reason).toBe('CAPABILITY_MISMATCH');
  });
});

describe('capability matrix (brief §4)', () => {
  it('a material-only capability row satisfies a material-only request (T-CAP-2)', async () => {
    vendor('v-d');
    cap('v-d', { materialCode: 'corrugated-kraft' });
    tier('t-d', 'v-d', { unitCost: new MockDecimal(9) });
    const result = await evaluateSupplierCosts({ ...MATERIAL_ONLY, vendorId: 'v-d' });
    expect(result.evaluations[0].status).toBe('COST_FOUND');
    expect(result.evaluations[0].totalCost).toBe('900.00');
  });

  it('a product+material row matching both dimensions prices a full request', async () => {
    vendor('v-e');
    cap('v-e', { productId: 'prod-1', materialCode: 'corrugated-kraft' });
    tier('t-e', 'v-e', { productId: 'prod-1' });
    const result = await evaluateSupplierCosts({
      productId: 'prod-1',
      materialCode: 'corrugated-kraft',
      quantity: 10,
      currency: 'EGP',
      vendorId: 'v-e',
      now: NOW,
    });
    expect(result.evaluations[0].status).toBe('COST_FOUND');
  });

  it('product matches but the recorded material is a DIFFERENT code: refused, named as material', async () => {
    vendor('v-f');
    cap('v-f', { productId: 'prod-1', materialCode: 'corrugated_kraft' });
    tier('t-f', 'v-f', { productId: 'prod-1' });
    const result = await evaluateSupplierCosts({
      productId: 'prod-1',
      materialCode: 'corrugated-kraft',
      quantity: 10,
      currency: 'EGP',
      vendorId: 'v-f',
      now: NOW,
    });
    const evaluation = result.evaluations[0];
    expect(evaluation.reason).toBe('CAPABILITY_MISMATCH');
    expect(evaluation.selectionReason).toMatch(/matches material 'corrugated-kraft'/);
  });

  it('case/spelling variants are distinct codes: corrugated_kraft does not satisfy corrugated-kraft (T-CAP-8)', async () => {
    vendor('v-g');
    cap('v-g', { materialCode: 'corrugated_kraft' });
    tier('t-g', 'v-g', { materialCode: 'corrugated_kraft' });
    const result = await evaluateSupplierCosts({ ...MATERIAL_ONLY, vendorId: 'v-g' });
    expect(result.evaluations[0].reason).toBe('CAPABILITY_MISMATCH');
  });

  it('inactive-only capability rows count as no capabilities', async () => {
    vendor('v-h');
    cap('v-h', { materialCode: 'corrugated-kraft', isActive: false });
    tier('t-h', 'v-h');
    const result = await evaluateSupplierCosts({ ...MATERIAL_ONLY, vendorId: 'v-h' });
    expect(result.evaluations[0].reason).toBe('CAPABILITY_MISMATCH');
    expect(result.evaluations[0].selectionReason).toMatch(/no active capabilities/);
  });

  it('an unverified vendor is refused on status before capability is read', async () => {
    vendor('v-i', { status: 'pending' });
    cap('v-i', { materialCode: 'corrugated-kraft' });
    tier('t-i', 'v-i');
    const result = await evaluateSupplierCosts({ ...MATERIAL_ONLY, vendorId: 'v-i' });
    expect(result.evaluations[0].reason).toBe('VENDOR_NOT_VERIFIED');
  });

  it('capability without approved cost: the gate passes and the price gates answer (NO_MATCHING_TIER)', async () => {
    vendor('v-j');
    cap('v-j', { materialCode: 'corrugated-kraft' });
    const result = await evaluateSupplierCosts({ ...MATERIAL_ONLY, vendorId: 'v-j' });
    expect(result.evaluations[0].reason).toBe('NO_MATCHING_TIER');
  });

  it('price without capability: a tier never substitutes for a capability row', async () => {
    vendor('v-k');
    tier('t-k', 'v-k');
    const result = await evaluateSupplierCosts({ ...MATERIAL_ONLY, vendorId: 'v-k' });
    expect(result.evaluations[0].reason).toBe('CAPABILITY_MISMATCH');
  });

  it('the MOQ gate still runs after the capability gate', async () => {
    vendor('v-l', { minOrderQuantity: 500 });
    cap('v-l', { materialCode: 'corrugated-kraft' });
    tier('t-l', 'v-l');
    const result = await evaluateSupplierCosts({ ...MATERIAL_ONLY, vendorId: 'v-l' });
    expect(result.evaluations[0].reason).toBe('BELOW_VENDOR_MOQ');
  });

  it('a material-only row does NOT satisfy a product request', async () => {
    vendor('v-m');
    cap('v-m', { materialCode: 'corrugated-kraft' });
    tier('t-m', 'v-m', { productId: 'prod-1' });
    const result = await evaluateSupplierCosts({
      productId: 'prod-1',
      materialCode: null,
      quantity: 10,
      currency: 'EGP',
      vendorId: 'v-m',
      now: NOW,
    });
    const evaluation = result.evaluations[0];
    expect(evaluation.reason).toBe('CAPABILITY_MISMATCH');
    expect(evaluation.selectionReason).toMatch(/matches the product/);
  });

  it('a dimensionless vendor-scoped request is matched by any active row (the PO path)', async () => {
    vendor('v-n');
    cap('v-n', { productId: 'prod-1' });
    tier('t-n', 'v-n', { productId: null, materialCode: null });
    const result = await evaluateSupplierCosts({
      productId: null,
      materialCode: null,
      quantity: 10,
      currency: 'EGP',
      vendorId: 'v-n',
      now: NOW,
    });
    expect(result.evaluations[0].status).toBe('COST_FOUND');
  });

  it('an expired approved tier is refused by name once the gate passes', async () => {
    vendor('v-o');
    cap('v-o', { materialCode: 'corrugated-kraft' });
    tier('t-o', 'v-o', { validUntil: new Date('2026-05-01T00:00:00.000Z') });
    const result = await evaluateSupplierCosts({ ...MATERIAL_ONLY, vendorId: 'v-o' });
    expect(result.evaluations[0].reason).toBe('PRICE_EXPIRED');
  });

  it('a foreign-currency tier is refused by name once the gate passes', async () => {
    vendor('v-p');
    cap('v-p', { materialCode: 'corrugated-kraft' });
    tier('t-p', 'v-p', { currency: 'USD' });
    const result = await evaluateSupplierCosts({ ...MATERIAL_ONLY, vendorId: 'v-p' });
    expect(result.evaluations[0].reason).toBe('CURRENCY_MISMATCH');
  });
});
