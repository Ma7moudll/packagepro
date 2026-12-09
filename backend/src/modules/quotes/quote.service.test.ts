import { beforeEach, describe, expect, it, vi } from 'vitest';

// Batch T211m — roadmap step 2 (T205m §5.3.2): the managed-
// sourcing quote lifecycle (G1–G3, G6, G7). Mocked-prisma unit
// style, mirroring vendor-supplier.test.ts. The customers,
// products, designs, costs and margins in this file are
// fixtures, not business data. Boundaries these legs guard:
// a quote request carries no client-settable price; a supplier
// cost or margin never reaches the customer projection; a
// customer sees only their own requests. (Acceptance now also
// converts the quote into an order — Mission Stage 2, roadmap
// step 4; those legs live in quote-acceptance-order.test.ts and
// this file's mock carries the extra delegates they need.)
const auditCalls = vi.hoisted(() => [] as any[]);
const db = vi.hoisted(() => ({
  requests: {} as Record<string, any>,
  quotes: [] as any[],
  orders: [] as any[],
  snapshots: [] as any[],
  terms: [] as any[],
  customers: {} as Record<string, any>,
  users: {} as Record<string, any>,
  products: {} as Record<string, any>,
  designs: {} as Record<string, any>,
  seq: 0,
  clock: 0,
}));

vi.mock('../../lib/prisma', () => {
  const nextId = (prefix: string) => `${prefix}-${++db.seq}`;
  const stamp = () => new Date(Date.UTC(2026, 0, 1) + ++db.clock * 1000);
  const applyFindMany = (rows: any[], args: any = {}) => {
    let out = rows.slice();
    for (const [key, value] of Object.entries(args.where ?? {})) {
      if (value === undefined) continue;
      out = out.filter((row) => row[key] === value);
    }
    const orderBy = args.orderBy ? (Array.isArray(args.orderBy) ? args.orderBy : [args.orderBy]) : [];
    for (const spec of orderBy.slice().reverse()) {
      const [field, dir] = Object.entries(spec)[0] as [string, string];
      out.sort((a, b) => {
        const av = a[field] instanceof Date ? a[field].getTime() : a[field];
        const bv = b[field] instanceof Date ? b[field].getTime() : b[field];
        const cmp = av < bv ? -1 : av > bv ? 1 : 0;
        return dir === 'desc' ? -cmp : cmp;
      });
    }
    if (typeof args.skip === 'number') out = out.slice(args.skip);
    if (typeof args.take === 'number') out = out.slice(0, args.take);
    return out;
  };
  const tx = {
    quoteRequest: {
      create: vi.fn(async ({ data }: any) => {
        const now = stamp();
        const row = { id: nextId('qr'), createdAt: now, updatedAt: now, ...data };
        db.requests[row.id] = row;
        return row;
      }),
      findUnique: vi.fn(async ({ where }: any) => db.requests[where.id] ?? null),
      findMany: vi.fn(async (args: any) => applyFindMany(Object.values(db.requests), args)),
      count: vi.fn(async (args: any) => applyFindMany(Object.values(db.requests), { where: args?.where }).length),
      update: vi.fn(async ({ where, data }: any) => {
        const row = db.requests[where.id];
        if (!row) throw new Error('record missing');
        Object.assign(row, data, { updatedAt: stamp() });
        return row;
      }),
      // Mission Stage 2: the accept path's conditional transition.
      updateMany: vi.fn(async ({ where, data }: any) => {
        const row = db.requests[where.id];
        if (!row) return { count: 0 };
        if (where.status !== undefined && row.status !== where.status) return { count: 0 };
        Object.assign(row, data, { updatedAt: stamp() });
        return { count: 1 };
      }),
    },
    quote: {
      create: vi.fn(async ({ data }: any) => {
        const now = stamp();
        const row = { id: nextId('quote'), createdAt: now, updatedAt: now, issuedAt: null, respondedAt: null, ...data };
        db.quotes.push(row);
        return row;
      }),
      findMany: vi.fn(async (args: any) => applyFindMany(db.quotes, args)),
      update: vi.fn(async ({ where, data }: any) => {
        const row = db.quotes.find((r) => r.id === where.id);
        if (!row) throw new Error('record missing');
        Object.assign(row, data, { updatedAt: stamp() });
        return row;
      }),
      delete: vi.fn(async ({ where }: any) => {
        const index = db.quotes.findIndex((r) => r.id === where.id);
        if (index < 0) throw new Error('record missing');
        const [row] = db.quotes.splice(index, 1);
        return row;
      }),
    },
    customer: {
      findUnique: vi.fn(async ({ where }: any) =>
        Object.values(db.customers).find((row) => row.userId === where.userId) ?? null,
      ),
      upsert: vi.fn(async ({ where, create }: any) => {
        const found = Object.values(db.customers).find((row) => row.userId === where.userId);
        if (found) return found;
        const row = { id: nextId('cust'), ...create };
        db.customers[row.id] = row;
        return row;
      }),
    },
    // Mission Stage 2: order + snapshot delegates the accept path
    // writes through. The full Stage-2 leg set lives in
    // quote-acceptance-order.test.ts; these exist so the T211m
    // legs above keep running against the extended accept path.
    order: {
      create: vi.fn(async ({ data }: any) => {
        if (data.quoteId && db.orders.some((row) => row.quoteId === data.quoteId)) {
          throw new Error('unique constraint failed: orders.quoteId');
        }
        const { items, ...rest } = data;
        const row = { id: nextId('order'), orderNumber: rest.orderNumber, ...rest };
        db.orders.push(row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: any) =>
        db.orders.find((row) => row.quoteId === where.quoteId) ?? null,
      ),
    },
    orderQuoteSnapshot: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: nextId('snap'), ...data };
        db.snapshots.push(row);
        return row;
      }),
    },
    // Mission Stage 4.1: the accept path transfers the issued
    // terms into OrderPaymentTerms inside the transaction when
    // the quote carries them; the delegate exists so the legs
    // below keep running against that path.
    orderPaymentTerms: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: nextId('terms'), ...data };
        db.terms.push(row);
        return row;
      }),
    },
    user: {
      findUnique: vi.fn(async ({ where }: any) => db.users[where.id] ?? null),
    },
    product: {
      findUnique: vi.fn(async ({ where }: any) => db.products[where.id] ?? null),
    },
    material: {
      // Phase B.1 fixture completion (setup only, assertions
      // unchanged): compose/issue now validate a recorded
      // material against the Material table. The delegate
      // emulates the catalogue row for the code these fixtures
      // record (corrugated-kraft, active); any other code
      // reads as unknown, like the real table.
      findUnique: vi.fn(async ({ where }: any) =>
        where.code === 'corrugated-kraft'
          ? { id: 'mat-corrugated-kraft', code: 'corrugated-kraft', name: 'Corrugated Kraft', isActive: true }
          : null,
      ),
    },
    design: {
      findUnique: vi.fn(async ({ where }: any) => db.designs[where.id] ?? null),
      // Phase A fixture completion (setup only, assertions
      // unchanged): the accept path now claims the request's
      // design via tx.design.updateMany. The delegate emulates
      // the real conditional-write semantics, applying the
      // schema defaults to the sparse fixture rows
      // (lifecycleStatus DRAFT, orderId null when absent).
      updateMany: vi.fn(async ({ where, data }: any) => {
        const matches = (row: any, clause: any): boolean =>
          Object.entries(clause).every(([key, value]) => {
            if (key === 'OR') return (value as any[]).some((sub) => matches(row, sub));
            const actual =
              row[key] === undefined ? (key === 'lifecycleStatus' ? 'DRAFT' : null) : row[key];
            return actual === value;
          });
        let count = 0;
        for (const row of Object.values(db.designs)) {
          if (!matches(row, where)) continue;
          Object.assign(row, data);
          count += 1;
        }
        return { count };
      }),
    },
    auditLog: {
      create: vi.fn(async ({ data }: any) => {
        auditCalls.push([data.userId, data.action, data.resource, data.details]);
        return { id: 'audit-1' };
      }),
    },
  };
  return { prisma: { ...tx, $transaction: async (fn: any) => fn(tx) } };
});

import {
  assertRequestTransition,
  beginQuoteRequestReview,
  composeQuote,
  createQuoteRequest,
  getMyQuoteRequest,
  getQuoteRequestAdmin,
  issueQuote,
  listQuoteRequestsAdmin,
  respondToQuote,
  updateQuoteRequestNotes,
} from './quote.service';

const ADMIN = 'admin-1';
const FUTURE = new Date('2027-01-01T00:00:00Z');
const CONFIG = {
  product: { slug: 'custom-corrugated-box', type: 'box' },
  dimensions: { length: 400, width: 300, height: 200, unit: 'mm' },
  material: { code: 'corrugated-kraft', printCoverage: 'both' },
  options: { selectedMaterial: 'corrugated-kraft', selectedFinish: 'matte' },
};
const CREATE_BODY = {
  productId: 'prod-1',
  productSlug: 'custom-corrugated-box',
  designId: 'design-a',
  sessionId: 'sess-a',
  quantity: 100,
  configuration: CONFIG,
  note: 'Needed for a product launch.',
};

function seed() {
  db.requests = {};
  db.quotes = [];
  db.orders = [];
  db.snapshots = [];
  db.terms = [];
  db.customers = { 'cust-a': { id: 'cust-a', userId: 'user-a' } };
  db.users = {
    'user-a': { id: 'user-a', email: 'a@example.test', role: 'CUSTOMER' },
    'user-b': { id: 'user-b', email: 'b@example.test', role: 'CUSTOMER' },
    'admin-1': { id: 'admin-1', email: 'admin@example.test', role: 'ADMIN' },
  };
  db.products = { 'prod-1': { id: 'prod-1' } };
  db.designs = {
    'design-a': { id: 'design-a', ownerId: 'user-a', sessionId: 'sess-a' },
    'design-b': { id: 'design-b', ownerId: 'user-b', sessionId: 'sess-b' },
  };
  db.seq = 0;
  db.clock = 0;
  auditCalls.length = 0;
}

beforeEach(seed);

async function quotedRequest(validUntil: Date) {
  const created = await createQuoteRequest('user-a', structuredClone(CREATE_BODY));
  await beginQuoteRequestReview(ADMIN, created.id);
  const draft = await composeQuote(ADMIN, created.id, {
    lineItems: [
      { label: 'Board and print', quantity: 100, unitCost: 13.73 },
      { label: 'Setup sentinel', quantity: 1, unitCost: 250 },
    ],
    marginRate: 0.4173,
    validUntil,
    // Closure Round 2 fixture update (setup only, assertions
    // unchanged): since Stage 4.1 + the Verification Closure a
    // draft can only issue with valid stored payment terms, so
    // this pre-terms fixture now composes with terms.
    paymentTerms: { basis: 'percent_of_total', percent: 50 },
    // Phase B.1 fixture update (setup only, assertions
    // unchanged): since DEC-B1-1 a draft can only issue with a
    // recorded valid material, so this pre-B.1 fixture now
    // composes with one — the code its configuration names.
    materialCode: 'corrugated-kraft',
  });
  await issueQuote(ADMIN, created.id, draft.id, new Date('2026-05-01T00:00:00Z'));
  return created.id;
}

describe('G1 structured capture', () => {
  it('stores the configuration verbatim, audits once, and projects no internals', async () => {
    const view = await createQuoteRequest('user-a', structuredClone(CREATE_BODY));
    expect(view.status).toBe('REQUESTED');
    expect(view.configuration).toEqual(CONFIG);
    expect(view.quote).toBeNull();
    expect(view).not.toHaveProperty('internalNotes');
    expect(db.requests[view.id].configuration).toEqual(CONFIG);
    expect(db.requests[view.id].customerId).toBe('cust-a');
    expect(auditCalls).toHaveLength(1);
    expect(auditCalls[0][1]).toBe('QUOTE_REQUEST_CREATED');
  });

  it('refuses price-shaped keys, unknown keys and bad quantities, storing nothing', async () => {
    await expect(createQuoteRequest('user-a', { ...CREATE_BODY, unitPrice: 5 })).rejects.toThrow(/field not accepted on a quote request: unitPrice/);
    await expect(createQuoteRequest('user-a', { ...CREATE_BODY, configuration: { ...CONFIG, unitCost: 3 } })).rejects.toThrow(/configuration field not accepted: unitCost/);
    await expect(createQuoteRequest('user-a', { ...CREATE_BODY, quantity: 0 })).rejects.toThrow(/quantity must be a positive integer/);
    await expect(createQuoteRequest('user-a', { ...CREATE_BODY, quantity: 1.5 })).rejects.toThrow(/quantity must be a positive integer/);
    await expect(createQuoteRequest('user-a', { ...CREATE_BODY, configuration: [1] })).rejects.toThrow(/configuration must be an object/);
    expect(Object.keys(db.requests)).toHaveLength(0);
    expect(auditCalls).toHaveLength(0);
  });

  it('scopes reads to the holder and refuses foreign designs', async () => {
    const created = await createQuoteRequest('user-a', structuredClone(CREATE_BODY));
    await expect(getMyQuoteRequest('user-b', created.id)).rejects.toThrow(/Quote request not found/);
    await expect(createQuoteRequest('user-a', { ...CREATE_BODY, designId: 'design-b', sessionId: 'sess-b' })).rejects.toThrow(/Design not found/);
  });
});

describe('G2/G3 lifecycle and the review queue', () => {
  it('begin-review only from REQUESTED; the transition table refuses QUOTED and SOURCING writes', async () => {
    const created = await createQuoteRequest('user-a', structuredClone(CREATE_BODY));
    await expect(respondToQuote('user-a', created.id, 'accept')).rejects.toThrow(/cannot move to ACCEPTED/);
    await beginQuoteRequestReview(ADMIN, created.id);
    await expect(beginQuoteRequestReview(ADMIN, created.id)).rejects.toThrow(/cannot move to IN_REVIEW/);
    expect(() => assertRequestTransition('REQUESTED', 'QUOTED')).toThrow(/cannot move to QUOTED/);
    expect(() => assertRequestTransition('IN_REVIEW', 'SOURCING')).toThrow(/cannot move to SOURCING/);
  });

  it('the admin queue lists holders with identity, configuration and internal notes', async () => {
    const a = await createQuoteRequest('user-a', structuredClone(CREATE_BODY));
    await createQuoteRequest('user-b', { ...CREATE_BODY, designId: 'design-b', sessionId: 'sess-b', quantity: 40 });
    await updateQuoteRequestNotes(ADMIN, a.id, { internalNotes: 'queue note' });
    const { items, total } = await listQuoteRequestsAdmin(ADMIN, {});
    expect(total).toBe(2);
    const mine = items.find((item) => item.id === a.id)!;
    expect(mine.customerEmail).toBe('a@example.test');
    expect(mine.internalNotes).toBe('queue note');
    expect(mine.configuration).toEqual(CONFIG);
    const filtered = await listQuoteRequestsAdmin(ADMIN, { status: 'REQUESTED' });
    expect(filtered.total).toBe(2);
  });
});

describe('G6 composition and G7 issue/response', () => {
  it('computes the composed price exactly and replaces a draft on re-compose', async () => {
    const created = await createQuoteRequest('user-a', structuredClone(CREATE_BODY));
    await expect(
      composeQuote(ADMIN, created.id, { lineItems: [{ label: 'x', quantity: 1, unitCost: 1 }], marginRate: 0.3, validUntil: FUTURE }),
    ).rejects.toThrow(/only be composed on a request in review/);
    await beginQuoteRequestReview(ADMIN, created.id);
    const draft = await composeQuote(ADMIN, created.id, {
      lineItems: [
        { label: 'Board and print', quantity: 100, unitCost: 13.73 },
        { label: 'Setup', quantity: 1, unitCost: 250 },
      ],
      marginRate: 0.4173,
      validUntil: FUTURE,
    });
    expect(draft.subtotal).toBe(1623);
    expect(draft.marginAmount).toBe(677.28);
    expect(draft.totalPrice).toBe(2300.28);
    expect(draft.unitPrice).toBe(23);
    const draft2 = await composeQuote(ADMIN, created.id, {
      lineItems: [{ label: 'All-in', quantity: 100, unitCost: 20 }],
      marginRate: 0.25,
      validUntil: FUTURE,
    });
    expect(db.quotes).toHaveLength(1);
    expect(db.quotes[0].id).toBe(draft2.id);
    expect(draft2.totalPrice).toBe(2500);
  });

  it('the customer sees no quote before issue and only the composed figures after', async () => {
    const created = await createQuoteRequest('user-a', structuredClone(CREATE_BODY));
    await beginQuoteRequestReview(ADMIN, created.id);
    const draft = await composeQuote(ADMIN, created.id, {
      lineItems: [{ label: 'All-in', quantity: 100, unitCost: 20 }],
      marginRate: 0.25,
      validUntil: FUTURE,
      // Closure Round 2 fixture update (setup only): the draft
      // must carry valid payment terms to issue (Stage 4.1 +
      // Verification Closure).
      paymentTerms: { basis: 'percent_of_total', percent: 50 },
      // Phase B.1 fixture update (setup only): the draft must
      // also carry a recorded valid material to issue
      // (DEC-B1-1).
      materialCode: 'corrugated-kraft',
    });
    expect((await getMyQuoteRequest('user-a', created.id)).quote).toBeNull();
    await issueQuote(ADMIN, created.id, draft.id);
    const view = await getMyQuoteRequest('user-a', created.id);
    expect(view.status).toBe('QUOTED');
    expect(view.quote?.totalPrice).toBe(2500);
    // The key set is still asserted EXACTLY; 'paymentTerms' is
    // the additive Stage-4.1 key the customer view has carried
    // since Stage 4.1 (null for a term-less legacy quote) — the
    // expectation predated it and is aligned here, not loosened.
    expect(Object.keys(view.quote!).sort()).toEqual(
      ['currency', 'id', 'issuedAt', 'paymentTerms', 'respondedAt', 'status', 'totalPrice', 'unitPrice', 'validUntil'],
    );
  });

  it('the customer projection of a quoted request contains no cost or margin trace', async () => {
    const id = await quotedRequest(FUTURE);
    await updateQuoteRequestNotes(ADMIN, id, { internalNotes: 'INTERNAL-NOTE-SENTINEL' });
    const json = JSON.stringify(await getMyQuoteRequest('user-a', id));
    for (const forbidden of ['13.73', '0.4173', '677.28', '1623', 'lineItems', 'marginRate', 'unitCost', 'subtotal', 'internalNotes', 'INTERNAL-NOTE-SENTINEL', 'Setup sentinel']) {
      expect(json).not.toContain(forbidden);
    }
    const adminJson = JSON.stringify(await getQuoteRequestAdmin(id, ADMIN));
    expect(adminJson).toContain('INTERNAL-NOTE-SENTINEL');
    expect(adminJson).toContain('0.4173');
  });

  it('accept and decline land both rows in the terminal state; a second response is refused', async () => {
    const id = await quotedRequest(FUTURE);
    const accepted = await respondToQuote('user-a', id, 'accept');
    expect(accepted.status).toBe('ACCEPTED');
    expect(accepted.quote?.status).toBe('ACCEPTED');
    expect(accepted.quote?.respondedAt).toBeTruthy();
    await expect(respondToQuote('user-a', id, 'decline')).rejects.toThrow(/cannot move to DECLINED/);
    const id2 = await quotedRequest(FUTURE);
    const declined = await respondToQuote('user-a', id2, 'decline');
    expect(declined.status).toBe('DECLINED');
    expect(declined.quote?.status).toBe('DECLINED');
  });

  it('a lapsed quote expires on a response attempt and on read, persisted and audited', async () => {
    const validUntil = new Date('2026-06-01T00:00:00Z');
    const after = new Date('2026-06-02T00:00:00Z');
    const id = await quotedRequest(validUntil);
    await expect(respondToQuote('user-a', id, 'accept', after)).rejects.toThrow(/QUOTE_EXPIRED/);
    expect(db.requests[id].status).toBe('EXPIRED');
    expect(db.quotes[0].status).toBe('EXPIRED');
    expect(auditCalls.some((call) => call[1] === 'QUOTE_EXPIRED')).toBe(true);
    const id2 = await quotedRequest(validUntil);
    const read = await getMyQuoteRequest('user-a', id2, after);
    expect(read.status).toBe('EXPIRED');
    expect(read.quote?.status).toBe('EXPIRED');
  });

  it('issuing a draft whose validity already lapsed is refused', async () => {
    const created = await createQuoteRequest('user-a', structuredClone(CREATE_BODY));
    await beginQuoteRequestReview(ADMIN, created.id);
    const stale = await composeQuote(ADMIN, created.id, {
      lineItems: [{ label: 'x', quantity: 1, unitCost: 10 }],
      marginRate: 0.2,
      validUntil: new Date('2020-01-01T00:00:00Z'),
      // Closure Round 2 fixture update (setup only): the draft
      // carries valid terms so the refusal this leg pins is the
      // LAPSED-VALIDITY one — the terms gate runs first in
      // issueQuote and would otherwise mask it. The negative
      // case and its expectation are unchanged.
      paymentTerms: { basis: 'percent_of_total', percent: 50 },
      // Phase B.1 fixture update (setup only): the draft also
      // carries a recorded valid material, for the same reason
      // — the material gate runs before the lapse check too,
      // and this leg pins the lapse refusal specifically.
      materialCode: 'corrugated-kraft',
    });
    await expect(issueQuote(ADMIN, created.id, stale.id)).rejects.toThrow(/validity has already lapsed/);
    expect(db.requests[created.id].status).toBe('IN_REVIEW');
  });
});
