import { describe, it, expect, beforeAll } from 'vitest';
import { prisma } from '../../lib/prisma';
import { createSupplierRfq, respondToSupplierRfq, decideSupplierRfqResponse } from './supplier-rfq.service';

let adminId = '';
let vendorUserId = '';
let vendorId = '';
let rfqId = '';
const validUntil = new Date(Date.now() + 7 * 86400000).toISOString();

beforeAll(async () => {
  const admin = await prisma.user.findUniqueOrThrow({ where: { email: 'rfq-admin@test.local' } });
  adminId = admin.id;
  const vendorUser = await prisma.user.findUniqueOrThrow({ where: { email: 'rfq-vendor@test.local' } });
  vendorUserId = vendorUser.id;
  const vendor = await prisma.vendor.findUniqueOrThrow({ where: { userId: vendorUser.id } });
  vendorId = vendor.id;
  await prisma.vendor.update({ where: { id: vendorId }, data: { status: 'verified', isActive: true } });
  await prisma.vendorCapability.deleteMany({ where: { vendorId } });
  await prisma.vendorCapability.create({ data: { vendorId, boxType: 'mailer-box', materialCode: 'white-kraft', isActive: true } });
  const created = await createSupplierRfq({ userId: adminId, role: 'ADMIN' } as never, {
    productSlug: 'custom-mailer-box', materialCode: 'white-kraft', quantity: 100,
    configuration: { dimensions: { length: 265, width: 195, height: 60 } }, vendorIds: [vendorId],
  } as never);
  rfqId = created.id;
});

describe('rfq response behavior', () => {
  it('duplicate respond updates same record', async () => {
    await respondToSupplierRfq(vendorUserId, rfqId, { unitCost: 10, currency: 'EGP', leadTimeDays: 7, validUntil });
    await respondToSupplierRfq(vendorUserId, rfqId, { unitCost: 11, currency: 'EGP', leadTimeDays: 6, validUntil });
    const responses = await prisma.supplierRfqResponse.findMany({ where: { rfqId } });
    expect(responses).toHaveLength(1);
    expect(Number(responses[0].unitCost)).toBe(11);
  });
  it('approved response cannot be edited', async () => {
    const response = await prisma.supplierRfqResponse.findFirstOrThrow({ where: { rfqId } });
    await decideSupplierRfqResponse({ userId: adminId, role: 'ADMIN' } as never, rfqId, response.id, 'approve');
    await expect(
      respondToSupplierRfq(vendorUserId, rfqId, { unitCost: 99, currency: 'EGP', leadTimeDays: 1, validUntil }),
    ).rejects.toThrow();
    const after = await prisma.supplierRfqResponse.findUniqueOrThrow({ where: { id: response.id } });
    expect(Number(after.unitCost)).toBe(11);
  });
});
