import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(), update: vi.fn(), create: vi.fn(), findMany: vi.fn(),
  productFind: vi.fn(), productUpdate: vi.fn(),
}));
vi.mock('../../lib/prisma', () => ({
  prisma: {
    rateCard: { findUnique: mocks.findUnique, update: mocks.update, create: mocks.create, findMany: mocks.findMany },
    product: { findUnique: mocks.productFind, update: mocks.productUpdate },
  },
}));

import { adminController } from './admin.controller';

function reply() {
  const r: any = { statusCode: 200, body: undefined };
  r.code = (c: number) => { r.statusCode = c; return r; };
  r.send = (b: unknown) => { r.body = b; return r; };
  return r;
}
const req = (over: Record<string, unknown> = {}) => ({
  params: { id: 'rc1' }, body: {}, query: {},
  user: { userId: 'admin-b', role: 'ADMIN' }, ...over,
}) as any;

beforeEach(() => vi.clearAllMocks());

describe('Admin Rate Card state guards + reject reason (Phase 1 remediation)', () => {
  it('submit on an approved card is blocked and does not reopen it', async () => {
    mocks.findUnique.mockResolvedValue({ id: 'rc1', status: 'approved', createdById: 'admin-a' });
    const r = reply();
    await adminController.submitRateCard(req(), r);
    expect(r.statusCode).toBe(409);
    expect(r.body.error).toBe('RATE_CARD_NOT_SUBMITTABLE');
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('submit on draft and on rejected (resubmission) still works', async () => {
    for (const status of ['draft', 'rejected']) {
      mocks.findUnique.mockResolvedValue({ id: 'rc1', status, createdById: 'admin-a' });
      mocks.update.mockResolvedValue({ id: 'rc1', status: 'pending_approval' });
      const r = reply();
      await adminController.submitRateCard(req(), r);
      expect(r.statusCode).toBe(200);
      expect(r.body.data.status).toBe('pending_approval');
    }
  });

  it('reject without a reason is refused', async () => {
    mocks.findUnique.mockResolvedValue({ id: 'rc1', status: 'pending_approval', createdById: 'admin-a' });
    const r = reply();
    await adminController.rejectRateCard(req({ body: {} }), r);
    expect(r.statusCode).toBe(400);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('reject persists reason, rejecter and time, and GET returns them', async () => {
    mocks.findUnique.mockResolvedValue({ id: 'rc1', status: 'pending_approval', createdById: 'admin-a' });
    mocks.update.mockImplementation(async ({ data }: any) => ({ id: 'rc1', ...data }));
    const r = reply();
    await adminController.rejectRateCard(req({ body: { reason: '  price above approved band  ' } }), r);
    expect(r.statusCode).toBe(200);
    expect(r.body.data.status).toBe('rejected');
    expect(r.body.data.rejectReason).toBe('price above approved band');
    expect(r.body.data.rejectedById).toBe('admin-b');
    expect(r.body.data.rejectedAt).toBeInstanceOf(Date);

    mocks.findUnique.mockResolvedValue(r.body.data);
    const g = reply();
    await adminController.getRateCard(req(), g);
    expect(g.body.data.rejectReason).toBe('price above approved band');
    expect(g.body.data.rejectedById).toBe('admin-b');
  });

  it('creator still cannot approve own card; other admin can', async () => {
    mocks.findUnique.mockResolvedValue({ id: 'rc1', status: 'pending_approval', createdById: 'admin-b' });
    const r = reply();
    await adminController.approveRateCard(req(), r);
    expect(r.statusCode).toBe(403);

    mocks.findUnique.mockResolvedValue({ id: 'rc1', status: 'pending_approval', createdById: 'admin-a' });
    mocks.update.mockResolvedValue({ id: 'rc1', status: 'approved', approvedById: 'admin-b' });
    const r2 = reply();
    await adminController.approveRateCard(req(), r2);
    expect(r2.statusCode).toBe(200);
    expect(r2.body.data.status).toBe('approved');
  });

  it('approve/reject on a non-pending card is a conflict, not a silent change', async () => {
    mocks.findUnique.mockResolvedValue({ id: 'rc1', status: 'approved', createdById: 'admin-a' });
    const r = reply();
    await adminController.rejectRateCard(req({ body: { reason: 'x' } }), r);
    expect(r.statusCode).toBe(409);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('publish of a complete product still succeeds and warns when isActive=false', async () => {
    mocks.productFind.mockResolvedValue({
      id: 'p1', name: 'Box', subcategoryId: 'sub1', moq: 30, customisation: 'custom',
      minDimensions: { length: 5, width: 5, height: 2 },
      maxDimensions: { length: 60, width: 60, height: 40 }, isActive: false,
    });
    mocks.productUpdate.mockResolvedValue({ id: 'p1', status: 'published', isActive: false });
    const r = reply();
    await adminController.publishProduct(req({ params: { id: 'p1' } }), r);
    expect(r.statusCode).toBe(200);
    expect(r.body.data.status).toBe('published');
    expect(r.body.warnings[0]).toMatch(/product_inactive/);
    // Publish must not flip isActive on its own.
    expect(mocks.productUpdate).toHaveBeenCalledWith({ where: { id: 'p1' }, data: { status: 'published' } });
  });

  it('publish of an incomplete product is still refused with reasons', async () => {
    mocks.productFind.mockResolvedValue({
      id: 'p2', name: 'Box', subcategoryId: 'sub1', moq: 30, customisation: 'custom',
      minDimensions: null, maxDimensions: null, isActive: true,
    });
    const r = reply();
    await adminController.publishProduct(req({ params: { id: 'p2' } }), r);
    expect(r.statusCode).toBe(400);
    expect(r.body.errors).toContain('dimensions_required');
  });

  // --- Regression: 4 risk fixes (2026-12-18) ---
  it('create rate card for a nonexistent product is 404 and creates nothing', async () => {
    mocks.productFind.mockResolvedValue(null);
    const r = reply();
    await adminController.createRateCard(req({ body: { productId: 'nope', materialCode: 'white', unitPrice: 10 } }), r);
    expect(r.statusCode).toBe(404);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('create rate card rejects non-positive / invalid unitPrice', async () => {
    mocks.productFind.mockResolvedValue({ id: 'p1' });
    for (const unitPrice of [0, -5, 'abc', NaN, undefined, null]) {
      const r = reply();
      await adminController.createRateCard(req({ body: { productId: 'p1', materialCode: 'white', unitPrice } }), r);
      expect(r.statusCode).toBe(400);
    }
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('create rate card with existing product and positive price succeeds (typed access)', async () => {
    mocks.productFind.mockResolvedValue({ id: 'p1' });
    mocks.create.mockImplementation(async ({ data }: any) => ({ id: 'rc-new', status: 'draft', ...data }));
    const r = reply();
    await adminController.createRateCard(req({ body: { productId: 'p1', materialCode: 'white', unitPrice: 10 } }), r);
    expect(r.statusCode).toBe(201);
    expect(r.body.data.unitPrice).toBe(10);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('publish derives customisable from product data: plain product needs no dimensions', async () => {
    mocks.productFind.mockResolvedValue({
      id: 'p3', name: 'Plain Box', subcategoryId: 'sub1', moq: 30, customisation: 'plain',
      minDimensions: null, maxDimensions: null, isActive: true,
    });
    mocks.productUpdate.mockResolvedValue({ id: 'p3', status: 'published', isActive: true });
    const r = reply();
    await adminController.publishProduct(req({ params: { id: 'p3' } }), r);
    expect(r.statusCode).toBe(200);
    expect(r.body.data.status).toBe('published');
  });

  it('publish of custom product without dimensions is still refused', async () => {
    mocks.productFind.mockResolvedValue({
      id: 'p4', name: 'Custom Box', subcategoryId: 'sub1', moq: 30, customisation: 'custom',
      minDimensions: null, maxDimensions: null, isActive: true,
    });
    const r = reply();
    await adminController.publishProduct(req({ params: { id: 'p4' } }), r);
    expect(r.statusCode).toBe(400);
    expect(r.body.errors).toContain('dimensions_required');
    expect(mocks.productUpdate).not.toHaveBeenCalled();
  });

  it('unpublish of a nonexistent product is 404, not a Prisma error', async () => {
    mocks.productFind.mockResolvedValue(null);
    const r = reply();
    await adminController.unpublishProduct(req({ params: { id: 'nope' } }), r);
    expect(r.statusCode).toBe(404);
    expect(mocks.productUpdate).not.toHaveBeenCalled();
  });

  it('unpublish of an existing product still works', async () => {
    mocks.productFind.mockResolvedValue({ id: 'p1', status: 'published' });
    mocks.productUpdate.mockResolvedValue({ id: 'p1', status: 'draft' });
    const r = reply();
    await adminController.unpublishProduct(req({ params: { id: 'p1' } }), r);
    expect(r.statusCode).toBe(200);
    expect(r.body.data.status).toBe('draft');
  });
});
