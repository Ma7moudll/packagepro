import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  productFindUnique: vi.fn(),
  productFindMany: vi.fn(),
  productCount: vi.fn(),
  productCreate: vi.fn(),
  productUpdate: vi.fn(),
  subcategoryFindUnique: vi.fn(),
  materialFindUnique: vi.fn(),
  auditCreate: vi.fn(),
  transaction: vi.fn(),
}));
vi.mock('../../lib/prisma', () => ({
  prisma: {
    product: {
      findUnique: mocks.productFindUnique,
      findMany: mocks.productFindMany,
      count: mocks.productCount,
      create: mocks.productCreate,
      update: mocks.productUpdate,
    },
    productSubcategory: { findUnique: mocks.subcategoryFindUnique },
    material: { findUnique: mocks.materialFindUnique },
    auditLog: { create: mocks.auditCreate },
    $transaction: mocks.transaction,
  },
}));

import {
  createAdminProduct,
  getAdminProduct,
  listAdminProducts,
  publishAdminProduct,
  unpublishAdminProduct,
  updateAdminProduct,
} from './admin-product.service';

const subcategory = {
  id: 'sub1',
  slug: 'boxes',
  name: 'Boxes',
  categoryId: 'cat1',
  category: { id: 'cat1', slug: 'packaging', name: 'Packaging' },
};

function productRow(over: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    slug: 'mailer-box',
    name: 'Mailer Box',
    shortDescription: null,
    description: null,
    subcategoryId: 'sub1',
    subcategory,
    customisation: 'custom',
    productType: 'box',
    boxType: 'mailer-box',
    moq: 30,
    sizeUnit: 'cm',
    baseSizes: null,
    minDimensions: { length: 5, width: 5, height: 2 },
    maxDimensions: { length: 60, width: 60, height: 40 },
    priceFrom: null,
    thumbnail: null,
    gallery: [],
    ecoFlags: null,
    filters: null,
    editorDefaults: null,
    isBestseller: false,
    isNew: false,
    status: 'draft',
    catalogPreview: false,
    isActive: true, // stale legacy mirror on purpose
    createdAt: new Date('2026-12-18T00:00:00Z'),
    updatedAt: new Date('2026-12-18T00:00:00Z'),
    ...over,
  };
}

const validCreate = {
  slug: 'mailer-box',
  name: 'Mailer Box',
  subcategoryId: 'sub1',
  customisation: 'custom',
  productType: 'box',
  boxType: 'mailer-box',
  moq: 30,
  sizeUnit: 'cm',
  minDimensions: { length: 5, width: 5, height: 2 },
  maxDimensions: { length: 60, width: 60, height: 40 },
  gallery: ['https://example.test/a.png'],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.transaction.mockImplementation(async (cb: any) =>
    cb({
      product: { create: mocks.productCreate, update: mocks.productUpdate },
      auditLog: { create: mocks.auditCreate },
    }),
  );
  mocks.subcategoryFindUnique.mockResolvedValue(subcategory);
  mocks.productFindUnique.mockResolvedValue(null); // slug free by default
  mocks.auditCreate.mockResolvedValue({ id: 'audit1' });
});

describe('admin product create', () => {
  it('creates a draft with derived isActive=false and an audit row in the transaction', async () => {
    mocks.productCreate.mockImplementation(async ({ data }: any) => productRow({ ...data }));
    const view = await createAdminProduct('admin1', validCreate);
    expect(view.status).toBe('draft');
    expect(view.catalogPreview).toBe(false);
    expect(view.isActive).toBe(false);
    expect(view.category).toEqual({ id: 'cat1', slug: 'packaging', name: 'Packaging' });
    const data = mocks.productCreate.mock.calls[0][0].data;
    expect(data.isActive).toBe(false);
    expect(data).not.toHaveProperty('categoryId');
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'admin1',
        action: 'PRODUCT_CHANGED',
        resource: 'product:p1',
        details: expect.objectContaining({ operation: 'create' }),
      }),
    });
  });

  it('draft + catalogPreview derives isActive=true but stays preview-only', async () => {
    mocks.productCreate.mockImplementation(async ({ data }: any) => productRow({ ...data }));
    const view = await createAdminProduct('admin1', { ...validCreate, catalogPreview: true });
    expect(view.isActive).toBe(true);
    expect(view.previewOnly).toBe(true);
    expect(mocks.productCreate.mock.calls[0][0].data.isActive).toBe(true);
  });

  it('rejects unknown and sensitive fields instead of ignoring them', async () => {
    for (const bad of [
      { isActive: true },
      { id: 'spoofed' },
      { priceFrom: 10 },
      { createdAt: '2026-01-01' },
      { updatedAt: '2026-01-01' },
      { supplierCost: 5 },
      { margin: 0.3 },
      { rateCards: [] },
      { whatever: 1 },
    ]) {
      await expect(createAdminProduct('admin1', { ...validCreate, ...bad })).rejects.toThrow(
        /Invalid product/,
      );
    }
    expect(mocks.productCreate).not.toHaveBeenCalled();
  });

  it('rejects invalid slug, enums, MOQ, sizeUnit, dimensions, gallery and preview type', async () => {
    const cases: Array<Record<string, unknown>> = [
      { slug: 'Mailer Box!' },
      { slug: '-leading' },
      { name: '   ' },
      { customisation: 'fancy' },
      { productType: 'crate' },
      { boxType: 'Mailer Box' },
      { moq: 0 },
      { moq: 2.5 },
      { moq: '30' },
      { sizeUnit: 'yard' },
      { minDimensions: { length: 0, width: 5, height: 2 } },
      { minDimensions: { length: 5, width: 5 } },
      { minDimensions: { length: 5, width: 5, height: 2, depth: 1 } },
      { maxDimensions: { length: 1, width: 60, height: 40 } }, // min > max on length
      { baseSizes: [{ code: 'S', name: 'Small', length: -1, width: 5, height: 2 }] },
      { baseSizes: [{ code: 'S', name: 'Small', length: 5, width: 5, height: 2, price: 3 }] },
      { gallery: ['ok.png', 42] },
      { gallery: 'a.png' },
      { thumbnail: 42 },
      { catalogPreview: 'yes' },
      { status: 'live' },
    ];
    for (const bad of cases) {
      await expect(createAdminProduct('admin1', { ...validCreate, ...bad })).rejects.toThrow();
    }
    expect(mocks.productCreate).not.toHaveBeenCalled();
  });

  it('rejects a nonexistent subcategory and a mismatched categoryId', async () => {
    mocks.subcategoryFindUnique.mockResolvedValue(null);
    await expect(createAdminProduct('admin1', validCreate)).rejects.toThrow(/subcategoryId does not exist/);

    mocks.subcategoryFindUnique.mockResolvedValue(subcategory);
    await expect(
      createAdminProduct('admin1', { ...validCreate, categoryId: 'cat-other' }),
    ).rejects.toThrow(/does not match the category/);
    expect(mocks.productCreate).not.toHaveBeenCalled();
  });

  it('rejects a duplicate slug with a conflict', async () => {
    mocks.productFindUnique.mockResolvedValue(productRow());
    await expect(createAdminProduct('admin1', validCreate)).rejects.toThrow(/slug already in use/);
    expect(mocks.productCreate).not.toHaveBeenCalled();
  });

  it('validates editorDefaults material codes against Material', async () => {
    mocks.materialFindUnique.mockResolvedValue(null);
    await expect(
      createAdminProduct('admin1', {
        ...validCreate,
        editorDefaults: { defaultMaterial: 'no-such-material' },
      }),
    ).rejects.toThrow(/not a known material code/);

    mocks.materialFindUnique.mockResolvedValue({ code: 'kraft', isActive: false });
    await expect(
      createAdminProduct('admin1', { ...validCreate, editorDefaults: { material: 'kraft' } }),
    ).rejects.toThrow(/material is inactive/);

    mocks.materialFindUnique.mockResolvedValue({ code: 'kraft', isActive: true });
    mocks.productCreate.mockImplementation(async ({ data }: any) => productRow({ ...data }));
    const view = await createAdminProduct('admin1', {
      ...validCreate,
      editorDefaults: { defaultMaterial: 'kraft' },
    });
    expect(view.slug).toBe('mailer-box');
  });

  it('creating directly as published requires publish validation to pass', async () => {
    await expect(
      createAdminProduct('admin1', {
        slug: 'incomplete',
        name: 'Incomplete',
        subcategoryId: 'sub1',
        status: 'published',
      }),
    ).rejects.toThrow(/not publishable/);
    expect(mocks.productCreate).not.toHaveBeenCalled();

    mocks.productCreate.mockImplementation(async ({ data }: any) => productRow({ ...data }));
    const view = await createAdminProduct('admin1', { ...validCreate, status: 'published' });
    expect(view.status).toBe('published');
    expect(view.isActive).toBe(true);
  });
});

describe('admin product update / transitions', () => {
  it('PATCH catalogPreview syncs derived isActive and audits', async () => {
    mocks.productFindUnique.mockResolvedValue(productRow());
    mocks.productUpdate.mockImplementation(async ({ data }: any) =>
      productRow({ ...data, isActive: true }),
    );
    const view = await updateAdminProduct('admin1', 'p1', { catalogPreview: true });
    expect(view.catalogPreview).toBe(true);
    expect(view.isActive).toBe(true);
    expect(mocks.productUpdate.mock.calls[0][0].data).toEqual(
      expect.objectContaining({ catalogPreview: true, status: 'draft', isActive: true }),
    );
    expect(mocks.auditCreate.mock.calls[0][0].data.details.operation).toBe('update');
  });

  it('PATCH status draft -> ready_for_review -> published, published syncs isActive', async () => {
    mocks.productFindUnique.mockResolvedValue(productRow());
    mocks.productUpdate.mockImplementation(async ({ data }: any) => productRow({ ...data }));
    const ready = await updateAdminProduct('admin1', 'p1', { status: 'ready_for_review' });
    expect(ready.status).toBe('ready_for_review');
    expect(ready.isActive).toBe(false);

    mocks.productFindUnique.mockResolvedValue(productRow({ status: 'ready_for_review' }));
    const published = await updateAdminProduct('admin1', 'p1', { status: 'published' });
    expect(published.status).toBe('published');
    expect(published.isActive).toBe(true);
  });

  it('PATCH to published is refused when publish validation fails', async () => {
    mocks.productFindUnique.mockResolvedValue(
      productRow({ minDimensions: null, maxDimensions: null }),
    );
    await expect(updateAdminProduct('admin1', 'p1', { status: 'published' })).rejects.toThrow(
      /not publishable: dimensions_required/,
    );
    expect(mocks.productUpdate).not.toHaveBeenCalled();
  });

  it('rejects invalid transitions: published -> ready_for_review, archived -> published', async () => {
    mocks.productFindUnique.mockResolvedValue(productRow({ status: 'published' }));
    await expect(
      updateAdminProduct('admin1', 'p1', { status: 'ready_for_review' }),
    ).rejects.toThrow(/Invalid status transition/);

    mocks.productFindUnique.mockResolvedValue(productRow({ status: 'archived' }));
    await expect(updateAdminProduct('admin1', 'p1', { status: 'published' })).rejects.toThrow(
      /Invalid status transition/,
    );
    expect(mocks.productUpdate).not.toHaveBeenCalled();
  });

  it('unpublish via PATCH status=draft re-derives isActive from catalogPreview', async () => {
    mocks.productFindUnique.mockResolvedValue(
      productRow({ status: 'published', catalogPreview: true }),
    );
    mocks.productUpdate.mockImplementation(async ({ data }: any) =>
      productRow({ ...data, catalogPreview: true }),
    );
    const view = await updateAdminProduct('admin1', 'p1', { status: 'draft' });
    expect(view.status).toBe('draft');
    expect(view.isActive).toBe(true); // preview still on
    expect(view.previewOnly).toBe(true);
  });

  it('rejects isActive/unknown input, empty patch, and unknown product', async () => {
    mocks.productFindUnique.mockResolvedValue(productRow());
    await expect(updateAdminProduct('admin1', 'p1', { isActive: false })).rejects.toThrow(
      /Invalid product update/,
    );
    await expect(updateAdminProduct('admin1', 'p1', {})).rejects.toThrow(/No updatable fields/);
    mocks.productFindUnique.mockResolvedValue(null);
    await expect(updateAdminProduct('admin1', 'nope', { name: 'X' })).rejects.toThrow(
      /Product not found/,
    );
    expect(mocks.productUpdate).not.toHaveBeenCalled();
  });

  it('merged dimension range is validated across existing + patched values', async () => {
    mocks.productFindUnique.mockResolvedValue(productRow());
    await expect(
      updateAdminProduct('admin1', 'p1', {
        minDimensions: { length: 100, width: 5, height: 2 },
      }),
    ).rejects.toThrow(/minDimensions\.length must not exceed/);
  });
});

describe('publish / unpublish endpoints logic', () => {
  it('publish sets status=published and isActive=true, with audit', async () => {
    mocks.productFindUnique.mockResolvedValue(productRow({ isActive: false }));
    mocks.productUpdate.mockImplementation(async ({ data }: any) => productRow({ ...data }));
    const result = await publishAdminProduct('admin1', 'p1');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.product.status).toBe('published');
      expect(result.product.isActive).toBe(true);
    }
    expect(mocks.productUpdate.mock.calls[0][0].data).toEqual({
      status: 'published',
      isActive: true,
    });
    expect(mocks.auditCreate.mock.calls[0][0].data.details.operation).toBe('publish');
  });

  it('publish of an incomplete or archived product is refused without writing', async () => {
    mocks.productFindUnique.mockResolvedValue(
      productRow({ minDimensions: null, maxDimensions: null }),
    );
    const incomplete = await publishAdminProduct('admin1', 'p1');
    expect(incomplete).toEqual({ ok: false, errors: ['dimensions_required'] });

    mocks.productFindUnique.mockResolvedValue(productRow({ status: 'archived' }));
    const archived = await publishAdminProduct('admin1', 'p1');
    expect(archived.ok).toBe(false);
    expect(mocks.productUpdate).not.toHaveBeenCalled();
  });

  it('unpublish returns to draft and syncs isActive from catalogPreview', async () => {
    mocks.productFindUnique.mockResolvedValue(
      productRow({ status: 'published', catalogPreview: false }),
    );
    mocks.productUpdate.mockImplementation(async ({ data }: any) => productRow({ ...data }));
    const view = await unpublishAdminProduct('admin1', 'p1');
    expect(view.status).toBe('draft');
    expect(view.isActive).toBe(false);
    expect(mocks.productUpdate.mock.calls[0][0].data).toEqual({
      status: 'draft',
      isActive: false,
    });

    mocks.productFindUnique.mockResolvedValue(
      productRow({ status: 'published', catalogPreview: true }),
    );
    mocks.productUpdate.mockImplementation(async ({ data }: any) =>
      productRow({ ...data, catalogPreview: true }),
    );
    const preview = await unpublishAdminProduct('admin1', 'p1');
    expect(preview.isActive).toBe(true);
  });

  it('publish/unpublish of a nonexistent product is a 404 error', async () => {
    mocks.productFindUnique.mockResolvedValue(null);
    await expect(publishAdminProduct('admin1', 'nope')).rejects.toThrow(/Product not found/);
    await expect(unpublishAdminProduct('admin1', 'nope')).rejects.toThrow(/Product not found/);
  });
});

describe('admin product list/detail + confidentiality', () => {
  it('list filters by status/preview/search and paginates', async () => {
    mocks.productFindMany.mockResolvedValue([productRow({ catalogPreview: true })]);
    mocks.productCount.mockResolvedValue(1);
    const result = await listAdminProducts({
      status: 'draft',
      catalogPreview: 'true',
      search: 'mailer',
      page: '1',
      limit: '20',
    });
    expect(result.data).toHaveLength(1);
    expect(result.pagination).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
    const where = mocks.productFindMany.mock.calls[0][0].where;
    expect(where.status).toBe('draft');
    expect(where.catalogPreview).toBe(true);
    expect(where.OR).toBeDefined();
  });

  it('list rejects unknown query params and bad pagination', async () => {
    await expect(listAdminProducts({ isActive: 'true' })).rejects.toThrow(/Invalid/);
    await expect(listAdminProducts({ limit: '101' })).rejects.toThrow(/limit/);
    await expect(listAdminProducts({ status: 'live' })).rejects.toThrow(/Invalid/);
  });

  it('detail view derives isActive and exposes no supplier/cost/margin/rate-card fields', async () => {
    mocks.productFindUnique.mockResolvedValue(
      productRow({ status: 'draft', catalogPreview: false, isActive: true }),
    );
    const view = await getAdminProduct('p1');
    expect(view.isActive).toBe(false); // derived, not the stale stored mirror
    const keys = Object.keys(view);
    for (const forbidden of [
      'supplierCost',
      'unitCost',
      'margin',
      'rateCards',
      'vendorPriceTiers',
      'capabilities',
    ]) {
      expect(keys).not.toContain(forbidden);
    }
    expect(JSON.stringify(view)).not.toMatch(/unitCost|supplierCost|margin/);
  });

  it('admin detail keeps the stored editorDefaults verbatim (public scrubbing is customer-only)', async () => {
    const editorDefaults = { structure: { type: 'box', supplierCost: 12345 } };
    mocks.productFindUnique.mockResolvedValue(productRow({ editorDefaults }));
    const view = await getAdminProduct('p1');
    expect(view.editorDefaults).toEqual(editorDefaults);
  });

  it('detail of a nonexistent product is a 404 error', async () => {
    mocks.productFindUnique.mockResolvedValue(null);
    await expect(getAdminProduct('nope')).rejects.toThrow(/Product not found/);
  });
});
