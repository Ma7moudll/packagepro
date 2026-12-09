import { beforeEach, describe, expect, it, vi } from 'vitest';

// Mission Stage 4.1 — payment terms on the quote: authored at
// composition, frozen at issue, seen by the customer before
// acceptance, transferred at acceptance, and frozen permanently
// on the resulting order (D5 as modified). Mocked-prisma unit
// style mirroring quote-acceptance-order.test.ts: $transaction
// snapshots and restores state on a throw, so the atomicity leg
// is real. All figures here are fixtures, not business data.
//
// NOTE (sandbox): this file is UNRUN in the delivery sandbox —
// no backend node_modules exist there. The same legs run for
// real in the Stage 4.1 stub harness (rig/run.mjs in the stage
// bundle), which exercises the REAL services.
const db = vi.hoisted(() => ({
  requests: {} as Record<string, any>,
  quotes: [] as any[],
  orders: [] as any[],
  snapshots: [] as any[],
  terms: [] as any[],
  records: [] as any[],
  customers: {} as Record<string, any>,
  users: {} as Record<string, any>,
  audits: [] as any[],
  seq: 0,
  clock: 0,
  failTermsCreate: false,
}));

vi.mock('../../lib/prisma', () => {
  const nextId = (prefix: string) => `${prefix}-${++db.seq}`;
  const stamp = () => new Date(Date.UTC(2026, 0, 1) + ++db.clock * 1000);
  const snapshotState = () =>
    JSON.parse(
      JSON.stringify({
        requests: db.requests,
        quotes: db.quotes,
        orders: db.orders,
        snapshots: db.snapshots,
        terms: db.terms,
        records: db.records,
        customers: db.customers,
        audits: db.audits,
      }),
    );
  const restoreState = (s: any) => {
    db.requests = s.requests;
    db.quotes = s.quotes;
    db.orders = s.orders;
    db.snapshots = s.snapshots;
    db.terms = s.terms;
    db.records = s.records;
    db.customers = s.customers;
    db.audits = s.audits;
  };
  const revive = (rows: any[]) =>
    rows.map((row) => ({
      ...row,
      validUntil: row.validUntil ? new Date(row.validUntil) : row.validUntil,
      createdAt: row.createdAt ? new Date(row.createdAt) : row.createdAt,
      updatedAt: row.updatedAt ? new Date(row.updatedAt) : row.updatedAt,
      issuedAt: row.issuedAt ? new Date(row.issuedAt) : row.issuedAt,
      respondedAt: row.respondedAt ? new Date(row.respondedAt) : row.respondedAt,
    }));
  const tx: any = {
    quoteRequest: {
      create: vi.fn(async ({ data }: any) => {
        const now = stamp();
        const row = { id: nextId('qr'), createdAt: now, updatedAt: now, ...data };
        db.requests[row.id] = row;
        return row;
      }),
      findUnique: vi.fn(async ({ where }: any) => db.requests[where.id] ?? null),
      findMany: vi.fn(async () => Object.values(db.requests)),
      count: vi.fn(async () => Object.keys(db.requests).length),
      update: vi.fn(async ({ where, data }: any) => {
        const row = db.requests[where.id];
        Object.assign(row, data, { updatedAt: stamp() });
        return row;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        const row = db.requests[where.id];
        if (!row || (where.status && row.status !== where.status)) return { count: 0 };
        Object.assign(row, data, { updatedAt: stamp() });
        return { count: 1 };
      }),
    },
    quote: {
      create: vi.fn(async ({ data }: any) => {
        const now = stamp();
        const row = { id: nextId('q'), createdAt: now, updatedAt: now, ...data };
        db.quotes.push(row);
        return row;
      }),
      findMany: vi.fn(async ({ where }: any) =>
        db.quotes.filter((q) => !where?.quoteRequestId || q.quoteRequestId === where.quoteRequestId),
      ),
      update: vi.fn(async ({ where, data }: any) => {
        const row = db.quotes.find((q) => q.id === where.id);
        Object.assign(row, data, { updatedAt: stamp() });
        return row;
      }),
      delete: vi.fn(async ({ where }: any) => {
        const i = db.quotes.findIndex((q) => q.id === where.id);
        return db.quotes.splice(i, 1)[0];
      }),
    },
    customer: {
      findUnique: vi.fn(async ({ where }: any) =>
        Object.values(db.customers).find((c: any) => c.userId === where.userId) ?? null,
      ),
      upsert: vi.fn(async ({ where, create }: any) => {
        const existing = Object.values(db.customers).find((c: any) => c.userId === where.userId);
        if (existing) return existing;
        const row = { id: nextId('cust'), ...create };
        db.customers[row.id] = row;
        return row;
      }),
    },
    user: { findUnique: vi.fn(async ({ where }: any) => db.users[where.id] ?? null) },
    product: { findUnique: vi.fn(async () => null) },
    design: { findUnique: vi.fn(async () => null) },
    material: {
      // Phase B.1 fixture completion (setup only, assertions
      // unchanged): compose/issue now validate a recorded
      // material against the Material table. The delegate
      // emulates the catalogue row for the code the helper
      // below records (corrugated-kraft, active); any other
      // code reads as unknown, like the real table.
      findUnique: vi.fn(async ({ where }: any) =>
        where.code === 'corrugated-kraft'
          ? { id: 'mat-corrugated-kraft', code: 'corrugated-kraft', name: 'Corrugated Kraft', isActive: true }
          : null,
      ),
    },
    order: {
      create: vi.fn(async ({ data }: any) => {
        const now = stamp();
        const { items, ...rest } = data;
        const row = { id: nextId('ord'), createdAt: now, updatedAt: now, ...rest };
        db.orders.push(row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: any) =>
        db.orders.find((o) => (where.id ? o.id === where.id : o.quoteId === where.quoteId)) ?? null),
    },
    orderQuoteSnapshot: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: nextId('snap'), ...data };
        db.snapshots.push(row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: any) =>
        db.snapshots.find((s) => s.orderId === where.orderId) ?? null),
    },
    orderPaymentTerms: {
      create: vi.fn(async ({ data }: any) => {
        if (db.failTermsCreate) throw new Error('forced terms-create failure');
        const now = stamp();
        const row = { id: nextId('terms'), createdAt: now, updatedAt: now, ...data };
        db.terms.push(row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: any) => db.terms.find((t) => t.orderId === where.orderId) ?? null),
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const existing = db.terms.find((t) => t.orderId === where.orderId);
        if (existing) return Object.assign(existing, update, { updatedAt: stamp() });
        const now = stamp();
        const row = { id: nextId('terms'), createdAt: now, updatedAt: now, ...create };
        db.terms.push(row);
        return row;
      }),
    },
    orderPaymentRecord: {
      findMany: vi.fn(async ({ where }: any) => db.records.filter((r) => r.orderId === where.orderId)),
      findUnique: vi.fn(async () => null),
      create: vi.fn(async ({ data }: any) => {
        const row = { id: nextId('rec'), createdAt: stamp(), ...data };
        db.records.push(row);
        return row;
      }),
    },
    payment: { findUnique: vi.fn(async () => null) },
    auditLog: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: nextId('audit'), ...data };
        db.audits.push(row);
        return row;
      }),
    },
    $transaction: vi.fn(async (cb: any) => {
      const before = snapshotState();
      try {
        return await cb(tx);
      } catch (error) {
        const restored = reviveState(before);
        restoreState(restored);
        throw error;
      }
    }),
  };
  function reviveState(s: any) {
    return { ...s, quotes: revive(s.quotes), requests: Object.fromEntries(Object.entries(s.requests).map(([k, v]: any) => [k, { ...v, createdAt: new Date(v.createdAt), updatedAt: new Date(v.updatedAt) }])) };
  }
  return { prisma: tx };
});

import { Prisma } from '@prisma/client';
import {
  buildQuoteOrderSnapshot,
  composeQuote,
  computeQuoteDeposit,
  createQuoteRequest,
  getMyQuoteRequest,
  issueQuote,
  respondToQuote,
  validateComposeQuoteInput,
  validateQuotePaymentTermsInput,
} from './quote.service';
import { setOrderPaymentTerms } from '../payments/order-payment.service';

const ADMIN = 'admin-1';
const CUSTOMER = 'user-1';
const FUTURE = '2027-01-01T00:00:00.000Z';
const NOW = new Date('2026-06-01T00:00:00Z');

async function composedRequest(terms?: unknown, unitCost = 33.33) {
  const view = await createQuoteRequest(CUSTOMER, {
    productId: null,
    productSlug: 'mailer-box',
    designId: null,
    sessionId: null,
    quantity: 1,
    configuration: { product: { type: 'mailer-box' } },
    note: null,
  });
  const id = view.id;
  db.requests[id].status = 'IN_REVIEW';
  const quote = await composeQuote(ADMIN, id, {
    lineItems: [{ label: 'Board', quantity: 1, unitCost }],
    marginRate: 0,
    validUntil: FUTURE,
    ...(terms !== undefined ? { paymentTerms: terms } : {}),
    // Phase B.1 fixture update (setup only, assertions
    // unchanged): since DEC-B1-1 a draft can only issue with a
    // recorded valid material, so this pre-B.1 helper now
    // composes with one. The terms legs are unaffected: the
    // terms gate runs before the material gate in issueQuote,
    // so the D1 terms refusal still fires first where a leg
    // pins it.
    materialCode: 'corrugated-kraft',
  });
  return { requestId: id, quote };
}

beforeEach(() => {
  db.requests = {};
  db.quotes = [];
  db.orders = [];
  db.snapshots = [];
  db.terms = [];
  db.records = [];
  db.customers = {};
  db.users = { [CUSTOMER]: { id: CUSTOMER, email: 'c@example.test' } };
  db.audits = [];
  db.failTermsCreate = false;
});

describe('Stage 4.1 — terms validation + deposit computation', () => {
  it('percent terms: deposit computed exactly, half-up to 2dp, once', () => {
    const { depositRequired, depositPercent } = computeQuoteDeposit(
      { basis: 'percent_of_total', percent: 50 },
      33.33,
    );
    expect(depositRequired.toFixed(2)).toBe('16.67'); // 16.665 half-up
    expect(depositPercent?.toString()).toBe('0.5');
  });
  it('sub-cent and .005 boundary legs', () => {
    expect(computeQuoteDeposit({ basis: 'percent_of_total', percent: 50 }, 0.01).depositRequired.toFixed(2)).toBe('0.01');
    expect(computeQuoteDeposit({ basis: 'percent_of_total', percent: 25 }, 10.02).depositRequired.toFixed(2)).toBe('2.51'); // 2.505 half-up
  });
  it('full prepayment is percent_of_total at 100 (D2)', () => {
    const { depositRequired } = computeQuoteDeposit({ basis: 'percent_of_total', percent: 100 }, 250.5);
    expect(depositRequired.toFixed(2)).toBe('250.50');
  });
  it('custom terms = note PLUS a numeric basis; a note alone is rejected (D3)', () => {
    expect(validateQuotePaymentTermsInput({ basis: 'fixed_amount', fixedAmount: 10, note: 'balance on delivery' }).note).toBe('balance on delivery');
    expect(() => validateQuotePaymentTermsInput({ note: 'pay later' })).toThrow(/note alone is not payment terms/);
    expect(() => validateQuotePaymentTermsInput({})).toThrow(/basis is required/);
  });
  it('boundaries: percent 0 / >100 refused; fixed <= 0 refused; fixed > total refused', () => {
    expect(() => validateQuotePaymentTermsInput({ basis: 'percent_of_total', percent: 0 })).toThrow(/\(0, 100\]/);
    expect(() => validateQuotePaymentTermsInput({ basis: 'percent_of_total', percent: 100.5 })).toThrow(/\(0, 100\]/);
    expect(() => validateQuotePaymentTermsInput({ basis: 'fixed_amount', fixedAmount: 0 })).toThrow(/greater than 0/);
    expect(() => computeQuoteDeposit({ basis: 'fixed_amount', fixedAmount: 100.01 }, 100)).toThrow(/cannot exceed/);
    expect(computeQuoteDeposit({ basis: 'fixed_amount', fixedAmount: 100 }, 100).depositRequired.toFixed(2)).toBe('100.00');
  });
  it('compose input accepts paymentTerms and refuses unknown terms keys', () => {
    const ok = validateComposeQuoteInput({
      lineItems: [{ label: 'x', quantity: 1, unitCost: 1 }],
      marginRate: 0,
      validUntil: FUTURE,
      paymentTerms: { basis: 'percent_of_total', percent: 50 },
    });
    expect(ok.paymentTerms?.basis).toBe('percent_of_total');
    expect(ok.paymentTermsContract).toBe(true);
    expect(() =>
      validateComposeQuoteInput({
        lineItems: [{ label: 'x', quantity: 1, unitCost: 1 }],
        marginRate: 0,
        validUntil: FUTURE,
        paymentTerms: { basis: 'percent_of_total', percent: 50, bogus: 1 },
      }),
    ).toThrow(/field not accepted/);
  });
});

describe('Stage 4.1 — issue gate, customer view, transfer, freeze', () => {
  it('issue without terms is REFUSED (D1) for a draft composed under the 4.1 contract; the draft stays a draft', async () => {
    const { requestId, quote } = await composedRequest(null);
    await expect(issueQuote(ADMIN, requestId, quote.id, NOW)).rejects.toMatchObject({
      reason: 'QUOTE_PAYMENT_TERMS_REQUIRED',
    });
    expect(db.quotes[0].status).toBe('DRAFT');
    expect(db.requests[requestId].status).toBe('IN_REVIEW');
  });
  it('the customer sees the terms before acceptance; the author audit names the composing admin (D7)', async () => {
    const { requestId, quote } = await composedRequest({ basis: 'percent_of_total', percent: 50 });
    await issueQuote(ADMIN, requestId, quote.id, NOW);
    const view = await getMyQuoteRequest(CUSTOMER, requestId, NOW);
    expect(view.quote?.paymentTerms).toMatchObject({ depositBasis: 'percent_of_total', depositRequired: 16.67 });
    const composed = db.audits.find((a) => a.action === 'QUOTE_COMPOSED');
    expect(composed.details.new.paymentTerms.termsAuthorId).toBe(ADMIN);
    expect(JSON.stringify(view)).not.toContain('unitCost');
  });
  it('acceptance transfers the stored terms exactly + snapshot paymentTerms; terms then frozen even at net zero (D5 modified)', async () => {
    const { requestId, quote } = await composedRequest({ basis: 'percent_of_total', percent: 50, note: 'balance on delivery' });
    await issueQuote(ADMIN, requestId, quote.id, NOW);
    const accepted = await respondToQuote(CUSTOMER, requestId, 'accept', NOW);
    const orderId = accepted.order!.id;
    expect(db.terms).toHaveLength(1);
    expect(db.terms[0]).toMatchObject({ orderId, depositBasis: 'percent_of_total', setById: ADMIN });
    expect(new Prisma.Decimal(String(db.terms[0].depositRequired)).toFixed(2)).toBe('16.67');
    expect(db.snapshots[0].snapshot.paymentTerms).toMatchObject({ depositBasis: 'percent_of_total', note: 'balance on delivery' });
    await expect(
      setOrderPaymentTerms({ userId: 'admin-2', role: 'ADMIN' as any }, orderId, { depositRequired: 1, basis: 'fixed_amount' }),
    ).rejects.toMatchObject({ reason: 'PAYMENT_TERMS_AGREEMENT_FROZEN' });
    expect(db.audits.some((a) => a.action === 'ORDER_PAYMENT_TERMS_EDIT_REJECTED' && a.success === false)).toBe(true);
    expect(new Prisma.Decimal(String(db.terms[0].depositRequired)).toFixed(2)).toBe('16.67');
  });
  it('a legacy issued quote (no terms) accepts with NO terms row and an identical snapshot shape otherwise', async () => {
    const { requestId, quote } = await composedRequest(undefined);
    // Simulate the pre-4.1 issued state directly (the issue gate
    // did not exist when this quote was issued).
    db.quotes[0].status = 'ISSUED';
    db.quotes[0].issuedAt = NOW;
    db.requests[requestId].status = 'QUOTED';
    const accepted = await respondToQuote(CUSTOMER, requestId, 'accept', NOW);
    expect(accepted.order).toBeTruthy();
    expect(db.terms).toHaveLength(0);
    expect(db.snapshots[0].snapshot.paymentTerms).toBeNull();
  });
  it('atomicity: a failure at terms creation rolls back the whole acceptance', async () => {
    const { requestId, quote } = await composedRequest({ basis: 'fixed_amount', fixedAmount: 10 });
    await issueQuote(ADMIN, requestId, quote.id, NOW);
    db.failTermsCreate = true;
    await expect(respondToQuote(CUSTOMER, requestId, 'accept', NOW)).rejects.toThrow(/forced terms-create failure/);
    expect(db.orders).toHaveLength(0);
    expect(db.terms).toHaveLength(0);
    expect(db.snapshots).toHaveLength(0);
    expect(db.requests[requestId].status).toBe('QUOTED');
  });
  it('closure: a draft composed with NO paymentTerms key (old cached client) is REFUSED at issue', async () => {
    const { requestId, quote } = await composedRequest(undefined);
    expect(db.quotes[0].paymentTermsContractVersion ?? null).toBeNull();
    await expect(issueQuote(ADMIN, requestId, quote.id, NOW)).rejects.toMatchObject({
      reason: 'QUOTE_PAYMENT_TERMS_REQUIRED',
    });
    expect(db.quotes[0].status).toBe('DRAFT');
    expect(db.requests[requestId].status).toBe('IN_REVIEW');
  });
  it('closure: a draft whose stored terms were stripped at the data layer is REFUSED at issue', async () => {
    const { requestId, quote } = await composedRequest({ basis: 'percent_of_total', percent: 50 });
    Object.assign(db.quotes[0], {
      depositRequired: null, depositBasis: null, depositPercent: null,
      paymentTermsNote: null, paymentTermsSetById: null, paymentTermsContractVersion: null,
    });
    await expect(issueQuote(ADMIN, requestId, quote.id, NOW)).rejects.toMatchObject({
      reason: 'QUOTE_PAYMENT_TERMS_REQUIRED',
    });
    expect(db.quotes[0].status).toBe('DRAFT');
  });
  it('closure: drafts with inconsistent stored terms are REFUSED at issue (unknown basis / zero fraction / amount inconsistent with total)', async () => {
    const corruptions: Array<(row: any) => void> = [
      (row) => { row.depositBasis = 'bogus'; },
      (row) => { row.depositPercent = new Prisma.Decimal('0'); },
      (row) => { row.depositRequired = new Prisma.Decimal('10.00'); }, // 50% of 33.33 is 16.67
      (row) => { row.depositBasis = 'fixed_amount'; }, // fixed basis still carrying the 0.5 fraction
    ];
    for (const corrupt of corruptions) {
      db.quotes = [];
      const { requestId, quote } = await composedRequest({ basis: 'percent_of_total', percent: 50 });
      corrupt(db.quotes[0]);
      await expect(issueQuote(ADMIN, requestId, quote.id, NOW)).rejects.toMatchObject({
        reason: 'QUOTE_PAYMENT_TERMS_REQUIRED',
      });
      expect(db.quotes[0].status).toBe('DRAFT');
    }
  });
  it('snapshot builder: paymentTerms is null for a term-less quote row', () => {
    const snap = buildQuoteOrderSnapshot(db.requests[Object.keys(db.requests)[0]] ?? ({ id: 'r', configuration: {}, quantity: 1 } as any), ({ id: 'q', lineItems: [], subtotal: 0, marginRate: 0, marginAmount: 0, unitPrice: 0, totalPrice: 0, currency: 'EGP', issuedAt: null, validUntil: FUTURE, depositBasis: null } as any), NOW);
    expect(snap.paymentTerms).toBeNull();
  });
});
