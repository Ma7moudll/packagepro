import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  productFindUnique: vi.fn(),
  materialFindFirst: vi.fn(),
  quoteCatalog: vi.fn(),
}));
vi.mock('../../lib/prisma', () => ({
  prisma: {
    product: { findUnique: mocks.productFindUnique },
    material: { findFirst: mocks.materialFindFirst },
  },
}));
vi.mock('../../services/pricing-engine/pricing.service', () => ({
  pricingService: { quoteCatalog: mocks.quoteCatalog },
}));

import { catalogService } from './catalog.service';
import { sanitizePublicEditorData } from './public-editor-data';

// Synthetic sentinels only — never real commercial figures.
const SENTINELS = ['12345', '6789', '4242', '31337'];
const SENSITIVE = {
  supplierCost: 12345,
  platformMargin: 6789,
  supplier_cost: 4242,
  'Margin-Rate': 31337,
};

function productRow(editorDefaults: Record<string, unknown>) {
  return {
    id: 'p1',
    slug: 'mailer-box',
    name: 'Mailer Box',
    shortDescription: null,
    description: 'A box',
    subcategory: {
      id: 'sub1',
      slug: 'boxes',
      name: 'Boxes',
      category: { id: 'cat1', slug: 'packaging', name: 'Packaging' },
    },
    customisation: 'custom',
    productType: 'box',
    boxType: 'mailer-box',
    moq: 30,
    sizeUnit: 'cm',
    baseSizes: [{ code: 'std', length: 10, width: 10, height: 5, ...SENSITIVE }],
    minDimensions: { length: 5, width: 5, height: 2 },
    maxDimensions: { length: 50, width: 50, height: 30 },
    priceFrom: 99,
    thumbnail: null,
    gallery: [],
    ecoFlags: null,
    editorDefaults,
    status: 'published',
    catalogPreview: false,
    isActive: true,
    variants: [
      {
        id: 'v1',
        sku: 'SKU-1',
        sizeCode: 'std',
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
  };
}

const editorDefaults = {
  editorType: 'box',
  readiness: { pricing: 'quote_required', ...SENSITIVE },
  candidateMaterials: ['kraft'],
  structure: {
    type: 'box',
    defaultMaterial: 'kraft',
    ...SENSITIVE,
    faces: {
      front: { label: 'Front Panel', width: 115, nested: { ...SENSITIVE } },
    },
    zones: [{ id: 'z1', ...SENSITIVE }, { id: 'z2', label: 'Safe' }],
    rules: { moq: 30 },
  },
  dieline: { panels: [{ id: 'p1', unitCost: 12345 }] },
  prepress: { bleedMm: 3, internal: { margin: 6789 } },
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.materialFindFirst.mockResolvedValue(null);
  mocks.quoteCatalog.mockResolvedValue({
    unitPrice: 10,
    totalPrice: 300,
    material: { currency: 'EGP' },
  });
  mocks.productFindUnique.mockResolvedValue(productRow(structuredClone(editorDefaults)));
});

function expectNoSentinels(value: unknown) {
  const json = JSON.stringify(value);
  for (const sentinel of SENTINELS) expect(json).not.toContain(sentinel);
  expect(json).not.toMatch(/supplier_?cost|platform_?margin|margin-?rate|unit_?cost/i);
}

describe('editor config confidentiality', () => {
  it('scrubs sensitive keys at top level, nested objects and arrays', () => {
    const cleaned = sanitizePublicEditorData({
      ...SENSITIVE,
      keep: 'yes',
      nested: { deep: { ...SENSITIVE, keep: 1 } },
      list: [{ ...SENSITIVE }, 'plain', 7],
    }) as any;
    expectNoSentinels(cleaned);
    expect(cleaned.keep).toBe('yes');
    expect(cleaned.nested.deep.keep).toBe(1);
    expect(cleaned.list).toEqual([{}, 'plain', 7]);
  });

  it('editor config never returns editorDefaults.structure internals', async () => {
    const config = await catalogService.getEditorConfig('mailer-box');
    expectNoSentinels(config);
    // Normal editor data survives intact.
    expect((config.product.structure as any).faces.front.label).toBe('Front Panel');
    expect((config.product.structure as any).faces.front.width).toBe(115);
    expect((config.product.structure as any).rules.moq).toBe(30);
    expect((config.product.structure as any).zones[1].label).toBe('Safe');
    expect(config.product.candidateMaterials).toEqual(['kraft']);
    expect((config.product.prepress as any).bleedMm).toBe(3);
  });

  it('catalog detail regression: no internals, priceFrom stays null', async () => {
    const detail = await catalogService.getProductBySlug('mailer-box');
    expectNoSentinels(detail);
    expect(detail.priceFrom).toBeNull();
    expect((detail.baseSizes as any[])[0].code).toBe('std');
  });

  it('does not mutate the stored editorDefaults blob', async () => {
    const row = productRow(structuredClone(editorDefaults));
    mocks.productFindUnique.mockResolvedValue(row);
    await catalogService.getEditorConfig('mailer-box');
    expect((row.editorDefaults as any).structure.supplierCost).toBe(12345);
  });
});
