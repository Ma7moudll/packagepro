import { describe, expect, it, vi } from 'vitest';

// Phase A (F1): POST /orders' createOrderSchema silently
// stripped seven item fields (productId, variantId, sku,
// config, designId, templateId, sessionId) and the order-level
// language that CreateOrderData has always accepted and the
// cart + checkout paths have always retained. These legs pin
// the schema boundary: the seven fields reach the service
// (the persistence boundary), invalid values are refused at
// parse, and internal financial fields can never be smuggled
// through — Zod's strip posture removes them before the
// service ever sees the body.
const captured = vi.hoisted(() => ({ calls: [] as any[] }));

vi.mock('../../lib/prisma', () => ({
  prisma: {
    customer: {
      findUnique: vi.fn(async ({ where }: any) =>
        where.userId === 'user-a' ? { id: 'cust-a', userId: 'user-a' } : null,
      ),
    },
  },
}));

vi.mock('../../middleware/auth.middleware', () => ({
  authenticate: vi.fn(async (request: any) => {
    request.user = { userId: 'user-a', role: 'CUSTOMER' };
  }),
}));

vi.mock('./order.service', () => ({
  orderService: {
    createOrder: vi.fn(async (data: any) => {
      captured.calls.push(data);
      return { id: 'order-1', orderNumber: 'PP-TEST-1', ...data };
    }),
  },
}));

import { OrderController, createOrderSchema } from './order.controller';

const ADDRESS = {
  name: 'A Customer',
  phone: '+201000000000',
  street: '1 Test Street',
  city: 'Cairo',
  postalCode: '11511',
  country: 'EG',
};

function itemWith(field: string, value: unknown) {
  return {
    productType: 'box',
    quantity: 10,
    dimensions: { length: 10, width: 8, height: 5, unit: 'cm' },
    [field]: value,
  };
}

function bodyWith(field: string, value: unknown) {
  return { items: [itemWith(field, value)], shippingAddress: ADDRESS };
}

async function post(body: unknown) {
  captured.calls = [];
  const controller = new OrderController();
  const request: any = { body, user: undefined };
  const reply: any = {
    statusCode: 0,
    payload: null as any,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    send(payload: any) {
      this.payload = payload;
      return this;
    },
  };
  await controller.createOrder(request, reply);
  return reply;
}

const FIELD_VALUES: Record<string, unknown> = {
  productId: 'prod-1',
  variantId: 'var-1',
  sku: 'SKU-MAIL-001',
  config: { printCoverage: 'both', finish: 'matte' },
  designId: 'design-a',
  templateId: 'tmpl-1',
  sessionId: 'sess-a',
};

describe('Phase A — F1 createOrderSchema field retention', () => {
  for (const [field, value] of Object.entries(FIELD_VALUES)) {
    it(`retains ${field}: it reaches the service unchanged`, async () => {
      const reply = await post(bodyWith(field, value));
      expect(reply.statusCode).toBe(201);
      expect(captured.calls).toHaveLength(1);
      expect(captured.calls[0].items[0][field]).toEqual(value);
    });
  }

  it('retains the order-level language', async () => {
    const reply = await post({ items: [itemWith('productId', 'prod-1')], shippingAddress: ADDRESS, language: 'ar' });
    expect(reply.statusCode).toBe(201);
    expect(captured.calls[0].language).toBe('ar');
  });

  it('refuses invalid values at the boundary (wrong types, empty ids, unknown language)', () => {
    expect(() => createOrderSchema.parse(bodyWith('productId', 123))).toThrow();
    expect(() => createOrderSchema.parse(bodyWith('designId', ''))).toThrow();
    expect(() => createOrderSchema.parse(bodyWith('sessionId', ''))).toThrow();
    expect(() => createOrderSchema.parse(bodyWith('config', 'not-an-object'))).toThrow();
    expect(() => createOrderSchema.parse(bodyWith('config', [1, 2]))).toThrow();
    expect(() =>
      createOrderSchema.parse({ items: [itemWith('productId', 'prod-1')], shippingAddress: ADDRESS, language: 'fr' }),
    ).toThrow();
  });

  it('never lets internal financial or approval fields reach the service', async () => {
    const smuggledItem = {
      ...itemWith('productId', 'prod-1'),
      unitPrice: 0.01,
      totalPrice: 0.1,
      vendorCost: 0.01,
      supplierCost: 0.01,
      marginRate: 0,
      margin: 0,
      approvedPrice: 0.01,
      costTierId: 'tier-x',
      orderId: 'order-forged',
      ownerId: 'user-b',
    };
    const reply = await post({
      items: [smuggledItem],
      shippingAddress: ADDRESS,
      total: 0.1,
      subtotal: 0.1,
      currency: 'USD',
      status: 'confirmed',
    });
    expect(reply.statusCode).toBe(201);
    const sent = captured.calls[0];
    const allowedItemKeys = new Set([
      'productType',
      'quantity',
      'dimensions',
      'materialCode',
      'color',
      'finish',
      'productId',
      'variantId',
      'sku',
      'config',
      'designId',
      'templateId',
      'sessionId',
    ]);
    for (const key of Object.keys(sent.items[0])) {
      expect(allowedItemKeys.has(key), `unexpected item key reached the service: ${key}`).toBe(true);
    }
    for (const key of ['total', 'subtotal', 'currency', 'status']) {
      expect(sent).not.toHaveProperty(key);
    }
    // The customer's own identity comes from the auth context,
    // never from anything the body could carry.
    expect(sent.customerId).toBe('cust-a');
  });
});
