import { describe, it, expect, beforeAll } from 'vitest';
import { prisma } from '../../lib/prisma';
import { createSupplierRfq } from './supplier-rfq.service';

/**
 * Isolated integration test for productSlug -> productId resolution.
 * Runs only against a dedicated test database (DATABASE_URL).
 */
let actor = { userId: '', role: 'ADMIN' } as never;
let vendorId = '';

beforeAll(async () => {
  const admin = await prisma.user.upsert({
    where: { email: 'rfq-admin@test.local' },
    create: { email: 'rfq-admin@test.local', passwordHash: 'x', role: 'ADMIN', emailVerified: true },
    update: {},
  });
  actor = { userId: admin.id, role: 'ADMIN' } as never;
  await prisma.productCategory.upsert({
    where: { id: 'cat-boxes' },
    create: { id: 'cat-boxes', slug: 'boxes', name: 'Boxes', sortOrder: 1 },
    update: {},
  });
  await prisma.productSubcategory.upsert({
    where: { id: 'sub-mailer-boxes' },
    create: { id: 'sub-mailer-boxes', categoryId: 'cat-boxes', slug: 'mailer-boxes', name: 'Mailer Boxes', sortOrder: 1 },
    update: {},
  });
  await prisma.product.upsert({
    where: { id: 'prod-mailer-box' },
    create: { id: 'prod-mailer-box', subcategoryId: 'sub-mailer-boxes', slug: 'custom-mailer-box', name: 'Custom Mailer Box', boxType: 'mailer-box', productType: 'box', moq: 30 },
    update: {},
  });
  await prisma.material.upsert({
    where: { code: 'white-kraft' },
    create: { code: 'white-kraft', name: 'White Kraft Board', unitPrice: 0.001196, currency: 'EGP', isActive: true },
    update: {},
  });
  const user = await prisma.user.upsert({
    where: { email: 'rfq-vendor@test.local' },
    create: { email: 'rfq-vendor@test.local', passwordHash: 'x', role: 'VENDOR', emailVerified: true },
    update: {},
  });
  const vendor = await prisma.vendor.upsert({
    where: { userId: user.id },
    create: { userId: user.id, companyName: 'RFQ Test Factory', email: user.email, address: 'Test', city: 'Cairo', country: 'EG', status: 'verified', isActive: true },
    update: { status: 'verified', isActive: true },
  });
  vendorId = vendor.id;
  await prisma.vendorCapability.deleteMany({ where: { vendorId } });
  await prisma.vendorCapability.create({
    data: { vendorId, boxType: 'mailer-box', materialCode: 'white-kraft', isActive: true },
  });
});

function rfq(materialCode: string, slug = 'custom-mailer-box') {
  return createSupplierRfq(actor, {
    productSlug: slug,
    materialCode,
    quantity: 100,
    configuration: { dimensions: { length: 200, width: 150, height: 80 } },
    vendorIds: [vendorId],
  } as never);
}

describe('rfq slug resolution', () => {
  it('mailer-box + white-kraft matches', async () => {
    const created = await rfq('white-kraft');
    expect(created.productId).toBe('prod-mailer-box');
  });
  it('unknown slug refused', async () => {
    await expect(rfq('white-kraft', 'no-such-slug')).rejects.toThrow(/unknown productSlug/);
  });
  it('different material does not match', async () => {
    await expect(rfq('egyptian-white')).rejects.toThrow(/not eligible|unknown materialCode/);
  });
  it('different product does not match', async () => {
    await prisma.product.upsert({
      where: { id: 'prod-other-box' },
      create: { id: 'prod-other-box', subcategoryId: 'sub-mailer-boxes', slug: 'custom-other-box', name: 'Other Box', boxType: 'other-box', productType: 'box', moq: 30 },
      update: {},
    });
    await expect(rfq('white-kraft', 'custom-other-box')).rejects.toThrow(/not eligible/);
  });
  it('unverified vendor does not match', async () => {
    await prisma.vendor.update({ where: { id: vendorId }, data: { status: 'pending' } });
    await expect(rfq('white-kraft')).rejects.toThrow(/not eligible/);
    await prisma.vendor.update({ where: { id: vendorId }, data: { status: 'verified' } });
  });
  it('vendor without capability does not match', async () => {
    await prisma.vendorCapability.deleteMany({ where: { vendorId } });
    await expect(rfq('white-kraft')).rejects.toThrow(/not eligible/);
  });
});
