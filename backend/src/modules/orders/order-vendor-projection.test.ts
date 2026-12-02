import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';

// Vendor projection + prepress owner/admin gate (faked Prisma: proves projection and decision logic, NOT real
// query shapes or HTTP). Policy: vendor: shipping recipient yes; customer totals, account email, shipping
// email, item config, other vendors' PO costs, design files and proofs no; pre-press owner or Admin only.
import { store } from './order-vendor-projection.mocks';
vi.mock('../../lib/prisma', async () => (await import('./order-vendor-projection.mocks')).prismaMock());
vi.mock('../notifications/notifications.service', () => ({ notificationService: {} }));
vi.mock('../../services/pricing-engine/pricing.service', () => ({ pricingService: {} }));
vi.mock('../../services/pricing-engine/calculations', () => ({ groupShippingByProductType: () => ({}) }));
vi.mock('../../utils/production-specification', () => ({ assertSpecificationPriced: () => {} }));
vi.mock('../../services/file-upload/upload.service', () => ({ fileUploadService: {} }));
vi.mock('../../services/email/email.service', () => ({ emailService: {} }));
vi.mock('../../services/vendor-router/router.service', () => ({ vendorRouterService: {} }));
vi.mock('../handshakes/handshake.service', () => ({ handshakeService: {} }));
vi.mock('../settlements/settlement.service', () => ({ settleVendorForDeliveredOrder: async () => {} }));
vi.mock('./approval.service', () => ({ approvalService: {} }));
vi.mock('../purchase-orders/po-generator', () => ({ poGenerator: {} }));

import { orderService, serializeOrderForVendor } from './order.service';
import { projectPOForVendor } from '../purchase-orders/po-vendor-view';

const SECRET = ['SECRET-CUST-EMAIL', 'SECRET-SHIP-EMAIL', 'SECRET-OTHER-VENDOR-COST', 'SECRET-DESIGN-FILE', 'SECRET-TOTAL', 'SECRET-BANK', 'SECRET-UNITPRICE', 'SECRET-CONFIG'];
const mkOrder = () => ({
  id: 'o1', orderNumber: 'N1', status: 'confirmed', currency: 'EGP', createdAt: 'c', updatedAt: 'u',
  subtotal: 'SECRET-TOTAL', tax: 'SECRET-TOTAL', total: 'SECRET-TOTAL', shippingCost: 'SECRET-TOTAL',
  shippingName: 'Recipient', shippingPhone: '010', shippingEmail: 'SECRET-SHIP-EMAIL',
  shippingAddress: { street: 's', city: 'c', email: 'SECRET-SHIP-EMAIL' },
  metadata: { x: 'SECRET-BANK' },
  customer: { user: { id: 'cust', email: 'SECRET-CUST-EMAIL', firstName: 'F' } },
  payment: { metadata: { providerRef: 'SECRET-BANK' } }, settlements: [{ amount: 'SECRET-OTHER-VENDOR-COST' }], reviews: [{ comment: 'x' }],
  approvalRequests: [{ id: 'r' }],
  design: { files: [{ fileUrl: 'SECRET-DESIGN-FILE' }] },
  items: [{ id: 'i1', productType: 'box', quantity: 5, dimensions: { l: 1 }, material: 'm', unitPrice: 'SECRET-UNITPRICE', totalPrice: 'SECRET-UNITPRICE', config: 'SECRET-CONFIG' }],
  shipment: { dhlTrackingNumber: 'TRK' },
  purchaseOrders: [
    { id: 'po1', poNumber: 'P1', status: 'pending', vendorCost: '100', currency: 'EGP', printFileUrl: 'own.pdf', vendor: { userId: 'vendorA' } },
    { id: 'po2', poNumber: 'P2', status: 'pending', vendorCost: 'SECRET-OTHER-VENDOR-COST', currency: 'EGP', vendor: { userId: 'vendorB' } },
  ],
});
const leaks = (o: any) => SECRET.filter((s) => JSON.stringify(o).includes(s));

describe('serializeOrderForVendor', () => {
  it('keeps shipping recipient, own PO cost and files; leaks nothing else', () => {
    const v: any = serializeOrderForVendor(mkOrder(), 'vendorA');
    expect(v.shippingName).toBe('Recipient');
    expect(v.shippingPhone).toBe('010');
    expect(v.shippingAddress.city).toBe('c');
    expect(v.purchaseOrders.length).toBe(1);
    expect(v.purchaseOrders[0].vendorCost).toBe('100');
    expect(v.purchaseOrders[0].printFileUrl).toBe('own.pdf');
    expect(v.items[0].quantity).toBe(5);
    expect(leaks(v).join()).toBe('');
  });
  it('a vendor with no own PO sees no purchase orders (never another vendor\'s)', () => {
    const v: any = serializeOrderForVendor(mkOrder(), 'vendorZ');
    expect(v.purchaseOrders.length).toBe(0);
    expect(leaks(v).join()).toBe('');
  });
});
describe('getOrder', () => {
  beforeEach(() => {
    store.order = mkOrder();
    store.users = { vendorA: { id: 'vendorA', role: 'VENDOR' }, cust: { id: 'cust', role: 'CUSTOMER' }, admin: { id: 'admin', role: 'ADMIN' }, other: { id: 'other', role: 'CUSTOMER' } };
  });
  it('vendor branch returns the projection (no leaks)', async () => {
    const v = await orderService.getOrder('o1', 'vendorA');
    expect(leaks(v).join()).toBe('');
  });
  it('owner and ADMIN still get the full view (positive control)', async () => {
    expect(JSON.stringify(await orderService.getOrder('o1', 'cust')).includes('SECRET-TOTAL')).toBe(true);
    expect(JSON.stringify(await orderService.getOrder('o1', 'admin')).includes('SECRET-OTHER-VENDOR-COST')).toBe(true);
  });
  it('another customer is refused', async () => {
    await expect(orderService.getOrder('o1', 'other')).rejects.toMatchObject({ statusCode: 404 });
  });
});
describe('projectPOForVendor', () => {
  it('own PO + files kept; order reduced to allowlist; no design files, totals or emails', () => {
    const o: any = mkOrder();
    const v: any = projectPOForVendor({ id: 'po1', vendorCost: '100', printFileUrl: 'own.pdf', vendorId: 'x', order: { ...o, items: o.items } });
    expect(v.vendorCost).toBe('100');
    expect(v.printFileUrl).toBe('own.pdf');
    expect(v.order.shippingName).toBe('Recipient');
    expect(v.order.items[0].quantity).toBe(5);
    expect(leaks(v).join()).toBe('');
  });
});
describe('getPO wiring (source pin only)', () => {
  it('vendor branch returns the projection', () => {
    const src = fs.readFileSync(path.join(__dirname, '../purchase-orders/po.service.ts'), 'utf8');
    expect(src.includes('return projectPOForVendor(po);')).toBe(true);
  });
});
describe('assertOrderOwnerOrAdmin (pre-press gate)', () => {
  beforeEach(() => {
    store.order = { id: 'o1', customer: { userId: 'cust' } };
    store.users = { vendorA: { id: 'vendorA', role: 'VENDOR' }, cust: { id: 'cust', role: 'CUSTOMER' }, admin: { id: 'admin', role: 'ADMIN' }, other: { id: 'other', role: 'CUSTOMER' } };
  });
  it('owner and ADMIN pass', async () => {
    await orderService.assertOrderOwnerOrAdmin('o1', 'cust');
    await orderService.assertOrderOwnerOrAdmin('o1', 'admin');
  });
  it('vendor, other customer, unknown user and missing order all get the same 404', async () => {
    for (const who of ['vendorA', 'other', 'ghost']) await expect(orderService.assertOrderOwnerOrAdmin('o1', who)).rejects.toMatchObject({ statusCode: 404 });
    store.order = null;
    await expect(orderService.assertOrderOwnerOrAdmin('nope', 'cust')).rejects.toMatchObject({ statusCode: 404 });
  });
  it('controller wiring (source pin only): prepress uses the owner/admin gate, not getOrder', () => {
    const src = fs.readFileSync(path.join(__dirname, '../prepress/prepress.controller.ts'), 'utf8');
    expect(src.includes('assertOrderOwnerOrAdmin(orderId, user.userId)')).toBe(true);
    expect(src.includes('orderService.getOrder(')).toBe(false);
  });
});
