import { describe, it, expect, vi, beforeEach } from 'vitest';

const trackShipment = vi.fn();
const provider = { key: 'bosta', trackShipment };
const shipmentFindUnique = vi.fn();
const txShipmentUpdate = vi.fn();
const settle = vi.fn();

vi.mock('../../lib/prisma', () => ({
  prisma: {
    shipment: { findUnique: (...a: any[]) => shipmentFindUnique(...a) },
    $transaction: async (fn: any) =>
      fn({
        $executeRaw: vi.fn(async () => 1),
        shipment: {
          findUnique: async () => ({ id: 's1', orderId: 'o1', status: 'in_transit', trackingEvents: [] }),
          update: txShipmentUpdate,
        },
        order: { updateMany: vi.fn(async () => ({ count: 1 })) },
        purchaseOrder: { findMany: async () => [{ vendorId: 'v1' }] },
      }),
  },
}));
vi.mock('../shipping/registry', () => ({ getShippingProvider: () => provider }));
vi.mock('./dhl.service', () => ({
  dhlService: { fetchVerifiedShipmentState: vi.fn(async () => ({ delivered: true, status: 'delivered', rawStatus: 'delivered' })) },
}));
vi.mock('../../modules/settlements/settlement.service', () => ({
  settleVendorForDeliveredOrder: (...a: any[]) => settle(...a),
  TERMINAL_ORDER_STATUSES: ['delivered', 'cancelled'],
}));
vi.mock('../../modules/orders/order-status-transitions', () => ({
  shipmentBlockedByCancelledPO: async () => false,
}));
vi.mock('../../utils/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { handleDHLWebhook } from './webhooks';

function reply() {
  const r: any = { statusCode: 0, body: null };
  r.status = (c: number) => { r.statusCode = c; return r; };
  r.send = (b: any) => { r.body = b; return r; };
  return r;
}
const req = (body: any) => ({ body } as any);

describe('Bosta webhook dedicated', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    provider.key = 'bosta';
    shipmentFindUnique.mockResolvedValue({ id: 's1', orderId: 'o1', status: 'in_transit', dhlTrackingNumber: 'BOSTA-1' });
  });

  it('payload delivered claim does not mutate when Bosta API says in_transit', async () => {
    trackShipment.mockResolvedValue({ status: 'in_transit' });
    const r = reply();
    await handleDHLWebhook(req({ trackingNumber: 'BOSTA-1', status: 'delivered' }), r, 'bosta');
    expect(trackShipment).toHaveBeenCalledWith('BOSTA-1');
    expect(txShipmentUpdate).not.toHaveBeenCalled();
    expect(r.statusCode).toBe(200);
  });

  it('API failure causes no mutation and 500', async () => {
    trackShipment.mockRejectedValue(new Error('timeout'));
    const r = reply();
    await handleDHLWebhook(req({ trackingNumber: 'BOSTA-1', status: 'delivered' }), r, 'bosta');
    expect(txShipmentUpdate).not.toHaveBeenCalled();
    expect(r.statusCode).toBe(500);
  });

  it('unknown shipment uniform 200, no provider call', async () => {
    shipmentFindUnique.mockResolvedValue(null);
    const r = reply();
    await handleDHLWebhook(req({ trackingNumber: 'NOPE', status: 'delivered' }), r, 'bosta');
    expect(trackShipment).not.toHaveBeenCalled();
    expect(r.statusCode).toBe(200);
  });

  it('bosta route refuses when selected provider is not bosta', async () => {
    provider.key = 'dhl';
    const r = reply();
    await handleDHLWebhook(req({ trackingNumber: 'BOSTA-1', status: 'delivered' }), r, 'bosta');
    expect(txShipmentUpdate).not.toHaveBeenCalled();
    expect(r.statusCode).toBe(500);
  });

  it('confirmed Bosta delivered uses bosta source and settlement reason', async () => {
    trackShipment.mockResolvedValue({ status: 'delivered' });
    const r = reply();
    await handleDHLWebhook(req({ trackingNumber: 'BOSTA-1', status: 'delivered' }), r, 'bosta');
    expect(r.statusCode).toBe(200);
    const data = txShipmentUpdate.mock.calls[0][0].data;
    expect(data.trackingEvents[0].source).toBe('bosta-track-api');
    expect(settle.mock.calls[0][3]).toBe('bosta-webhook-delivered');
  });

  it('DHL delivered keeps dhl source and settlement reason', async () => {
    const r = reply();
    await handleDHLWebhook(req({ trackingNumber: 'BOSTA-1', status: 'delivered' }), r, 'dhl');
    expect(r.statusCode).toBe(200);
    const data = txShipmentUpdate.mock.calls[0][0].data;
    expect(data.trackingEvents[0].source).toBe('dhl-track-api');
    expect(settle.mock.calls[0][3]).toBe('dhl-webhook-delivered');
  });

  it('malformed provider status causes no mutation', async () => {
    trackShipment.mockResolvedValue({ status: 'weird' });
    const r = reply();
    await handleDHLWebhook(req({ trackingNumber: 'BOSTA-1', status: 'delivered' }), r, 'bosta');
    expect(txShipmentUpdate).not.toHaveBeenCalled();
    expect(r.statusCode).toBe(200);
  });
});
