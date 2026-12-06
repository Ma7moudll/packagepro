import { beforeEach, describe, expect, it, vi } from 'vitest';

// Mission Stage 4: customer payments & deposits (4A) and the
// supplier purchase-order lifecycle (4B). Mocked-prisma unit
// style, mirroring supplier-cost-rfq.test.ts. All amounts,
// vendors and prices in this file are fixtures.
//
// Boundaries these legs guard:
// - money is recorded ONLY by an admin, as confirmed collections
//   in an append-only ledger; references and provider
//   transaction ids can never be recorded twice; receipts can
//   never exceed the amount due; deposit terms are per-order
//   and freeze once money moves;
// - a purchase order is prepared as a DRAFT and is sent to the
//   vendor only when the order's required deposit is satisfied;
//   its cost is the Stage-3 engine's approved-tier cost,
//   snapshotted at creation (never a percentage, never re-read);
// - a vendor confirms/rejects only its own PO; rejection
//   requires a reason and lands on the PO; reassignment is a
//   fresh PO after a fresh engine evaluation;
// - no customer payload carries a vendor cost or a settlement.

class MockDecimal {
  v: number;
  constructor(value: unknown) {
    this.v = value instanceof MockDecimal ? value.v : Number(value ?? 0);
  }
  plus(other: unknown) {
    return new MockDecimal(this.v + Number((other as MockDecimal)?.v ?? other));
  }
  minus(other: unknown) {
    return new MockDecimal(this.v - Number((other as MockDecimal)?.v ?? other));
  }
  times(other: unknown) {
    return new MockDecimal(this.v * Number((other as MockDecimal)?.v ?? other));
  }
  comparedTo(other: unknown) {
    const d = this.v - Number((other as MockDecimal)?.v ?? other);
    return d < 0 ? -1 : d > 0 ? 1 : 0;
  }
  toFixed(dp: number) {
    return this.v.toFixed(dp);
  }
  toString() {
    return String(this.v);
  }
  toNumber() {
    return this.v;
  }
}

const AUDIT_ACTIONS = [
  'PAYMENT_CONFIRMED',
  'QUOTE_ACCEPTED',
  'ORDER_CREATED_FROM_QUOTE',
  'ORDER_PAYMENT_TERMS_SET',
  'ORDER_PAYMENT_RECORDED',
  'ORDER_PAYMENT_REVERSED',
  'ORDER_PAYMENT_REFUND_RECORDED',
  'PO_CREATED',
  'PO_SENT_TO_VENDOR',
  'PO_CONFIRMED',
  'PO_REJECTED',
  'PO_CANCELLED',
  'SUPPLIER_RFQ_CREATED',
];

vi.mock('@prisma/client', () => ({
  UserRole: { ADMIN: 'ADMIN', CUSTOMER: 'CUSTOMER', VENDOR: 'VENDOR' },
  AuditAction: Object.fromEntries(AUDIT_ACTIONS.map((a) => [a, a])),
  OrderStatus: {
    pending_review: 'pending_review',
    awaiting_approval: 'awaiting_approval',
    ready_for_routing: 'ready_for_routing',
    vendor_confirmed: 'vendor_confirmed',
    in_production: 'in_production',
    quality_check: 'quality_check',
    ready_to_ship: 'ready_to_ship',
    shipped: 'shipped',
    delivered: 'delivered',
    completed: 'completed',
    cancelled: 'cancelled',
  },
  QuoteRequestStatus: {
    REQUESTED: 'REQUESTED', IN_REVIEW: 'IN_REVIEW', SOURCING: 'SOURCING',
    QUOTED: 'QUOTED', ACCEPTED: 'ACCEPTED', DECLINED: 'DECLINED', EXPIRED: 'EXPIRED',
  },
  QuoteStatus: { DRAFT: 'DRAFT', ISSUED: 'ISSUED', ACCEPTED: 'ACCEPTED', DECLINED: 'DECLINED', EXPIRED: 'EXPIRED' },
  PrismaClient: class {},
  Prisma: { Decimal: MockDecimal },
}));

vi.mock('../../types', () => ({
  UserRole: { ADMIN: 'ADMIN', CUSTOMER: 'CUSTOMER', VENDOR: 'VENDOR' },
  AuditAction: Object.fromEntries(AUDIT_ACTIONS.map((a) => [a, a])),
  OrderStatus: {
    pending_review: 'pending_review',
    awaiting_approval: 'awaiting_approval',
    ready_for_routing: 'ready_for_routing',
    vendor_confirmed: 'vendor_confirmed',
    in_production: 'in_production',
    quality_check: 'quality_check',
    ready_to_ship: 'ready_to_ship',
    shipped: 'shipped',
    delivered: 'delivered',
    completed: 'completed',
    cancelled: 'cancelled',
  },
}));

const db = vi.hoisted(() => ({
  orders: new Map<string, any>(),
  payments: new Map<string, any>(),
  terms: new Map<string, any>(),
  records: new Map<string, any>(),
  pos: new Map<string, any>(),
  handshakes: new Map<string, any>(),
  vendors: new Map<string, any>(),
  designs: new Map<string, any>(),
  approvals: new Map<string, any>(),
  audits: [] as any[],
  seq: 0,
  engineEvaluation: null as any,
  selectedVendor: null as any,
}));

vi.mock('../../lib/prisma', () => {
  const nextId = (prefix: string) => `${prefix}-${++db.seq}`;
  const stamp = () => new Date(Date.UTC(2026, 0, 1) + db.seq * 1000);
  const matches = (row: any, where: any = {}): boolean => {
    for (const [key, value] of Object.entries(where)) {
      if (value === undefined) continue;
      if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
        if ('in' in (value as any)) {
          if (!(value as any).in.includes(row[key])) return false;
          continue;
        }
        if ('notIn' in (value as any)) {
          if ((value as any).notIn.includes(row[key])) return false;
          continue;
        }
        return false;
      }
      if (row[key] !== value) return false;
    }
    return true;
  };
  const attachPO = (row: any) => {
    if (!row) return row;
    const vendor = db.vendors.get(row.vendorId);
    return {
      ...row,
      vendor: vendor ? { ...vendor, user: { id: vendor.userId, email: `${vendor.id}@vendor.test` } } : null,
      order: db.orders.get(row.orderId) ?? null,
      handshake: [...db.handshakes.values()].find((h) => h.poId === row.id) ?? null,
    };
  };
  const delegate = (
    store: Map<string, any>,
    prefix: string,
    defaults: Record<string, unknown> = {},
    attach?: (row: any) => any,
  ) => ({
    create: vi.fn(async ({ data }: any) => {
      const now = stamp();
      const row = { id: nextId(prefix), createdAt: now, updatedAt: now, ...defaults, ...data };
      store.set(row.id, row);
      return attach ? attach(row) : row;
    }),
    findUnique: vi.fn(async ({ where }: any) => {
      for (const row of store.values()) if (matches(row, where)) return attach ? attach(row) : row;
      return null;
    }),
    findUniqueOrThrow: vi.fn(async ({ where }: any) => {
      for (const row of store.values()) if (matches(row, where)) return attach ? attach(row) : row;
      throw new Error('record not found');
    }),
    findFirst: vi.fn(async ({ where, orderBy }: any = {}) => {
      const rows = [...store.values()].filter((row) => matches(row, where));
      if (orderBy?.createdAt === 'desc') rows.reverse();
      return rows[0] ?? null;
    }),
    findMany: vi.fn(async (args: any = {}) =>
      [...store.values()].filter((row) => matches(row, args.where)).map((row) => (attach ? attach(row) : row)),
    ),
    count: vi.fn(async (args: any = {}) =>
      [...store.values()].filter((row) => matches(row, args?.where)).length,
    ),
    update: vi.fn(async ({ where, data }: any) => {
      for (const row of store.values()) {
        if (matches(row, where)) {
          Object.assign(row, data, { updatedAt: stamp() });
          return attach ? attach(row) : row;
        }
      }
      throw new Error('record missing');
    }),
    updateMany: vi.fn(async ({ where, data }: any) => {
      let count = 0;
      for (const row of store.values()) {
        if (matches(row, where)) {
          Object.assign(row, data, { updatedAt: stamp() });
          count++;
        }
      }
      return { count };
    }),
    upsert: vi.fn(async ({ where, create, update }: any) => {
      for (const row of store.values()) {
        if (matches(row, where)) {
          Object.assign(row, update, { updatedAt: stamp() });
          return row;
        }
      }
      const now = stamp();
      const row = { id: nextId(prefix), createdAt: now, updatedAt: now, ...create };
      store.set(row.id, row);
      return row;
    }),
  });
  const prisma: any = {
    order: delegate(db.orders, 'ord'),
    payment: delegate(db.payments, 'pay'),
    orderPaymentTerms: delegate(db.terms, 'terms'),
    orderPaymentRecord: delegate(db.records, 'rec'),
    purchaseOrder: delegate(db.pos, 'po', { currency: 'EGP' }, attachPO),
    handshake: delegate(db.handshakes, 'hs'),
    vendor: delegate(db.vendors, 'ven'),
    design: delegate(db.designs, 'des'),
    approvalRequest: delegate(db.approvals, 'ap'),
    auditLog: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: nextId('audit'), createdAt: stamp(), ...data };
        db.audits.push(row);
        return row;
      }),
      findMany: vi.fn(async () => db.audits),
    },
    $transaction: vi.fn(async (cb: any) => cb(prisma)),
    $queryRaw: vi.fn(async () => []),
  };
  return { prisma };
});

vi.mock('../supplier-cost/supplier-cost.service', () => ({
  evaluateSupplierCosts: vi.fn(async () => db.engineEvaluation),
  selectSupplierCost: vi.fn(async () => db.engineEvaluation),
  SUPPLIER_COST_REASONS: {},
}));

vi.mock('../../services/vendor-router/router.service', () => ({
  vendorRouterService: {
    routeOrder: vi.fn(async () => ({ selectedVendor: db.selectedVendor, scores: [] })),
  },
}));

vi.mock('../orders/approval.service', () => ({
  approvalService: { verifyBytes: vi.fn(async () => undefined) },
}));

vi.mock('../orders/approval-snapshot', () => ({
  approvalContentHash: (design: any) => `hash:${design.id}`,
}));

vi.mock('../purchase-orders/po-generator', () => ({
  poGenerator: { generatePO: vi.fn(async () => Buffer.from('po-pdf')) },
}));

vi.mock('../../services/file-upload/upload.service', () => ({
  fileUploadService: { uploadFile: vi.fn(async () => ({ fileUrl: 'https://files.test/po.pdf' })) },
}));

vi.mock('../../services/email/email.service', () => ({
  emailService: { sendEmail: vi.fn(async () => undefined) },
}));

vi.mock('../settlements/settlement.service', () => ({
  settleVendorForDeliveredOrder: vi.fn(async () => undefined),
  TERMINAL_ORDER_STATUSES: ['delivered', 'completed', 'cancelled'],
}));

vi.mock('../../utils/logger', () => ({
  logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
}));

// order.service collaborators (only serializeOrder is exercised).
vi.mock('../../services/pricing-engine/pricing.service', () => ({
  pricingService: {},
}));
vi.mock('../../services/pricing-engine/calculations', () => ({
  groupShippingByProductType: () => [],
}));
vi.mock('../notifications/notifications.service', () => ({
  notificationService: { createIfUnseen: vi.fn(async () => undefined) },
}));

import {
  computeOrderPaymentFigures,
  recordOrderPayment,
  recordOrderRefund,
  reverseOrderPayment,
  setOrderPaymentTerms,
} from './order-payment.service';
import { POService } from '../purchase-orders/po.service';
import { HandshakeService } from '../handshakes/handshake.service';
import { serializeOrder } from '../orders/order.service';

const ADMIN = { userId: 'admin-1', role: 'ADMIN' as const };
const CUSTOMER_ACTOR = { userId: 'user-cust', role: 'CUSTOMER' as const };

function seedOrder(id: string, total = '20000.00') {
  db.orders.set(id, {
    id,
    orderNumber: `PP-${id}`,
    customerId: 'cust-1',
    status: 'ready_for_routing',
    subtotal: new MockDecimal(total),
    tax: new MockDecimal(0),
    shippingCost: new MockDecimal(0),
    total: new MockDecimal(total),
    currency: 'EGP',
    items: [
      {
        id: `item-${id}`,
        orderId: id,
        productType: 'box',
        quantity: 100,
        dimensions: { length: 20, width: 20, height: 20 },
        material: null,
        productId: null,
        designId: null,
        unitPrice: new MockDecimal('200.00'),
        totalPrice: new MockDecimal(total),
      },
    ],
    design: { id: `des-${id}`, orderId: id, designData: { layers: [] }, files: [] },
  });
  db.designs.set(`des-${id}`, { id: `des-${id}`, orderId: id, designData: { layers: [] }, files: [] });
  db.approvals.set(`ap-${id}`, {
    id: `ap-${id}`,
    orderId: id,
    designId: `des-${id}`,
    status: 'approved',
    contentHash: `hash:des-${id}`,
    printSnapshotUrl: 'https://files.test/print.bin',
    dielineSnapshotUrl: null,
    createdAt: new Date(Date.UTC(2026, 0, 1)),
  });
}

function seedVendor(id: string) {
  db.vendors.set(id, {
    id,
    userId: `user-${id}`,
    companyName: `Company ${id}`,
    isActive: true,
    status: 'verified',
  });
  db.selectedVendor = { id, userId: `user-${id}`, companyName: `Company ${id}` };
}

function seedEngineCost(unitCost = '50.00', totalCost = '5000.00') {
  db.engineEvaluation = {
    status: 'COST_FOUND',
    reason: 'APPROVED_TIER_MATCH',
    quantity: 100,
    currency: 'EGP',
    evaluations: [
      {
        vendorId: db.selectedVendor.id,
        companyName: 'Fixture',
        eligible: true,
        status: 'COST_FOUND',
        reason: 'APPROVED_TIER_MATCH',
        priceTierId: 'tier-1',
        unitCost,
        totalCost,
        currency: 'EGP',
        quantity: 100,
        leadTimeDays: 5,
        monthlyCapacity: null,
        validFrom: '2026-01-01T00:00:00.000Z',
        validUntil: null,
        matchedSpec: { productId: null, materialCode: null, minQuantity: 1, maxQuantity: null },
        selectionReason: 'approved tier match',
      },
    ],
    best: null,
  };
}

beforeEach(() => {
  db.orders.clear();
  db.payments.clear();
  db.terms.clear();
  db.records.clear();
  db.pos.clear();
  db.handshakes.clear();
  db.vendors.clear();
  db.designs.clear();
  db.approvals.clear();
  db.audits.length = 0;
  db.seq = 0;
  db.engineEvaluation = null;
  db.selectedVendor = null;
});

describe('4A — payments & deposits', () => {
  it('records a collection and derives figures (partial -> deposit -> paid)', async () => {
    seedOrder('o1');
    await setOrderPaymentTerms(ADMIN, 'o1', { depositRequired: '10000.00', basis: 'percent_of_total', depositPercent: '0.5' });
    let figures = await computeOrderPaymentFigures('o1');
    expect(figures.status).toBe('UNPAID');
    expect(figures.depositSatisfied).toBe(false);

    await recordOrderPayment(ADMIN, 'o1', { amount: '4000.00', method: 'bank_transfer', reference: 'BT-1' });
    figures = await computeOrderPaymentFigures('o1');
    expect(figures.received).toBe('4000.00');
    expect(figures.remaining).toBe('16000.00');
    expect(figures.status).toBe('PARTIALLY_PAID');
    expect(figures.depositSatisfied).toBe(false);

    await recordOrderPayment(ADMIN, 'o1', { amount: '6000.00', method: 'instapay', reference: 'IP-1' });
    figures = await computeOrderPaymentFigures('o1');
    expect(figures.status).toBe('DEPOSIT_PAID');
    expect(figures.depositSatisfied).toBe(true);

    await recordOrderPayment(ADMIN, 'o1', { amount: '10000.00', method: 'vodafone_cash', reference: 'VC-1' });
    figures = await computeOrderPaymentFigures('o1');
    expect(figures.status).toBe('PAID');
    expect(figures.fullyPaid).toBe(true);
    expect(figures.remaining).toBe('0.00');
    expect(db.audits.filter((a) => a.action === 'ORDER_PAYMENT_RECORDED')).toHaveLength(3);
  });

  it('deposit boundary: exactly the required amount satisfies the gate', async () => {
    seedOrder('o1');
    await setOrderPaymentTerms(ADMIN, 'o1', { depositRequired: '10000.00', basis: 'fixed_amount' });
    await recordOrderPayment(ADMIN, 'o1', { amount: '9999.99', method: 'bank_transfer', reference: 'BT-1' });
    expect((await computeOrderPaymentFigures('o1')).depositSatisfied).toBe(false);
    await recordOrderPayment(ADMIN, 'o1', { amount: '0.01', method: 'bank_transfer', reference: 'BT-2' });
    expect((await computeOrderPaymentFigures('o1')).depositSatisfied).toBe(true);
  });

  it('rejects overpayment outright (no silent exception path)', async () => {
    seedOrder('o1');
    await expect(
      recordOrderPayment(ADMIN, 'o1', { amount: '20000.01', method: 'bank_transfer', reference: 'BT-1' }),
    ).rejects.toMatchObject({ reason: 'PAYMENT_OVERPAYMENT' });
    expect(db.records.size).toBe(0);
  });

  it('rejects a duplicate payment reference and a duplicate provider transaction id', async () => {
    seedOrder('o1');
    await recordOrderPayment(ADMIN, 'o1', {
      amount: '100.00', method: 'fawry', reference: 'FW-1', providerTransactionId: 'txn-1',
    });
    await expect(
      recordOrderPayment(ADMIN, 'o1', { amount: '100.00', method: 'fawry', reference: 'FW-1' }),
    ).rejects.toMatchObject({ reason: 'PAYMENT_REFERENCE_DUPLICATE' });
    await expect(
      recordOrderPayment(ADMIN, 'o1', {
        amount: '100.00', method: 'fawry', reference: 'FW-2', providerTransactionId: 'txn-1',
      }),
    ).rejects.toMatchObject({ reason: 'PAYMENT_PROVIDER_TXN_DUPLICATE' });
    expect(db.records.size).toBe(1);
  });

  it('a customer can never record a payment or set terms', async () => {
    seedOrder('o1');
    await expect(
      recordOrderPayment(CUSTOMER_ACTOR as any, 'o1', { amount: '1.00', method: 'bank_transfer', reference: 'X-1' }),
    ).rejects.toThrow(/Only admins/);
    await expect(
      setOrderPaymentTerms(CUSTOMER_ACTOR as any, 'o1', { depositRequired: '0.00', basis: 'fixed_amount' }),
    ).rejects.toThrow(/Only admins/);
    expect(db.records.size).toBe(0);
  });

  it('terms freeze once money is recorded; other orders keep their own terms', async () => {
    seedOrder('o1');
    seedOrder('o2');
    await setOrderPaymentTerms(ADMIN, 'o1', { depositRequired: '5000.00', basis: 'fixed_amount' });
    await setOrderPaymentTerms(ADMIN, 'o2', { depositRequired: '8000.00', basis: 'fixed_amount' });
    await recordOrderPayment(ADMIN, 'o1', { amount: '100.00', method: 'bank_transfer', reference: 'BT-1' });
    await expect(
      setOrderPaymentTerms(ADMIN, 'o1', { depositRequired: '1.00', basis: 'fixed_amount' }),
    ).rejects.toMatchObject({ reason: 'PAYMENT_TERMS_FROZEN' });
    // o2's terms are untouched by anything that happened to o1.
    expect((await computeOrderPaymentFigures('o2')).depositRequired).toBe('8000.00');
    expect((await computeOrderPaymentFigures('o1')).depositRequired).toBe('5000.00');
  });

  it('reversal is a counter-row: the original is untouched and the figures unwind', async () => {
    seedOrder('o1');
    const { record } = await recordOrderPayment(ADMIN, 'o1', {
      amount: '5000.00', method: 'bank_transfer', reference: 'BT-1',
    });
    await reverseOrderPayment(ADMIN, record.id, { reason: 'wrong account credited' });
    const figures = await computeOrderPaymentFigures('o1');
    expect(figures.received).toBe('0.00');
    expect(figures.ledgerReversed).toBe('5000.00');
    expect(db.records.size).toBe(2);
    await expect(
      reverseOrderPayment(ADMIN, record.id, { reason: 'again' }),
    ).rejects.toThrow(/already been reversed/);
  });

  it('an internal refund is capped at the received amount and moves the status', async () => {
    seedOrder('o1');
    await recordOrderPayment(ADMIN, 'o1', { amount: '20000.00', method: 'bank_transfer', reference: 'BT-1' });
    await expect(
      recordOrderRefund(ADMIN, 'o1', { amount: '20000.01', method: 'bank_transfer', reference: 'RF-1' }),
    ).rejects.toThrow(/exceeds the received amount/);
    await recordOrderRefund(ADMIN, 'o1', { amount: '5000.00', method: 'bank_transfer', reference: 'RF-1' });
    let figures = await computeOrderPaymentFigures('o1');
    expect(figures.status).toBe('PARTIALLY_REFUNDED');
    expect(figures.received).toBe('15000.00');
    await recordOrderRefund(ADMIN, 'o1', { amount: '15000.00', method: 'bank_transfer', reference: 'RF-2' });
    figures = await computeOrderPaymentFigures('o1');
    expect(figures.status).toBe('REFUNDED');
  });

  it('a captured provider Payment counts as received (checkout reconciliation)', async () => {
    seedOrder('o1');
    db.payments.set('pay-1', {
      id: 'pay-1', orderId: 'o1', amount: new MockDecimal('20000.00'), currency: 'EGP', status: 'captured',
    });
    const figures = await computeOrderPaymentFigures('o1');
    expect(figures.fullyPaid).toBe(true);
    expect(figures.depositSatisfied).toBe(true);
    // ...and leaves no headroom for a duplicate manual collection.
    await expect(
      recordOrderPayment(ADMIN, 'o1', { amount: '1.00', method: 'bank_transfer', reference: 'BT-9' }),
    ).rejects.toMatchObject({ reason: 'PAYMENT_OVERPAYMENT' });
  });

  it('no terms + not fully paid = deposit gate closed (absence is not consent)', async () => {
    seedOrder('o1');
    const figures = await computeOrderPaymentFigures('o1');
    expect(figures.termsSet).toBe(false);
    expect(figures.depositSatisfied).toBe(false);
  });
});

describe('4B — purchase order lifecycle', () => {
  const poService = new POService();

  function seedRoutable(vendorId = 'v1') {
    seedOrder('o1');
    seedVendor(vendorId);
    seedEngineCost();
  }

  it('creates a DRAFT when the deposit is not satisfied — no handshake, no send', async () => {
    seedRoutable();
    const result = await poService.createPO('o1', 'ADMIN', 'admin-1');
    expect(result.count).toBe(1);
    expect(result.depositGate.satisfied).toBe(false);
    const po = [...db.pos.values()][0];
    expect(po.status).toBe('draft');
    expect(po.sentAt ?? null).toBeNull();
    expect(db.handshakes.size).toBe(0);
    // Cost: the engine figure, snapshotted — not 60% of 20000 (12000).
    expect(new MockDecimal(po.vendorCost).toFixed(2)).toBe('5000.00');
    expect(po.costTierId).toBe('tier-1');
    expect(po.costSpec.items[0].unitCost).toBe('50.00');
    expect(db.audits.some((a) => a.action === 'PO_CREATED')).toBe(true);
  });

  it('refuses creation without an approved cost (engine RFQ_REQUIRED), persisting nothing', async () => {
    seedRoutable();
    db.engineEvaluation = {
      status: 'RFQ_REQUIRED', reason: 'NO_MATCHING_TIER', quantity: 100, currency: 'EGP',
      evaluations: [{
        vendorId: 'v1', companyName: 'Fixture', eligible: true, status: 'RFQ_REQUIRED',
        reason: 'NO_MATCHING_TIER', priceTierId: null, unitCost: null, totalCost: null,
        currency: 'EGP', quantity: 100, leadTimeDays: null, monthlyCapacity: null,
        validFrom: null, validUntil: null,
        matchedSpec: { productId: null, materialCode: null, minQuantity: null, maxQuantity: null },
        selectionReason: 'no tier',
      }],
      best: null,
    };
    await expect(poService.createPO('o1', 'ADMIN', 'admin-1')).rejects.toMatchObject({
      reason: 'RFQ_REQUIRED',
    });
    expect(db.pos.size).toBe(0);
  });

  it('sends within the same call once the deposit is satisfied', async () => {
    seedRoutable();
    await setOrderPaymentTerms(ADMIN, 'o1', { depositRequired: '10000.00', basis: 'fixed_amount' });
    await recordOrderPayment(ADMIN, 'o1', { amount: '10000.00', method: 'bank_transfer', reference: 'BT-1' });
    const result = await poService.createPO('o1', 'ADMIN', 'admin-1');
    const po = [...db.pos.values()][0];
    expect(result.depositGate.satisfied).toBe(true);
    expect(po.status).toBe('pending');
    expect(po.sentAt).toBeTruthy();
    expect(db.handshakes.size).toBe(1);
    expect(db.audits.some((a) => a.action === 'PO_SENT_TO_VENDOR')).toBe(true);
  });

  it('sendPO refuses before the deposit, then sends after it', async () => {
    seedRoutable();
    await poService.createPO('o1', 'ADMIN', 'admin-1');
    const po = [...db.pos.values()][0];
    await expect(
      poService.sendPO(po.id, { userId: 'admin-1', role: 'ADMIN' as const }),
    ).rejects.toMatchObject({ reason: 'DEPOSIT_NOT_SATISFIED' });
    expect([...db.pos.values()][0].status).toBe('draft');
    await setOrderPaymentTerms(ADMIN, 'o1', { depositRequired: '0.00', basis: 'fixed_amount' });
    const sent = await poService.sendPO(po.id, { userId: 'admin-1', role: 'ADMIN' as const });
    expect(sent.status).toBe('pending');
    expect(db.handshakes.size).toBe(1);
  });

  it('a repeat creation never duplicates the commitment (idempotent resume)', async () => {
    seedRoutable();
    await poService.createPO('o1', 'ADMIN', 'admin-1');
    // The pre-Stage-4 contract: an incomplete set is RESUMED, a
    // complete set is a 409 — never a second row for the group.
    const again = await poService.createPO('o1', 'ADMIN', 'admin-1');
    expect(again.count).toBe(1);
    expect(db.pos.size).toBe(1);
    // Once the set is sent-complete, a repeat is the legacy 409.
    await setOrderPaymentTerms(ADMIN, 'o1', { depositRequired: '0.00', basis: 'fixed_amount' });
    await poService.createPO('o1', 'ADMIN', 'admin-1');
    await expect(poService.createPO('o1', 'ADMIN', 'admin-1')).rejects.toThrow(/already exist/);
    expect(db.pos.size).toBe(1);
  });

  it('the cost snapshot is frozen: a later tier change never reaches the PO', async () => {
    seedRoutable();
    await poService.createPO('o1', 'ADMIN', 'admin-1');
    const po = [...db.pos.values()][0];
    // Simulate the tier being repriced afterwards: the engine now
    // quotes a different cost, but the PO row must not move.
    seedEngineCost('99.00', '9900.00');
    const reread = await poService.getPO(po.id, { userId: 'admin-1', role: 'ADMIN' as const });
    expect(new MockDecimal(reread.vendorCost).toFixed(2)).toBe('5000.00');
    expect(reread.costSpec.items[0].unitCost).toBe('50.00');
  });

  it('vendor confirm: only the assigned vendor, only from pending', async () => {
    seedRoutable();
    seedVendor('v2');
    await setOrderPaymentTerms(ADMIN, 'o1', { depositRequired: '0.00', basis: 'fixed_amount' });
    // Route back to v1 for creation.
    db.selectedVendor = { id: 'v1', userId: 'user-v1', companyName: 'Company v1' };
    await poService.createPO('o1', 'ADMIN', 'admin-1');
    const po = [...db.pos.values()][0];
    await expect(
      poService.confirmPO(po.id, { userId: 'user-v2', role: 'VENDOR' as const }),
    ).rejects.toThrow(/do not own/);
    const confirmed = await poService.confirmPO(po.id, { userId: 'user-v1', role: 'VENDOR' as const });
    expect(confirmed.status).toBe('confirmed');
    expect(db.audits.some((a) => a.action === 'PO_CONFIRMED')).toBe(true);
    // The vendor cannot move the agreed cost by confirming.
    expect(new MockDecimal(confirmed.vendorCost).toFixed(2)).toBe('5000.00');
  });

  it('cancel is a documented admin action with a reason', async () => {
    seedRoutable();
    await poService.createPO('o1', 'ADMIN', 'admin-1');
    const po = [...db.pos.values()][0];
    await expect(
      poService.cancelPO(po.id, { userId: 'admin-1', role: 'ADMIN' as const }, '  '),
    ).rejects.toThrow(/requires a reason/);
    const cancelled = await poService.cancelPO(
      po.id, { userId: 'admin-1', role: 'ADMIN' as const }, 'customer withdrew',
    );
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.cancellationReason).toBe('customer withdrew');
    expect(db.audits.some((a) => a.action === 'PO_CANCELLED')).toBe(true);
  });
});

describe('4B — handshake confirmation path', () => {
  const handshakes = new HandshakeService();

  function seedSentPO() {
    seedOrder('o1');
    seedVendor('v1');
    db.pos.set('po-1', {
      id: 'po-1', orderId: 'o1', vendorId: 'v1', poNumber: 'PO-2026-TEST', status: 'pending',
      vendorCost: new MockDecimal('5000.00'), currency: 'EGP', productType: 'box',
    });
    db.handshakes.set('hs-1', {
      id: 'hs-1', poId: 'po-1', vendorId: 'v1', status: 'pending',
      expiresAt: new Date(Date.UTC(2027, 0, 1)),
    });
  }

  it('rejection requires a reason and lands on the PO', async () => {
    seedSentPO();
    await expect(handshakes.rejectHandshake('hs-1', undefined, 'user-v1')).rejects.toMatchObject({
      reason: 'PO_REJECTION_REASON_REQUIRED',
    });
    await handshakes.rejectHandshake('hs-1', 'capacity full this month', 'user-v1');
    const po = db.pos.get('po-1');
    expect(po.status).toBe('rejected');
    expect(po.rejectionReason).toBe('capacity full this month');
    expect(db.audits.some((a) => a.action === 'PO_REJECTED')).toBe(true);
  });

  it('a cancelled PO can no longer be confirmed through its handshake', async () => {
    seedSentPO();
    db.pos.get('po-1').status = 'cancelled';
    await expect(handshakes.acceptHandshake('hs-1', 'user-v1')).rejects.toThrow(/can no longer be confirmed/);
  });

  it('reassignment after rejection creates a FRESH PO via a fresh evaluation', async () => {
    seedSentPO();
    await handshakes.rejectHandshake('hs-1', 'cannot produce', 'user-v1');
    const poService = new POService();
    seedEngineCost('55.00', '5500.00');
    db.selectedVendor = { id: 'v1', userId: 'user-v1', companyName: 'Company v1' };
    const result = await poService.createPO('o1', 'ADMIN', 'admin-1');
    const fresh = [...db.pos.values()].find((p) => p.id !== 'po-1');
    expect(fresh).toBeTruthy();
    expect(new MockDecimal(fresh.vendorCost).toFixed(2)).toBe('5500.00');
    expect(db.pos.get('po-1').status).toBe('rejected');
    expect(result.count).toBe(1);
  });
});

describe('security — customer payload scan', () => {
  it('serializeOrder for the holder carries no vendor cost and no settlements', () => {
    const order: any = {
      id: 'o1',
      orderNumber: 'PP-o1',
      status: 'ready_for_routing',
      total: new MockDecimal('20000.00'),
      currency: 'EGP',
      payment: null,
      shipment: null,
      approvalRequests: [],
      purchaseOrders: [
        {
          id: 'po-1', poNumber: 'PO-1', status: 'pending', productType: 'box',
          vendorCost: new MockDecimal('5000.00'), vendor: { id: 'v1', taxId: 'SECRET' },
        },
      ],
      settlements: [{ id: 's1', vendorId: 'v1', amount: new MockDecimal('5000.00') }],
    };
    const view = serializeOrder(order, 'owner');
    const json = JSON.stringify(view);
    expect(json).not.toContain('5000');
    expect(json).not.toContain('vendorCost');
    expect(json).not.toContain('SECRET');
    expect(view.purchaseOrders[0]).toEqual({
      id: 'po-1', poNumber: 'PO-1', status: 'pending', productType: 'box',
    });
    // Admin keeps the raw rows.
    const adminView = serializeOrder(order, 'admin');
    expect(JSON.stringify(adminView)).toContain('vendorCost');
  });
});
