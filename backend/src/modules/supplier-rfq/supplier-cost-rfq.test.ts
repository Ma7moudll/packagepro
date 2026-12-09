import { beforeEach, describe, expect, it, vi } from 'vitest';

// Mission Stage 3 (roadmap step 3): the supplier cost engine,
// the RFQ cycle, and the isolation rules around both.
// Mocked-prisma unit style, mirroring quote.service.test.ts /
// vendor-supplier.test.ts. All vendors, tiers, prices and
// margins in this file are fixtures, not business data.
//
// Boundaries these legs guard:
// - a supplier cost exists ONLY in an approved, active,
//   in-window, right-currency VendorPriceTier — never as a
//   percentage of any sale price (the retired 60% rule);
// - eligibility gates (active / verified / capability / MOQ)
//   run before price, per vendor, independently;
// - an RFQ response is never a price until an ADMIN approves
//   it into a tier, with the decision in the audit log;
// - a vendor sees only its own invitations/responses; a
//   customer sees no supplier cost or raw response anywhere.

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
  toNumber() {
    return this.v;
  }
}

vi.mock('@prisma/client', () => ({
  UserRole: { ADMIN: 'ADMIN', CUSTOMER: 'CUSTOMER', VENDOR: 'VENDOR' },
  AuditAction: {
    QUOTE_REQUEST_CREATED: 'QUOTE_REQUEST_CREATED',
    QUOTE_REQUEST_REVIEW_STARTED: 'QUOTE_REQUEST_REVIEW_STARTED',
    QUOTE_REQUEST_NOTES_UPDATED: 'QUOTE_REQUEST_NOTES_UPDATED',
    QUOTE_COMPOSED: 'QUOTE_COMPOSED',
    QUOTE_ISSUED: 'QUOTE_ISSUED',
    QUOTE_ACCEPTED: 'QUOTE_ACCEPTED',
    QUOTE_DECLINED: 'QUOTE_DECLINED',
    QUOTE_EXPIRED: 'QUOTE_EXPIRED',
    ORDER_CREATED_FROM_QUOTE: 'ORDER_CREATED_FROM_QUOTE',
    VENDOR_SUPPLIER_PROFILE_CHANGED: 'VENDOR_SUPPLIER_PROFILE_CHANGED',
    VENDOR_CAPABILITY_CHANGED: 'VENDOR_CAPABILITY_CHANGED',
    VENDOR_PRICE_TIER_CHANGED: 'VENDOR_PRICE_TIER_CHANGED',
    SUPPLIER_RFQ_CREATED: 'SUPPLIER_RFQ_CREATED',
    SUPPLIER_RFQ_RESPONSE_RECORDED: 'SUPPLIER_RFQ_RESPONSE_RECORDED',
    SUPPLIER_RFQ_RESPONSE_APPROVED: 'SUPPLIER_RFQ_RESPONSE_APPROVED',
    SUPPLIER_RFQ_RESPONSE_REJECTED: 'SUPPLIER_RFQ_RESPONSE_REJECTED',
    SUPPLIER_RFQ_CLOSED: 'SUPPLIER_RFQ_CLOSED',
  },
  PrismaClient: class {},
  Prisma: { Decimal: MockDecimal },
}));

const db = vi.hoisted(() => ({
  vendors: new Map<string, any>(),
  tiers: new Map<string, any>(),
  capabilities: new Map<string, any>(),
  products: new Map<string, any>(),
  materials: new Map<string, any>(),
  rfqs: new Map<string, any>(),
  invitations: new Map<string, any>(),
  responses: new Map<string, any>(),
  requests: new Map<string, any>(),
  quotes: new Map<string, any>(),
  orders: new Map<string, any>(),
  customers: new Map<string, any>(),
  users: new Map<string, any>(),
  designs: new Map<string, any>(),
  audits: [] as any[],
  seq: 0,
}));

vi.mock('../../lib/prisma', () => {
  const nextId = (prefix: string) => `${prefix}-${++db.seq}`;
  const stamp = () => new Date(Date.UTC(2026, 0, 1) + db.seq * 1000);
  const matches = (row: any, where: any = {}): boolean => {
    for (const [key, value] of Object.entries(where)) {
      if (value === undefined) continue;
      if (key === 'rfqId_vendorId') {
        const compound = value as any;
        if (row.rfqId !== compound.rfqId || row.vendorId !== compound.vendorId) return false;
        continue;
      }
      if (value !== null && typeof value === 'object' && !(value instanceof Date)) return false;
      if (row[key] !== value) return false;
    }
    return true;
  };
  const applyFindMany = (rows: any[], args: any = {}) => {
    let out = rows.filter((row) => matches(row, args.where));
    const orderBy = args.orderBy ? (Array.isArray(args.orderBy) ? args.orderBy : [args.orderBy]) : [];
    for (const spec of orderBy.slice().reverse()) {
      const [field, dir] = Object.entries(spec)[0] as [string, string];
      out.sort((a, b) => {
        const av = a[field] instanceof Date ? a[field].getTime() : a[field];
        const bv = b[field] instanceof Date ? b[field].getTime() : b[field];
        const cmp = av < bv ? -1 : av > bv ? 1 : 0;
        return dir === 'desc' ? -cmp : cmp;
      });
    }
    if (typeof args.skip === 'number') out = out.slice(args.skip);
    if (typeof args.take === 'number') out = out.slice(0, args.take);
    return out;
  };
  const delegate = (store: Map<string, any>, prefix: string, defaults: Record<string, unknown> = {}) => ({
    create: vi.fn(async ({ data }: any) => {
      const now = stamp();
      const row = { id: nextId(prefix), createdAt: now, updatedAt: now, ...defaults, ...data };
      store.set(row.id, row);
      return row;
    }),
    findUnique: vi.fn(async ({ where }: any) => {
      for (const row of store.values()) if (matches(row, where)) return row;
      return null;
    }),
    findMany: vi.fn(async (args: any = {}) => applyFindMany([...store.values()], args)),
    count: vi.fn(async (args: any = {}) => applyFindMany([...store.values()], { where: args?.where }).length),
    update: vi.fn(async ({ where, data }: any) => {
      for (const row of store.values()) {
        if (matches(row, where)) {
          Object.assign(row, data, { updatedAt: stamp() });
          return row;
        }
      }
      throw new Error('record missing');
    }),
    updateMany: vi.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const row of store.values()) {
        if (matches(row, where)) {
          Object.assign(row, data, { updatedAt: stamp() });
          count++;
        }
      }
      return { count };
    }),
    upsert: vi.fn(async ({ where, create, update }: any) => {
      for (const row of store.values()) {
        if (matches(row, where)) {
          Object.assign(row, update, { updatedAt: stamp() });
          return row;
        }
      }
      const now = stamp();
      const row = { id: nextId(prefix), createdAt: now, updatedAt: now, ...create };
      store.set(row.id, row);
      return row;
    }),
    delete: vi.fn(async ({ where }: any) => {
      for (const row of store.values()) {
        if (matches(row, where)) {
          store.delete(row.id);
          return row;
        }
      }
      throw new Error('record missing');
    }),
    deleteMany: vi.fn(async () => ({ count: 0 })),
  });
  const prisma: any = {
    vendor: delegate(db.vendors, 'vendor'),
    vendorPriceTier: delegate(db.tiers, 'tier', { approvalStatus: 'approved', currency: 'EGP', isActive: true }),
    vendorCapability: delegate(db.capabilities, 'cap', { isActive: true }),
    product: delegate(db.products, 'prod'),
    material: delegate(db.materials, 'mat'),
    supplierRfq: delegate(db.rfqs, 'rfq', { status: 'OPEN', currency: 'EGP' }),
    supplierRfqInvitation: delegate(db.invitations, 'inv', { status: 'INVITED' }),
    supplierRfqResponse: delegate(db.responses, 'resp', { status: 'PENDING', currency: 'EGP' }),
    quoteRequest: delegate(db.requests, 'qr', { status: 'REQUESTED' }),
    quote: delegate(db.quotes, 'quote', { status: 'DRAFT', currency: 'EGP' }),
    order: delegate(db.orders, 'order'),
    customer: delegate(db.customers, 'cust'),
    user: delegate(db.users, 'user'),
    design: delegate(db.designs, 'design'),
    auditLog: {
      create: vi.fn(async ({ data }: any) => {
        db.audits.push(data);
        return data;
      }),
    },
    $transaction: vi.fn(async (cb: (tx: any) => unknown) => cb(prisma)),
  };
  return { prisma, default: prisma };
});

import { evaluateSupplierCosts } from '../supplier-cost/supplier-cost.service';
import {
  closeSupplierRfq,
  createSupplierRfq,
  decideSupplierRfqResponse,
  getMySupplierRfq,
  getSupplierRfqAdmin,
  listMySupplierRfqs,
  respondToSupplierRfq,
} from './supplier-rfq.service';
import { composeQuote, getMyQuoteRequest, issueQuote } from '../quotes/quote.service';

const NOW = new Date('2026-06-01T00:00:00Z');
const PAST = new Date('2026-01-01T00:00:00Z');
const FUTURE = new Date('2027-01-01T00:00:00Z');
const ADMIN = { userId: 'admin-1', role: 'ADMIN' as any };

function seedVendor(id: string, overrides: Record<string, unknown> = {}) {
  db.vendors.set(id, {
    id,
    userId: `user-${id}`,
    companyName: `Company ${id}`,
    isActive: true,
    status: 'verified',
    minOrderQuantity: null,
    monthlyCapacity: null,
    ...overrides,
  });
}

function seedTier(id: string, overrides: Record<string, unknown> = {}) {
  db.tiers.set(id, {
    id,
    vendorId: 'vA',
    productId: 'prod-1',
    materialCode: 'kraft',
    minQuantity: 1,
    maxQuantity: null,
    unitCost: new MockDecimal('5.00'),
    approvalStatus: 'approved',
    currency: 'EGP',
    leadTimeDays: 7,
    validFrom: PAST,
    validUntil: FUTURE,
    isActive: true,
    ...overrides,
  });
}

beforeEach(() => {
  for (const map of [
    db.vendors, db.tiers, db.capabilities, db.products, db.materials,
    db.rfqs, db.invitations, db.responses, db.requests, db.quotes,
    db.orders, db.customers, db.users, db.designs,
  ]) map.clear();
  db.audits.length = 0;
  db.products.set('prod-1', { id: 'prod-1', productType: 'box', boxType: 'mailer-box', isActive: true });
  db.materials.set('mat-1', { id: 'mat-1', code: 'kraft', name: 'Kraft' });
  seedVendor('vA');
  seedVendor('vB');
  // Phase B fixture repair (B2): the Stage-3 capability-gate
  // skip is abolished — a vendor with no capability rows is now
  // refused, so the two baseline vendors declare the fixture
  // spec (prod-1 + kraft) explicitly. Vendors seeded inside
  // individual legs (vP / vS / vI / vC / vOut) deliberately keep
  // no rows: their legs pin the status gates and the mismatch.
  db.capabilities.set('cap-vA', { id: 'cap-vA', vendorId: 'vA', productId: 'prod-1', boxType: null, pricingFamily: null, materialCode: 'kraft', isActive: true });
  db.capabilities.set('cap-vB', { id: 'cap-vB', vendorId: 'vB', productId: 'prod-1', boxType: null, pricingFamily: null, materialCode: 'kraft', isActive: true });
});

describe('supplier cost engine', () => {
  it('exact tier match: Decimal cost, tier id, validity, per-vendor independence', async () => {
    seedTier('tA');
    seedTier('tB', { vendorId: 'vB', unitCost: new MockDecimal('4.50') });
    const result = await evaluateSupplierCosts({
      productId: 'prod-1', materialCode: 'kraft', quantity: 100, now: NOW,
    });
    expect(result.status).toBe('COST_FOUND');
    const a = result.evaluations.find((e) => e.vendorId === 'vA')!;
    const b = result.evaluations.find((e) => e.vendorId === 'vB')!;
    expect(a).toMatchObject({ status: 'COST_FOUND', priceTierId: 'tA', unitCost: '5.00', totalCost: '500.00' });
    expect(b).toMatchObject({ status: 'COST_FOUND', priceTierId: 'tB', totalCost: '450.00' });
    // Selection ranks eligible vendors by comparable cost.
    expect(result.best?.vendorId).toBe('vB');
  });

  it('Decimal exactness: 0.10 x 3 is 0.30, never a float artefact', async () => {
    seedTier('tA', { unitCost: new MockDecimal('0.10') });
    const result = await evaluateSupplierCosts({
      productId: 'prod-1', materialCode: 'kraft', quantity: 3, vendorId: 'vA', now: NOW,
    });
    expect(result.best?.totalCost).toBe('0.30');
  });

  it('below the vendor MOQ: refused by name, no clamp', async () => {
    seedVendor('vA', { minOrderQuantity: 500 });
    seedTier('tA');
    const result = await evaluateSupplierCosts({
      productId: 'prod-1', materialCode: 'kraft', quantity: 100, vendorId: 'vA', now: NOW,
    });
    expect(result.status).toBe('RFQ_REQUIRED');
    expect(result.evaluations[0].reason).toBe('BELOW_VENDOR_MOQ');
  });

  it('below the tier minimum / above the top band / inside a later band / in a band gap', async () => {
    seedTier('t1', { minQuantity: 200, maxQuantity: 500, unitCost: new MockDecimal('4.00') });
    seedTier('t2', { minQuantity: 1000, maxQuantity: null, unitCost: new MockDecimal('3.00') });
    const below = await evaluateSupplierCosts({ productId: 'prod-1', materialCode: 'kraft', quantity: 100, vendorId: 'vA', now: NOW });
    expect(below.evaluations[0].reason).toBe('BELOW_TIER_MINIMUM');
    const inBand = await evaluateSupplierCosts({ productId: 'prod-1', materialCode: 'kraft', quantity: 250, vendorId: 'vA', now: NOW });
    expect(inBand.evaluations[0]).toMatchObject({ status: 'COST_FOUND', priceTierId: 't1', totalCost: '1000.00' });
    const gap = await evaluateSupplierCosts({ productId: 'prod-1', materialCode: 'kraft', quantity: 750, vendorId: 'vA', now: NOW });
    expect(gap.evaluations[0].reason).toBe('QUANTITY_BAND_GAP');
    const above = await evaluateSupplierCosts({ productId: 'prod-1', materialCode: 'kraft', quantity: 750, vendorId: 'vA', now: NOW });
    expect(above.status).toBe('RFQ_REQUIRED');
  });

  it('above the top band when every tier is capped', async () => {
    seedTier('t1', { minQuantity: 1, maxQuantity: 500 });
    const result = await evaluateSupplierCosts({ productId: 'prod-1', materialCode: 'kraft', quantity: 900, vendorId: 'vA', now: NOW });
    expect(result.evaluations[0].reason).toBe('ABOVE_QUANTITY_BAND');
  });

  it('expired and not-yet-valid tiers are refused by name', async () => {
    seedTier('tOld', { validUntil: new Date('2026-05-01T00:00:00Z') });
    const expired = await evaluateSupplierCosts({ productId: 'prod-1', materialCode: 'kraft', quantity: 10, vendorId: 'vA', now: NOW });
    expect(expired.evaluations[0].reason).toBe('PRICE_EXPIRED');
    db.tiers.clear();
    seedTier('tNew', { validFrom: new Date('2026-07-01T00:00:00Z'), validUntil: FUTURE });
    const early = await evaluateSupplierCosts({ productId: 'prod-1', materialCode: 'kraft', quantity: 10, vendorId: 'vA', now: NOW });
    expect(early.evaluations[0].reason).toBe('PRICE_NOT_YET_VALID');
  });

  it('unapproved and inactive tiers are refused by name', async () => {
    seedTier('tP', { approvalStatus: 'pending' });
    const pending = await evaluateSupplierCosts({ productId: 'prod-1', materialCode: 'kraft', quantity: 10, vendorId: 'vA', now: NOW });
    expect(pending.evaluations[0].reason).toBe('PRICE_NOT_APPROVED');
    db.tiers.clear();
    seedTier('tI', { isActive: false });
    const inactive = await evaluateSupplierCosts({ productId: 'prod-1', materialCode: 'kraft', quantity: 10, vendorId: 'vA', now: NOW });
    expect(inactive.evaluations[0].reason).toBe('PRICE_INACTIVE');
  });

  it('ineligible vendors: pending, suspended, inactive, capability mismatch', async () => {
    seedVendor('vP', { status: 'pending' });
    seedVendor('vS', { status: 'suspended' });
    seedVendor('vI', { isActive: false });
    seedVendor('vC');
    db.capabilities.set('cap-1', { id: 'cap-1', vendorId: 'vC', productId: 'prod-other', boxType: null, pricingFamily: null, isActive: true });
    seedTier('tP', { vendorId: 'vP' });
    seedTier('tS', { vendorId: 'vS' });
    seedTier('tI', { vendorId: 'vI' });
    seedTier('tC', { vendorId: 'vC' });
    const result = await evaluateSupplierCosts({ productId: 'prod-1', materialCode: 'kraft', quantity: 10, now: NOW });
    const byVendor = Object.fromEntries(result.evaluations.map((e) => [e.vendorId, e.reason]));
    expect(byVendor.vP).toBe('VENDOR_NOT_VERIFIED');
    expect(byVendor.vS).toBe('VENDOR_SUSPENDED');
    expect(byVendor.vI).toBe('VENDOR_INACTIVE');
    expect(byVendor.vC).toBe('CAPABILITY_MISMATCH');
  });

  it('no matching tier anywhere: RFQ_REQUIRED, never a derived percentage', async () => {
    const result = await evaluateSupplierCosts({ productId: 'prod-1', materialCode: 'kraft', quantity: 10, now: NOW });
    expect(result.status).toBe('RFQ_REQUIRED');
    expect(result.best).toBeNull();
    expect(result.evaluations.every((e) => e.totalCost === null)).toBe(true);
  });

  it('currency mismatch: no silent conversion; the matching currency prices', async () => {
    seedTier('tUSD', { currency: 'USD' });
    const egp = await evaluateSupplierCosts({ productId: 'prod-1', materialCode: 'kraft', quantity: 10, vendorId: 'vA', currency: 'EGP', now: NOW });
    expect(egp.evaluations[0].reason).toBe('CURRENCY_MISMATCH');
    const usd = await evaluateSupplierCosts({ productId: 'prod-1', materialCode: 'kraft', quantity: 10, vendorId: 'vA', currency: 'USD', now: NOW });
    expect(usd.evaluations[0].status).toBe('COST_FOUND');
  });

  it('incomplete spec: the defined INSUFFICIENT_SPEC result', async () => {
    const result = await evaluateSupplierCosts({ quantity: 10, now: NOW });
    expect(result).toMatchObject({ status: 'INSUFFICIENT_SPEC', reason: 'INSUFFICIENT_SPEC', best: null });
  });

  it('an unscoped (vendor-wide) tier prices any product; a specific tier wins over it', async () => {
    seedTier('tWide', { productId: null, materialCode: null, unitCost: new MockDecimal('9.00') });
    seedTier('tSpec', { unitCost: new MockDecimal('5.00') });
    const result = await evaluateSupplierCosts({ productId: 'prod-1', materialCode: 'kraft', quantity: 10, vendorId: 'vA', now: NOW });
    expect(result.evaluations[0]).toMatchObject({ status: 'COST_FOUND', priceTierId: 'tSpec' });
    db.tiers.delete('tSpec');
    const wide = await evaluateSupplierCosts({ productId: 'prod-1', materialCode: 'kraft', quantity: 10, vendorId: 'vA', now: NOW });
    expect(wide.evaluations[0]).toMatchObject({ status: 'COST_FOUND', priceTierId: 'tWide', totalCost: '90.00' });
  });
});

describe('supplier RFQ cycle', () => {
  const RFQ_BODY = {
    productId: 'prod-1',
    materialCode: 'kraft',
    quantity: 100,
    configuration: { dimensions: { length: 40, width: 30, height: 20, unit: 'cm' } },
    currency: 'EGP',
  };

  function seedRequest(id = 'qr-1', status = 'REQUESTED') {
    db.requests.set(id, {
      id, userId: 'user-cust', customerId: null, productId: 'prod-1', productSlug: 'mailer',
      designId: null, sessionId: null, quantity: 100, configuration: RFQ_BODY.configuration,
      note: null, status, internalNotes: null,
      createdAt: PAST, updatedAt: PAST,
    });
  }

  it('create: complete spec, named eligible vendors, linked request enters SOURCING', async () => {
    seedRequest();
    const view = await createSupplierRfq(ADMIN, { ...RFQ_BODY, quoteRequestId: 'qr-1', vendorIds: ['vA', 'vB'] }, NOW);
    expect(view.status).toBe('OPEN');
    expect(view.invitations.map((i) => i.vendorId).sort()).toEqual(['vA', 'vB']);
    expect(db.requests.get('qr-1').status).toBe('SOURCING');
    expect(db.audits.some((a) => a.action === 'SUPPLIER_RFQ_CREATED')).toBe(true);
  });

  it('create: incomplete spec and price-shaped configuration keys are refused', async () => {
    await expect(createSupplierRfq(ADMIN, { quantity: 10, configuration: {} }, NOW)).rejects.toThrow(/INSUFFICIENT_SPEC/);
    await expect(
      createSupplierRfq(ADMIN, { ...RFQ_BODY, configuration: { unitCost: 5 } }, NOW),
    ).rejects.toThrow(/never a price/);
  });

  it('create: a named ineligible vendor refuses the whole creation by name', async () => {
    seedVendor('vP', { status: 'pending' });
    await expect(
      createSupplierRfq(ADMIN, { ...RFQ_BODY, vendorIds: ['vA', 'vP'] }, NOW),
    ).rejects.toThrow(/not eligible/);
    expect(db.rfqs.size).toBe(0);
  });

  it('create: unnamed recipients are exactly the gate-passing vendors', async () => {
    seedVendor('vP', { status: 'pending' });
    seedTier('tA'); // a priced vendor is still a valid RFQ recipient
    const view = await createSupplierRfq(ADMIN, { ...RFQ_BODY }, NOW);
    expect(view.invitations.map((i) => i.vendorId).sort()).toEqual(['vA', 'vB']);
  });

  it('respond: recorded as PENDING with an audit row; the invitation moves to RESPONDED', async () => {
    const view = await createSupplierRfq(ADMIN, { ...RFQ_BODY, vendorIds: ['vA', 'vB'] }, NOW);
    const mine = await respondToSupplierRfq('user-vA', view.id, {
      unitCost: 4.25, leadTimeDays: 5, terms: '50% upfront', validUntil: FUTURE,
    }, NOW);
    expect(mine.myResponse).toMatchObject({ unitCost: 4.25, status: 'PENDING' });
    expect(mine.invitation.status).toBe('RESPONDED');
    expect(db.audits.some((a) => a.action === 'SUPPLIER_RFQ_RESPONSE_RECORDED')).toBe(true);
  });

  it('respond: a response without its own future validity is refused', async () => {
    const view = await createSupplierRfq(ADMIN, { ...RFQ_BODY, vendorIds: ['vA'] }, NOW);
    await expect(
      respondToSupplierRfq('user-vA', view.id, { unitCost: 4.25, validUntil: PAST }, NOW),
    ).rejects.toThrow(/validUntil/);
  });

  it('isolation: a vendor sees only its own invitation/response; a non-invited vendor finds nothing', async () => {
    const view = await createSupplierRfq(ADMIN, { ...RFQ_BODY, vendorIds: ['vA', 'vB'] }, NOW);
    await respondToSupplierRfq('user-vA', view.id, { unitCost: 4.25, validUntil: FUTURE }, NOW);
    await respondToSupplierRfq('user-vB', view.id, { unitCost: 3.75, validUntil: FUTURE }, NOW);
    const bView = await getMySupplierRfq('user-vB', view.id, NOW);
    expect(bView.myResponse?.unitCost).toBe(3.75);
    expect(JSON.stringify(bView)).not.toContain('4.25');
    seedVendor('vOut');
    await expect(getMySupplierRfq('user-vOut', view.id, NOW)).rejects.toThrow(/not found/);
    await expect(
      respondToSupplierRfq('user-vOut', view.id, { unitCost: 1, validUntil: FUTURE }, NOW),
    ).rejects.toThrow(/not found/);
    const mine = await listMySupplierRfqs('user-vA', NOW);
    expect(mine).toHaveLength(1);
    expect(JSON.stringify(mine)).not.toContain('3.75');
  });

  it('decide: a vendor cannot approve; an admin rejection is recorded and the RFQ stays OPEN', async () => {
    const view = await createSupplierRfq(ADMIN, { ...RFQ_BODY, vendorIds: ['vA', 'vB'] }, NOW);
    await respondToSupplierRfq('user-vA', view.id, { unitCost: 4.25, validUntil: FUTURE }, NOW);
    const adminView = await getSupplierRfqAdmin(view.id, NOW);
    const responseId = adminView.invitations[0].response!.id;
    await expect(
      decideSupplierRfqResponse({ userId: 'user-vA', role: 'VENDOR' as any }, view.id, responseId, 'approve', NOW),
    ).rejects.toThrow(/Only admins/);
    const after = await decideSupplierRfqResponse(ADMIN, view.id, responseId, 'reject', NOW);
    expect(after.status).toBe('OPEN');
    expect(after.invitations[0].response?.status).toBe('REJECTED');
    expect(db.audits.some((a) => a.action === 'SUPPLIER_RFQ_RESPONSE_REJECTED')).toBe(true);
  });

  it('decide: approval creates the approved tier for exactly the quoted quantity, and the engine then prices it', async () => {
    const view = await createSupplierRfq(ADMIN, { ...RFQ_BODY, vendorIds: ['vA'] }, NOW);
    await respondToSupplierRfq('user-vA', view.id, {
      unitCost: 4.25, leadTimeDays: 5, validUntil: FUTURE,
    }, NOW);
    const adminView = await getSupplierRfqAdmin(view.id, NOW);
    const responseId = adminView.invitations[0].response!.id;
    const decided = await decideSupplierRfqResponse(ADMIN, view.id, responseId, 'approve', NOW);
    expect(decided.status).toBe('APPROVED');
    const response = decided.invitations[0].response!;
    expect(response.status).toBe('APPROVED');
    expect(response.approvedTierId).toBeTruthy();
    const tier = db.tiers.get(response.approvedTierId!);
    expect(tier).toMatchObject({
      vendorId: 'vA', productId: 'prod-1', materialCode: 'kraft',
      minQuantity: 100, maxQuantity: 100, approvalStatus: 'approved', currency: 'EGP',
    });
    expect(Number(tier.unitCost)).toBe(4.25);
    expect(db.audits.some((a) => a.action === 'SUPPLIER_RFQ_RESPONSE_APPROVED')).toBe(true);
    expect(db.audits.some((a) => a.action === 'VENDOR_PRICE_TIER_CHANGED')).toBe(true);
    // The loop closes: the engine now prices vA at the quoted quantity…
    const priced = await evaluateSupplierCosts({ productId: 'prod-1', materialCode: 'kraft', quantity: 100, vendorId: 'vA', now: NOW });
    expect(priced.evaluations[0]).toMatchObject({ status: 'COST_FOUND', totalCost: '425.00' });
    // …and ONLY at that quantity — no wider applicability is inferred.
    const otherQty = await evaluateSupplierCosts({ productId: 'prod-1', materialCode: 'kraft', quantity: 101, vendorId: 'vA', now: NOW });
    expect(otherQty.evaluations[0].status).toBe('RFQ_REQUIRED');
  });

  it('decide: approval over an overlapping active tier is refused (the tier store discipline)', async () => {
    seedTier('tExisting', { minQuantity: 1, maxQuantity: null });
    const view = await createSupplierRfq(ADMIN, { ...RFQ_BODY, vendorIds: ['vA'] }, NOW);
    await respondToSupplierRfq('user-vA', view.id, { unitCost: 4.25, validUntil: FUTURE }, NOW);
    const adminView = await getSupplierRfqAdmin(view.id, NOW);
    const responseId = adminView.invitations[0].response!.id;
    await expect(
      decideSupplierRfqResponse(ADMIN, view.id, responseId, 'approve', NOW),
    ).rejects.toThrow(/overlaps/);
  });

  it('expiry: a lapsed response is EXPIRED on read and can no longer be decided; a lapsed RFQ closes its invitations', async () => {
    const view = await createSupplierRfq(ADMIN, { ...RFQ_BODY, vendorIds: ['vA', 'vB'] }, NOW);
    await respondToSupplierRfq('user-vA', view.id, {
      unitCost: 4.25, validUntil: new Date('2026-06-02T00:00:00Z'),
    }, NOW);
    const later = new Date('2026-06-03T00:00:00Z');
    const adminView = await getSupplierRfqAdmin(view.id, later);
    const responseId = adminView.invitations.find((i) => i.vendorId === 'vA')!.response!.id;
    expect(adminView.invitations.find((i) => i.vendorId === 'vA')!.response?.status).toBe('EXPIRED');
    await expect(
      decideSupplierRfqResponse(ADMIN, view.id, responseId, 'approve', later),
    ).rejects.toThrow(/cannot be decided/);

    const view2 = await createSupplierRfq(ADMIN, {
      ...RFQ_BODY, vendorIds: ['vB'], responseDeadline: new Date('2026-06-02T00:00:00Z'),
    }, NOW);
    const lapsed = await getSupplierRfqAdmin(view2.id, later);
    expect(lapsed.status).toBe('EXPIRED');
    expect(lapsed.invitations[0].status).toBe('EXPIRED');
  });

  it('close: an admin closes an OPEN RFQ; a closed RFQ accepts no responses', async () => {
    const view = await createSupplierRfq(ADMIN, { ...RFQ_BODY, vendorIds: ['vA'] }, NOW);
    const closed = await closeSupplierRfq(ADMIN, view.id, NOW);
    expect(closed.status).toBe('CLOSED');
    await expect(
      respondToSupplierRfq('user-vA', view.id, { unitCost: 1, validUntil: FUTURE }, NOW),
    ).rejects.toThrow(/no longer accepts responses/);
  });

  it('customer isolation: the customer projection of the linked request carries no supplier cost or RFQ data', async () => {
    seedRequest();
    const view = await createSupplierRfq(ADMIN, { ...RFQ_BODY, quoteRequestId: 'qr-1', vendorIds: ['vA'] }, NOW);
    await respondToSupplierRfq('user-vA', view.id, { unitCost: 4.25, validUntil: FUTURE }, NOW);
    const customerView = await getMyQuoteRequest('user-cust', 'qr-1', NOW);
    expect(customerView.status).toBe('SOURCING');
    const serialized = JSON.stringify(customerView);
    expect(serialized).not.toContain('4.25');
    expect(serialized).not.toContain('unitCost');
    expect(serialized).not.toContain('supplierRfq');
  });
});

describe('regression: the quote lifecycle around sourcing', () => {
  it('a request in SOURCING still composes and issues with unchanged figures; later tier changes do not move an issued quote', async () => {
    db.requests.set('qr-9', {
      id: 'qr-9', userId: 'user-cust', customerId: null, productId: 'prod-1', productSlug: 'mailer',
      designId: null, sessionId: null, quantity: 100, configuration: { dimensions: { length: 1 } },
      note: null, status: 'SOURCING', internalNotes: null, createdAt: PAST, updatedAt: PAST,
    });
    const composed = await composeQuote('admin-1', 'qr-9', {
      lineItems: [{ label: 'Production', quantity: 100, unitCost: 4.25 }],
      marginRate: 0.2,
      validUntil: FUTURE,
      // Closure Round 2 fixture update (setup only, assertions
      // unchanged): since Stage 4.1 + the Verification Closure a
      // draft can only issue with valid stored payment terms, so
      // this pre-terms fixture now composes with terms — the
      // same adaptation the harness rig carries for this leg.
      paymentTerms: { basis: 'percent_of_total', percent: 50 },
    });
    expect(composed).toMatchObject({ subtotal: 425, totalPrice: 510 });
    const issued = await issueQuote('admin-1', 'qr-9', composed.id);
    expect(issued.status).toBe('QUOTED');
    // Tier churn after issue must not move the issued figures.
    seedTier('tChurn', { unitCost: new MockDecimal('99.00') });
    const reread = await getMyQuoteRequest('user-cust', 'qr-9', NOW);
    expect(reread.quote).toMatchObject({ totalPrice: 510, unitPrice: 5.1 });
  });
});
