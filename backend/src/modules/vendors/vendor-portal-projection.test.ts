// Stage 5A — vendor portal projections on the mission chain
// (D8 reconciliation of the Stage-1b fixes + the I-1 production
// gate). Mocked-Prisma / mocked-service tests in the repo's
// conventions (decision logic only, NOT real queries or HTTP):
// the fakes return RAW rows carrying SECRET-* sentinels, and the
// real controllers / route handlers / service read paths must
// project them before responding. The same legs are executed
// against the fully real module set by the Stage-5A stub harness
// (~/workspace/packagepro-mission/stage5/rig), which is the
// behavioural evidence in this sandbox; this file is the in-repo
// regression artefact.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = vi.hoisted(() => ({
  role: 'VENDOR' as string,
  vendorRow: null as any,
  dashboardVendor: null as any,
  poRow: null as any,
  handshakeResult: null as any,
  productionResult: null as any,
  sampleResult: null as any,
}));

const vendorFull = () => ({
  id: 'v1', userId: 'u-v1', companyName: 'Vendor One', taxId: 'T1',
  address: 'A', city: 'Cairo', country: 'EG', postalCode: '1',
  phone: '0100', email: 'v@test', isActive: true, qualityRating: 4,
  averageLeadTime: 7, minOrderQuantity: 10,
  classification: 'SECRET-CLASS', status: 'SECRET-STATUS',
  monthlyCapacity: 424242, latitude: 11.1, longitude: 22.2,
  createdAt: new Date(), updatedAt: new Date(),
});
const handshakeFull = () => ({
  id: 'hs1', poId: 'po1', vendorId: 'v1', status: 'pending',
  expiresAt: new Date(), acceptedAt: null, rejectedAt: null,
  rejectionReason: null,
  reminderSentAt2h: 'SECRET-REMINDER', reminderSentAt3h: 'SECRET-REMINDER',
  createdAt: new Date(), updatedAt: new Date(),
});
const orderFull = () => ({
  id: 'o1', orderNumber: 'N1', status: 'vendor_confirmed', currency: 'EGP',
  subtotal: 'SECRET-TOTAL', tax: 'SECRET-TOTAL', shippingCost: 'SECRET-TOTAL',
  total: 'SECRET-TOTAL', shippingEmail: 'SECRET-EMAIL',
  shippingName: 'Recipient', shippingPhone: '0100',
  shippingAddress: { city: 'Cairo', email: 'SECRET-EMAIL' },
  metadata: { x: 'SECRET-META' },
  items: [{ id: 'i1', productType: 'mailer_box', quantity: 5, dimensions: {}, material: 'kraft', color: null, finish: null, sku: null, unitPrice: 'SECRET-PRICE', totalPrice: 'SECRET-PRICE', config: { ink: 'SECRET-CONFIG' } }],
});
const poFull = () => ({
  id: 'po1', orderId: 'o1', vendorId: 'v1', poNumber: 'PO-1', status: 'confirmed',
  vendorCost: '500', currency: 'EGP',
  order: orderFull(), vendor: vendorFull(), handshake: handshakeFull(),
});

vi.mock('../../lib/prisma', () => ({
  prisma: {
    vendor: {
      findUnique: async () => state.dashboardVendor ?? state.vendorRow,
      update: async () => state.vendorRow,
    },
    settlement: { findMany: async () => [] },
    purchaseOrder: { findUnique: async () => state.poRow },
    handshake: { findUnique: async () => ({ vendorId: 'v1' }) },
    production: { findUnique: async () => ({ vendorId: 'v1' }) },
  },
}));
vi.mock('../../middleware/rbac', () => ({
  requireVendorProfile: async () => ({
    user: { userId: 'u-v1', role: state.role },
    vendor: state.vendorRow,
  }),
  requireRoles: async () => ({ userId: 'u-v1', role: state.role }),
  assertProductionOwnership: async () => ({ userId: 'u-v1', role: state.role }),
}));
vi.mock('../handshakes/handshake.service', () => ({
  handshakeService: {
    acceptHandshake: async () => state.handshakeResult,
    rejectHandshake: async () => state.handshakeResult,
    createHandshake: async () => state.handshakeResult,
  },
}));
vi.mock('../production/production.service', () => ({
  productionService: {
    startProduction: async () => state.productionResult,
    updateProgress: async () => state.productionResult,
    getProduction: async () => state.productionResult,
  },
}));
vi.mock('../samples/sample.service', () => ({
  sampleService: { getSample: async () => state.sampleResult },
}));

import { vendorController } from './vendor.controller';
import { projectVendorProfileForPortal, projectHandshakeForVendor } from './vendor-view';
import { handshakeRoutes } from '../handshakes/handshake.routes';
import { POService } from '../purchase-orders/po.service';
import { productionController } from '../production/production.controller';
import { sampleController } from '../samples/sample.controller';

const reply = () => {
  const r: any = { code: 200, body: undefined };
  r.status = (c: number) => { r.code = c; return r; };
  r.send = (b: any) => { r.body = b; return r; };
  return r;
};
const req = (extra: any = {}) => ({ user: { userId: 'u-v1', role: state.role }, params: {}, query: {}, headers: {}, ...extra });
const noSecrets = (value: any) => expect(JSON.stringify(value).includes('SECRET')).toBe(false);

beforeEach(() => {
  state.role = 'VENDOR';
  state.vendorRow = vendorFull();
  state.dashboardVendor = null;
  state.poRow = null;
  state.handshakeResult = null;
  state.productionResult = null;
  state.sampleResult = null;
});

describe('vendor-view projections', () => {
  it('profile projection is exactly the GET /me allowlist', () => {
    const out = projectVendorProfileForPortal(vendorFull());
    expect(Object.keys(out).sort()).toEqual(
      ['id', 'companyName', 'taxId', 'address', 'city', 'country', 'postalCode', 'phone', 'email', 'isActive', 'qualityRating', 'averageLeadTime', 'minOrderQuantity', 'createdAt'].sort()
    );
    noSecrets(out);
  });
  it('handshake projection drops reminder bookkeeping and projects the PO', () => {
    const out = projectHandshakeForVendor({ ...handshakeFull(), purchaseOrder: poFull() });
    expect(out).not.toHaveProperty('reminderSentAt2h');
    expect(out.purchaseOrder.order).not.toHaveProperty('total');
    noSecrets(out);
  });
});

describe('PATCH /vendors/me + GET /vendors/me', () => {
  it('PATCH returns the projection, not the full updated row', async () => {
    const r = reply();
    await vendorController.updateVendorProfile(req({ body: { companyName: 'Renamed' } }), r);
    noSecrets(r.body.data);
    expect(r.body.data).not.toHaveProperty('classification');
    expect(r.body.data).not.toHaveProperty('monthlyCapacity');
  });
  it('GET /me returns exactly the allowlist', async () => {
    const r = reply();
    await vendorController.getVendorProfile(req(), r);
    noSecrets(r.body.data);
    expect(r.body.data.companyName).toBe('Vendor One');
  });
});

describe('GET /vendors/dashboard', () => {
  it('pending handshakes are projected (no reminder bookkeeping)', async () => {
    state.dashboardVendor = {
      ...vendorFull(),
      purchaseOrders: [],
      handshakes: [handshakeFull()],
      productions: [],
    };
    const r = reply();
    await vendorController.getVendorDashboard(req(), r);
    noSecrets(r.body.data.pendingHandshakes);
    expect(r.body.data.pendingHandshakes[0].id).toBe('hs1');
  });
});

describe('handshake routes (accept/reject responses)', () => {
  async function dispatch(method: string, path: string, request: any) {
    const handlers = new Map<string, any>();
    const app: any = {
      get: (p: string, h: any) => handlers.set(`GET ${p}`, h),
      post: (p: string, h: any) => handlers.set(`POST ${p}`, h),
    };
    await (handshakeRoutes as any)(app);
    const key = [...handlers.keys()].find((k) => {
      const [m, p] = k.split(' ');
      if (m !== method) return false;
      const want = p.split('/').filter(Boolean);
      const got = path.split('/').filter(Boolean);
      return want.length === got.length && want.every((s, i) => s.startsWith(':') || s === got[i]);
    });
    const handler = handlers.get(key!);
    const params: any = {};
    key!.split(' ')[1].split('/').filter(Boolean).forEach((s: string, i: number) => {
      if (s.startsWith(':')) params[s.slice(1)] = path.split('/').filter(Boolean)[i];
    });
    const r = reply();
    await handler({ ...request, params }, r);
    return r;
  }
  it('accept response is projected for a VENDOR caller', async () => {
    state.handshakeResult = { ...handshakeFull(), status: 'accepted', acceptedAt: new Date() };
    const r = await dispatch('POST', '/handshakes/hs1/accept', req());
    expect(r.body.data.status).toBe('accepted');
    noSecrets(r.body.data);
  });
  it('accept response keeps the full row for ADMIN (positive control)', async () => {
    state.role = 'ADMIN';
    state.handshakeResult = { ...handshakeFull(), status: 'accepted', acceptedAt: new Date() };
    const r = await dispatch('POST', '/handshakes/hs1/accept', req());
    expect(JSON.stringify(r.body.data).includes('SECRET-REMINDER')).toBe(true);
  });
  it('reject response is projected for a VENDOR caller', async () => {
    state.handshakeResult = { ...handshakeFull(), status: 'rejected', rejectedAt: new Date(), rejectionReason: 'At capacity' };
    const r = await dispatch('POST', '/handshakes/hs1/reject', req({ body: { reason: 'At capacity' } }));
    expect(r.body.data.rejectionReason).toBe('At capacity');
    noSecrets(r.body.data);
  });
});

describe('POService.getPO (vendor branch)', () => {
  it('embedded vendor + handshake rows are projected; order is the allowlist', async () => {
    state.poRow = poFull();
    const out = await new POService().getPO('po1', { userId: 'u-v1', role: 'VENDOR' as any });
    noSecrets(out);
    expect(out.vendorCost).toBe('500');
    expect(out.order.items[0].quantity).toBe(5);
  });
  it('another vendor gets NotFound', async () => {
    state.poRow = poFull();
    await expect(new POService().getPO('po1', { userId: 'u-other', role: 'VENDOR' as any })).rejects.toThrow(/not found/i);
  });
});

describe('production controller (I-1 gate)', () => {
  const productionRaw = () => ({
    id: 'prod1', poId: 'po1', vendorId: 'v1', status: 'in_progress', progressPercent: 10,
    purchaseOrder: poFull(), vendor: vendorFull(), samples: [],
  });
  it('getProduction is projected for a VENDOR caller (no customer prices/totals)', async () => {
    state.productionResult = productionRaw();
    const r = reply();
    await productionController.getProduction(req({ params: { id: 'prod1' } }), r);
    noSecrets(r.body.data);
    expect(r.body.data.purchaseOrder.poNumber).toBe('PO-1');
    expect(r.body.data.purchaseOrder.order.items[0].quantity).toBe(5);
  });
  it('getProduction keeps the full payload for ADMIN (positive control)', async () => {
    state.role = 'ADMIN';
    state.productionResult = productionRaw();
    const r = reply();
    await productionController.getProduction(req({ params: { id: 'prod1' } }), r);
    expect(JSON.stringify(r.body.data).includes('SECRET-TOTAL')).toBe(true);
  });
  it('start + progress responses are projected for a VENDOR caller', async () => {
    state.productionResult = productionRaw();
    const r1 = reply();
    await productionController.startProduction(req({ params: { poId: 'po1' } }), r1);
    noSecrets(r1.body.data);
    const r2 = reply();
    await productionController.updateProgress(req({ params: { id: 'prod1' }, body: { progressPercent: 40 } }), r2);
    noSecrets(r2.body.data);
  });
});

describe('sample controller (VENDOR role)', () => {
  it('the embedded purchase order is projected for a VENDOR caller', async () => {
    state.sampleResult = {
      id: 's1', status: 'pending', photoUrls: ['https://files.test/s.jpg'],
      production: { id: 'prod1', purchaseOrder: poFull() },
    };
    const r = reply();
    await sampleController.getSample(req({ params: { id: 's1' } }), r);
    noSecrets(r.body.data);
    expect(r.body.data.production.purchaseOrder.order.items[0].quantity).toBe(5);
  });
  it('a CUSTOMER caller keeps their full order view (positive control)', async () => {
    state.role = 'CUSTOMER';
    state.sampleResult = {
      id: 's1', status: 'pending', photoUrls: [],
      production: { id: 'prod1', purchaseOrder: poFull() },
    };
    const r = reply();
    await sampleController.getSample(req({ params: { id: 's1' } }), r);
    expect(JSON.stringify(r.body.data).includes('SECRET-TOTAL')).toBe(true);
  });
});
