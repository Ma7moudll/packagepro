import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  categoryFindMany: vi.fn(),
  productFindUnique: vi.fn(),
  materialFindFirst: vi.fn(),
  quoteCatalog: vi.fn(),
}));
vi.mock('../../lib/prisma', () => ({
  prisma: {
    productCategory: { findMany: mocks.categoryFindMany },
    product: { findUnique: mocks.productFindUnique },
    material: { findFirst: mocks.materialFindFirst },
  },
}));
vi.mock('../../services/pricing-engine/pricing.service', () => ({
  pricingService: {
    quoteCatalog: mocks.quoteCatalog,
  },
}));

import { catalogService } from './catalog.service';

function productRow(over: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    slug: 'mailer-box',
    name: 'Mailer Box',
    shortDescription: null,
    description: 'A box',
    subcategoryId: 'sub1',
    subcategory: {
      id: 'sub1',
      slug: 'boxes',
      name: 'Boxes',
      category: { id: 'cat1', slug: 'packaging', name: 'Packaging' },
    },
    customisation: 'plain',
    productType: 'box',
    boxType: 'mailer-box',
    moq: 30,
    sizeUnit: 'cm',
    baseSizes: [],
    minDimensions: null,
    maxDimensions: null,
    priceFrom: 99,
    thumbnail: null,
    gallery: [],
    ecoFlags: null,
    editorDefaults: {},
    status: 'draft',
    catalogPreview: true,
    isActive: false,
    variants: [
      {
        id: 'v1',
        sku: 'SKU-1',
        sizeCode: null,
        materialCode: 'kraft',
        color: null,
        printMode: 'none',
        printSides: 'outside_only',
        finish: 'none',
        dimensions: { length: 10, width: 10, height: 5 },
        isDefault: true,
      },
    ],
    options: [],
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.materialFindFirst.mockResolvedValue(null);
  mocks.quoteCatalog.mockResolvedValue({
    unitPrice: 10,
    totalPrice: 300,
    material: { currency: 'EGP' },
  });
});

describe('catalog visibility (P0: status + catalogPreview only, isActive ignored)', () => {
  it('list query no longer includes isActive in the visibility OR', async () => {
    mocks.categoryFindMany.mockResolvedValue([]);
    await catalogService.listCategories();
    const arg = mocks.categoryFindMany.mock.calls[0][0];
    const productsWhere =
      arg.include.subcategories.include.products.where;
    expect(productsWhere).toEqual({
      OR: [{ status: 'published' }, { catalogPreview: true }],
    });
  });

  it('preview detail is allowed for draft + catalogPreview (isActive=false)', async () => {
    mocks.productFindUnique.mockResolvedValue(productRow());
    const detail = await catalogService.getProductBySlug('mailer-box');
    expect(detail.slug).toBe('mailer-box');
    expect(detail.previewOnly).toBe(true);
    // Stored anchor is not an approved price (P1A-1).
    expect(detail.priceFrom).toBeNull();
    expect(detail.quantityTiers).toEqual([]);
    expect(detail.catalogPreview).toBe(true);
  });

  it('draft without preview is 404 even with stale isActive=true', async () => {
    mocks.productFindUnique.mockResolvedValue(
      productRow({ catalogPreview: false, isActive: true }),
    );
    await expect(catalogService.getProductBySlug('mailer-box')).rejects.toThrow(/not found/);
  });

  it('published detail is allowed even with stale isActive=false', async () => {
    mocks.productFindUnique.mockResolvedValue(
      productRow({ status: 'published', catalogPreview: false, isActive: false }),
    );
    const detail = await catalogService.getProductBySlug('mailer-box');
    expect(detail.previewOnly).toBe(false);
  });

  it('editor config opens for preview but returns no price and never quotes', async () => {
    mocks.productFindUnique.mockResolvedValue(productRow());
    const config = await catalogService.getEditorConfig('mailer-box');
    expect(config.product.previewOnly).toBe(true);
    expect(config.pricing.status).toBe('preview_only');
    expect(config.pricing.unitPrice).toBeNull();
    expect(config.pricing.totalPrice).toBeNull();
    expect(mocks.quoteCatalog).not.toHaveBeenCalled();
  });

  it('editor config for published still quotes', async () => {
    mocks.productFindUnique.mockResolvedValue(
      productRow({ status: 'published', catalogPreview: false }),
    );
    const config = await catalogService.getEditorConfig('mailer-box');
    expect(config.product.previewOnly).toBe(false);
    expect(config.pricing.status).toBe('priced');
    expect(config.pricing.unitPrice).toBe(10);
    expect(mocks.quoteCatalog).toHaveBeenCalledTimes(1);
  });

  it('editor config hides draft without preview', async () => {
    mocks.productFindUnique.mockResolvedValue(
      productRow({ catalogPreview: false, isActive: true }),
    );
    await expect(catalogService.getEditorConfig('mailer-box')).rejects.toThrow(/not found/);
  });
});
