import { describe, it, expect, vi } from 'vitest';

// Input typing guard only (stubbed prisma/provider): non-string tracking/event values never reach a query.
const state = vi.hoisted(() => ({ calls: [] as any[] }));
vi.mock('../../lib/prisma', () => ({
  prisma: { shipment: { findUnique: async (a: any) => { state.calls.push(a); return null; } } },
}));
vi.mock('./dhl.service', () => ({ dhlService: {} }));
vi.mock('../../modules/settlements/settlement.service', () => ({
  settleVendorForDeliveredOrder: async () => {},
  TERMINAL_ORDER_STATUSES: [],
}));
import { handleDHLWebhook } from './webhooks';

const mk = () => { const r: any = { code: 0 }; r.status = (c: number) => { r.code = c; return r; }; r.send = () => r; return r; };

describe('DHL webhook input typing', () => {
  it('object/array/empty tracking and non-string event types: 400, no query', async () => {
    for (const body of [{ trackingNumber: { contains: 'a' } }, { trackingNumber: ['a'] }, { trackingNumber: '  ' }, { trackingNumber: 'T1', eventType: { x: 1 } }]) {
      const r = mk(); await handleDHLWebhook({ body } as any, r); expect(r.code).toBe(400);
    }
    expect(state.calls.length).toBe(0);
  });
  it('a normal string tracking number still reaches the lookup (unknown -> uniform 200)', async () => {
    const r = mk(); await handleDHLWebhook({ body: { trackingNumber: 'T1' } } as any, r);
    expect(r.code).toBe(200); expect(state.calls.length).toBe(1);
  });
});
