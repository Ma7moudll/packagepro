import { beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';

const mocks = vi.hoisted(() => ({
  productFindUnique: vi.fn(),
  productFindMany: vi.fn(),
  productCount: vi.fn(),
  productCreate: vi.fn(),
  productUpdate: vi.fn(),
  subcategoryFindUnique: vi.fn(),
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
    material: { findUnique: vi.fn() },
    auditLog: { create: mocks.auditCreate },
    $transaction: mocks.transaction,
  },
}));
// The real requireAdmin is covered by rbac.test.ts; here it is stubbed to
// prove every product route is behind it and rejects non-admins.
vi.mock('../../middleware/rbac', () => ({
  requireAdmin: async (request: any) => {
    const role = request.headers['x-test-role'];
    if (role !== 'ADMIN') {
      const err: any = new Error('Access denied. Required roles: ADMIN');
      err.statusCode = 403;
      throw err;
    }
    request.user = { userId: 'admin1', role: 'ADMIN' };
    return request.user;
  },
}));

import { adminRoutes } from './admin.routes';

const subcategory = {
  id: 'sub1',
  slug: 'boxes',
  name: 'Boxes',
  categoryId: 'cat1',
  category: { id: 'cat1', slug: 'packaging', name: 'Packaging' },
};
const row = {
  id: 'p1',
  slug: 'mailer-box',
  name: 'Mailer Box',
  subcategoryId: 'sub1',
  subcategory,
  customisation: 'plain',
  productType: 'box',
  boxType: 'mailer-box',
  moq: 30,
  sizeUnit: 'cm',
  baseSizes: null,
  minDimensions: null,
  maxDimensions: null,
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
  isActive: false,
  createdAt: new Date(),
  updatedAt: new Date(),
};

async function buildApp() {
  const app = Fastify();
  app.setErrorHandler((err: any, _req, reply) => {
    reply.code(err.statusCode ?? 500).send({ success: false, error: err.message });
  });
  await app.register(adminRoutes);
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.transaction.mockImplementation(async (cb: any) =>
    cb({
      product: { create: mocks.productCreate, update: mocks.productUpdate },
      auditLog: { create: mocks.auditCreate },
    }),
  );
  mocks.subcategoryFindUnique.mockResolvedValue(subcategory);
  mocks.productFindUnique.mockResolvedValue(null);
  mocks.productFindMany.mockResolvedValue([row]);
  mocks.productCount.mockResolvedValue(1);
  mocks.productCreate.mockImplementation(async ({ data }: any) => ({ ...row, ...data }));
  mocks.productUpdate.mockImplementation(async ({ data }: any) => ({ ...row, ...data }));
  mocks.auditCreate.mockResolvedValue({ id: 'audit1' });
});

describe('admin product routes auth + wiring', () => {
  it('rejects CUSTOMER/VENDOR/anonymous on every product route', async () => {
    const app = await buildApp();
    for (const role of ['CUSTOMER', 'VENDOR', undefined]) {
      const headers = role ? { 'x-test-role': role } : {};
      for (const [method, url] of [
        ['GET', '/admin/products'],
        ['GET', '/admin/products/p1'],
        ['POST', '/admin/products'],
        ['PATCH', '/admin/products/p1'],
      ] as const) {
        const res = await app.inject({ method, url, headers, payload: {} });
        expect(res.statusCode).toBe(403);
      }
    }
    expect(mocks.productCreate).not.toHaveBeenCalled();
    await app.close();
  });

  it('admin can list, create (201) and patch; isActive input is a 400', async () => {
    const app = await buildApp();
    const headers = { 'x-test-role': 'ADMIN' };

    const list = await app.inject({ method: 'GET', url: '/admin/products', headers });
    expect(list.statusCode).toBe(200);
    expect(list.json().data).toHaveLength(1);
    expect(list.json().pagination.total).toBe(1);

    const created = await app.inject({
      method: 'POST',
      url: '/admin/products',
      headers,
      payload: { slug: 'mailer-box', name: 'Mailer Box', subcategoryId: 'sub1' },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().data.status).toBe('draft');
    expect(created.json().data.isActive).toBe(false);

    mocks.productFindUnique.mockResolvedValue(row);
    const patched = await app.inject({
      method: 'PATCH',
      url: '/admin/products/p1',
      headers,
      payload: { catalogPreview: true },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json().data.isActive).toBe(true);

    const rejected = await app.inject({
      method: 'PATCH',
      url: '/admin/products/p1',
      headers,
      payload: { isActive: true },
    });
    expect(rejected.statusCode).toBe(400);
    await app.close();
  });
});
