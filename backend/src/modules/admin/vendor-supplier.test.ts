import { beforeEach, describe, expect, it, vi } from 'vitest';

// Batch T210m — roadmap step 1 (T205m §5.3.1): the supplier
// model extension. Mocked-prisma unit style, mirroring
// shipping-rate-settings.test.ts. The vendor/capability/tier
// values in this file are fixtures, not business data: no real
// supplier, price, or capacity is recorded anywhere in this
// batch — the step builds the store and its admin maintenance
// only. Nothing here is read by the pricing engine, the PO
// service, or the vendor router (consumption is roadmap steps
// 5–6), and no vendor- or customer-facing surface gains the new
// data (the vendor profile serializer is an allowlist that this
// batch does not widen).
const auditCalls = vi.hoisted(() => [] as any[]);
const db = vi.hoisted(() => ({
  vendor: null as any,
  capabilities: [] as any[],
  tiers: [] as any[],
  products: {} as Record<string, any>,
  materials: {} as Record<string, any>,
  seq: 0,
}));

vi.mock('../../lib/prisma', () => {
  const nextId = (prefix: string) => `${prefix}-${++db.seq}`;
  const tx = {
    vendor: {
      findUnique: vi.fn(async ({ where }: any) =>
        db.vendor && (where.id === db.vendor.id || where.userId === db.vendor.userId)
          ? db.vendor
          : null,
      ),
      update: vi.fn(async ({ where, data }: any) => {
        if (!db.vendor || where.id !== db.vendor.id) throw new Error('record missing');
        db.vendor = { ...db.vendor, ...data };
        return db.vendor;
      }),
    },
    vendorCapability: {
      findMany: vi.fn(async ({ where }: any) =>
        db.capabilities.filter((row) => row.vendorId === where.vendorId),
      ),
      deleteMany: vi.fn(async ({ where }: any) => {
        const before = db.capabilities.length;
        db.capabilities = db.capabilities.filter((row) => row.vendorId !== where.vendorId);
        return { count: before - db.capabilities.length };
      }),
      createMany: vi.fn(async ({ data }: any) => {
        for (const row of data) db.capabilities.push({ id: nextId('cap'), ...row });
        return { count: data.length };
      }),
    },
    vendorPriceTier: {
      findMany: vi.fn(async ({ where }: any) =>
        db.tiers.filter((row) => row.vendorId === where.vendorId),
      ),
      findUnique: vi.fn(async ({ where }: any) =>
        db.tiers.find((row) => row.id === where.id) ?? null,
      ),
      create: vi.fn(async ({ data }: any) => {
        // validFrom defaults in the database (@default(now()));
        // the fake mirrors the stored row the real client returns.
        const row = { validFrom: new Date(), ...data, id: nextId('tier') };
        db.tiers.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const index = db.tiers.findIndex((row) => row.id === where.id);
        if (index < 0) throw new Error('record missing');
        db.tiers[index] = { ...db.tiers[index], ...data };
        return db.tiers[index];
      }),
      delete: vi.fn(async ({ where }: any) => {
        const index = db.tiers.findIndex((row) => row.id === where.id);
        if (index < 0) throw new Error('record missing');
        const [row] = db.tiers.splice(index, 1);
        return row;
      }),
    },
    product: {
      findUnique: vi.fn(async ({ where }: any) => db.products[where.id] ?? null),
    },
    material: {
      findUnique: vi.fn(async ({ where }: any) => db.materials[where.code] ?? null),
    },
    auditLog: {
      create: vi.fn(async ({ data }: any) => {
        auditCalls.push([data.userId, data.action, data.resource, data.details]);
        return { id: 'audit-1' };
      }),
    },
  };
  return { prisma: { ...tx, $transaction: async (fn: any) => fn(tx) } };
});

import {
  createVendorPriceTier,
  deleteVendorPriceTier,
  getVendorSupplierProfile,
  replaceVendorCapabilities,
  updateVendorPriceTier,
  updateVendorSupplierProfile,
} from './vendor-supplier.service';

const ACTOR = 'admin-1';

function seedVendor() {
  db.vendor = {
    id: 'vendor-1',
    userId: 'user-vendor-1',
    companyName: 'Fixture Print Co',
    isActive: true,
    qualityRating: 4,
    classification: null,
    status: 'pending',
    monthlyCapacity: null,
  };
  db.capabilities = [];
  db.tiers = [];
  db.products = { 'prod-1': { id: 'prod-1' } };
  db.materials = { 'MAT-1': { code: 'MAT-1' } };
  db.seq = 0;
  auditCalls.length = 0;
}

beforeEach(seedVendor);

describe('supplier profile fields (classification / status / monthly capacity)', () => {
  it('stores the three fields and writes exactly one audit row with old and new values', async () => {
    const view = await updateVendorSupplierProfile(ACTOR, 'vendor-1', {
      classification: 'PRIMARY',
      status: 'verified',
      monthlyCapacity: 5000,
    });
    expect(view).toEqual({ classification: 'PRIMARY', status: 'verified', monthlyCapacity: 5000 });
    expect(db.vendor.classification).toBe('PRIMARY');
    expect(auditCalls).toHaveLength(1);
    expect(auditCalls[0][0]).toBe(ACTOR);
    expect(auditCalls[0][1]).toBe('VENDOR_SUPPLIER_PROFILE_CHANGED');
    expect(auditCalls[0][3].old).toEqual({ classification: null, status: 'pending', monthlyCapacity: null });
    expect(auditCalls[0][3].new).toEqual({ classification: 'PRIMARY', status: 'verified', monthlyCapacity: 5000 });
  });

  it('clears classification and capacity with explicit nulls', async () => {
    await updateVendorSupplierProfile(ACTOR, 'vendor-1', { classification: 'SECONDARY', monthlyCapacity: 10 });
    const view = await updateVendorSupplierProfile(ACTOR, 'vendor-1', { classification: null, monthlyCapacity: null });
    expect(view.classification).toBeNull();
    expect(view.monthlyCapacity).toBeNull();
  });

  it('refuses an unknown classification, an unknown status, and a negative or fractional capacity — writing and auditing nothing', async () => {
    await expect(updateVendorSupplierProfile(ACTOR, 'vendor-1', { classification: 'GOLD' })).rejects.toThrow(/classification/);
    await expect(updateVendorSupplierProfile(ACTOR, 'vendor-1', { status: 'banned' })).rejects.toThrow(/status/);
    await expect(updateVendorSupplierProfile(ACTOR, 'vendor-1', { monthlyCapacity: -1 })).rejects.toThrow(/monthlyCapacity/);
    await expect(updateVendorSupplierProfile(ACTOR, 'vendor-1', { monthlyCapacity: 2.5 })).rejects.toThrow(/monthlyCapacity/);
    await expect(updateVendorSupplierProfile(ACTOR, 'vendor-1', {})).rejects.toThrow(/No supplier profile fields/);
    expect(db.vendor.classification).toBeNull();
    expect(auditCalls).toHaveLength(0);
  });

  it('refuses an unknown vendor with a not-found error', async () => {
    await expect(updateVendorSupplierProfile(ACTOR, 'vendor-404', { status: 'verified' })).rejects.toThrow(/Vendor not found/);
  });
});

describe('capabilities (the specialization mapping)', () => {
  it('replaces the set, stores product / boxType / family rows, and audits old and new', async () => {
    const rows = await replaceVendorCapabilities(ACTOR, 'vendor-1', [
      { productId: 'prod-1' },
      { boxType: 'mailer-box', pricingFamily: 'box' },
      { pricingFamily: 'bag', isActive: false },
    ]);
    expect(rows).toHaveLength(3);
    expect(db.capabilities).toHaveLength(3);
    expect(auditCalls).toHaveLength(1);
    expect(auditCalls[0][1]).toBe('VENDOR_CAPABILITY_CHANGED');

    const cleared = await replaceVendorCapabilities(ACTOR, 'vendor-1', []);
    expect(cleared).toEqual([]);
    expect(db.capabilities).toHaveLength(0);
  });

  it('refuses a row with no product, box type or family; a bad family; an unknown product; and a duplicate row', async () => {
    await expect(replaceVendorCapabilities(ACTOR, 'vendor-1', [{}])).rejects.toThrow(/at least one of/);
    await expect(replaceVendorCapabilities(ACTOR, 'vendor-1', [{ pricingFamily: 'crate' }])).rejects.toThrow(/pricingFamily/);
    await expect(replaceVendorCapabilities(ACTOR, 'vendor-1', [{ productId: 'prod-404' }])).rejects.toThrow(/productId/);
    await expect(
      replaceVendorCapabilities(ACTOR, 'vendor-1', [{ boxType: 'mailer-box' }, { boxType: 'mailer-box' }]),
    ).rejects.toThrow(/duplicate/);
    expect(db.capabilities).toHaveLength(0);
    expect(auditCalls).toHaveLength(0);
  });
});

describe('capabilities — the material dimension (Phase B, DEC-1)', () => {
  it('stores materialCode on product-scoped and material-only rows; the audit records it before/after', async () => {
    const rows = await replaceVendorCapabilities(ACTOR, 'vendor-1', [
      { productId: 'prod-1', materialCode: 'MAT-1' },
      { materialCode: 'MAT-1' },
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0].materialCode).toBe('MAT-1');
    expect(rows[1]).toMatchObject({ productId: null, materialCode: 'MAT-1' });
    expect(auditCalls).toHaveLength(1);
    expect(auditCalls[0][3].new[0].materialCode).toBe('MAT-1');
    expect(auditCalls[0][3].old).toEqual([]);
  });

  it('refuses an unknown materialCode — including the frontend-only egyptian-white — writing and auditing nothing', async () => {
    await replaceVendorCapabilities(ACTOR, 'vendor-1', [{ boxType: 'mailer-box' }]);
    auditCalls.length = 0;
    await expect(
      replaceVendorCapabilities(ACTOR, 'vendor-1', [{ materialCode: 'MAT-404' }]),
    ).rejects.toThrow(/unknown materialCode/);
    await expect(
      replaceVendorCapabilities(ACTOR, 'vendor-1', [{ materialCode: 'egyptian-white' }]),
    ).rejects.toThrow(/unknown materialCode/);
    // The previous set is untouched: no partial replacement.
    expect(db.capabilities).toHaveLength(1);
    expect(db.capabilities[0].boxType).toBe('mailer-box');
    expect(auditCalls).toHaveLength(0);
  });

  it('the duplicate rule covers the four-field tuple: same product, two materials is fine; the same tuple twice is not', async () => {
    db.materials['MAT-2'] = { code: 'MAT-2' };
    const rows = await replaceVendorCapabilities(ACTOR, 'vendor-1', [
      { productId: 'prod-1', materialCode: 'MAT-1' },
      { productId: 'prod-1', materialCode: 'MAT-2' },
    ]);
    expect(rows).toHaveLength(2);
    await expect(
      replaceVendorCapabilities(ACTOR, 'vendor-1', [
        { productId: 'prod-1', materialCode: 'MAT-1' },
        { productId: 'prod-1', materialCode: 'MAT-1' },
      ]),
    ).rejects.toThrow(/duplicate/);
  });
});

describe('price tiers (the per-supplier price list)', () => {
  const tierInput = {
    productId: 'prod-1',
    materialCode: 'MAT-1',
    minQuantity: 100,
    maxQuantity: 499,
    unitCost: 12.5,
    leadTimeDays: 5,
  };

  it('creates a tier, returns the cost as a number, and audits the write', async () => {
    const tier = await createVendorPriceTier(ACTOR, 'vendor-1', tierInput);
    expect(tier.unitCost).toBe(12.5);
    expect(tier.minQuantity).toBe(100);
    expect(tier.maxQuantity).toBe(499);
    expect(db.tiers).toHaveLength(1);
    expect(auditCalls).toHaveLength(1);
    expect(auditCalls[0][1]).toBe('VENDOR_PRICE_TIER_CHANGED');
  });

  it('refuses an overlapping active tier for the same vendor + product + material scope, but allows a disjoint range and a different scope', async () => {
    await createVendorPriceTier(ACTOR, 'vendor-1', tierInput);
    await expect(
      createVendorPriceTier(ACTOR, 'vendor-1', { ...tierInput, minQuantity: 400, maxQuantity: 900 }),
    ).rejects.toThrow(/overlap/);
    const disjoint = await createVendorPriceTier(ACTOR, 'vendor-1', { ...tierInput, minQuantity: 500, maxQuantity: null });
    expect(disjoint.maxQuantity).toBeNull();
    const otherScope = await createVendorPriceTier(ACTOR, 'vendor-1', { ...tierInput, materialCode: null });
    expect(otherScope.materialCode).toBeNull();
    expect(db.tiers).toHaveLength(3);
  });

  it('refuses a max below the min, a cost with more than 2 decimals, a negative cost, an unknown material, and an unknown product', async () => {
    await expect(createVendorPriceTier(ACTOR, 'vendor-1', { ...tierInput, maxQuantity: 50 })).rejects.toThrow(/maxQuantity/);
    await expect(createVendorPriceTier(ACTOR, 'vendor-1', { ...tierInput, unitCost: 1.234 })).rejects.toThrow(/unitCost/);
    await expect(createVendorPriceTier(ACTOR, 'vendor-1', { ...tierInput, unitCost: -1 })).rejects.toThrow(/unitCost/);
    await expect(createVendorPriceTier(ACTOR, 'vendor-1', { ...tierInput, materialCode: 'MAT-404' })).rejects.toThrow(/materialCode/);
    await expect(createVendorPriceTier(ACTOR, 'vendor-1', { ...tierInput, productId: 'prod-404' })).rejects.toThrow(/productId/);
    expect(db.tiers).toHaveLength(0);
    expect(auditCalls).toHaveLength(0);
  });

  it('updates and deletes a tier of the same vendor; a tier of another vendor is not found', async () => {
    const tier = await createVendorPriceTier(ACTOR, 'vendor-1', tierInput);
    const updated = await updateVendorPriceTier(ACTOR, 'vendor-1', tier.id, { unitCost: 11 });
    expect(updated.unitCost).toBe(11);
    await expect(updateVendorPriceTier(ACTOR, 'vendor-2', tier.id, { unitCost: 1 })).rejects.toThrow(/Price tier not found/);
    await expect(deleteVendorPriceTier(ACTOR, 'vendor-2', tier.id)).rejects.toThrow(/Price tier not found/);
    await deleteVendorPriceTier(ACTOR, 'vendor-1', tier.id);
    expect(db.tiers).toHaveLength(0);
  });

  it('an update may keep its own quantity range (the overlap check excludes the tier itself)', async () => {
    const tier = await createVendorPriceTier(ACTOR, 'vendor-1', tierInput);
    const updated = await updateVendorPriceTier(ACTOR, 'vendor-1', tier.id, { leadTimeDays: 7 });
    expect(updated.leadTimeDays).toBe(7);
    expect(updated.minQuantity).toBe(100);
  });
});

describe('the aggregate admin read', () => {
  it('returns profile fields, capabilities and tiers for the vendor', async () => {
    await updateVendorSupplierProfile(ACTOR, 'vendor-1', { classification: 'SPECIALIZED', monthlyCapacity: 250 });
    await replaceVendorCapabilities(ACTOR, 'vendor-1', [{ boxType: 'rigid-box' }]);
    await createVendorPriceTier(ACTOR, 'vendor-1', { minQuantity: 1, maxQuantity: null, unitCost: 3 });
    const view = await getVendorSupplierProfile('vendor-1');
    expect(view.classification).toBe('SPECIALIZED');
    expect(view.monthlyCapacity).toBe(250);
    expect(view.capabilities).toHaveLength(1);
    expect(view.priceTiers).toHaveLength(1);
    expect(view.priceTiers[0].unitCost).toBe(3);
  });

  it('refuses an unknown vendor', async () => {
    await expect(getVendorSupplierProfile('vendor-404')).rejects.toThrow(/Vendor not found/);
  });
});
