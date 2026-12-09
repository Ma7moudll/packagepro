import { beforeEach, describe, expect, it, vi } from 'vitest';

// Mission Stage 2 — roadmap step 4 (G8): accepting a managed-
// sourcing quote creates exactly one real Order, atomically,
// with an immutable snapshot of the issued figures. Mocked-
// prisma unit style mirroring quote.service.test.ts, extended
// with three behaviours the Stage-2 legs need: $transaction
// ROLLS BACK on a throw (deep state restore), updateMany is
// conditional, and Order.quoteId uniqueness is enforced (the
// schema's @unique). All customers, costs and margins here are
// fixtures, not business data.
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
  audits: [] as any[],
  seq: 0,
  clock: 0,
  failOrderCreate: false,
  enforceUnique: true,
  txChain: Promise.resolve() as Promise<unknown>,
  readGate: null as null | {
    promise: Promise<void>;
    release: () => void;
    counts: Record<string, number>;
  },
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
  // Race-leg read barrier: holds the LAST pre-transaction read
  // (quote.findMany, via loadQuotes) until BOTH racers have
  // issued theirs, so the loser is forced onto the in-transaction
  // guard rather than an early read. (Gating an earlier read
  // would deadlock: each racer's reads are sequential.)
  const gate = async (kind: string) => {
    const g = db.readGate;
    if (!g || kind !== 'findMany') return;
    g.counts[kind] = (g.counts[kind] ?? 0) + 1;
    if ((g.counts[kind] ?? 0) >= 2) g.release();
    await g.promise;
  };
  const tx = {
    quoteRequest: {
      create: vi.fn(async ({ data }: any) => {
        const now = stamp();
        const row = { id: nextId('qr'), createdAt: now, updatedAt: now, ...data };
        db.requests[row.id] = row;
        return row;
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        await gate('findUnique');
        return db.requests[where.id] ?? null;
      }),
      findMany: vi.fn(async (args: any) => applyFindMany(Object.values(db.requests), args)),
      count: vi.fn(async (args: any) => applyFindMany(Object.values(db.requests), { where: args?.where }).length),
      update: vi.fn(async ({ where, data }: any) => {
        const row = db.requests[where.id];
        if (!row) throw new Error('record missing');
        Object.assign(row, data, { updatedAt: stamp() });
        return row;
      }),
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
      findMany: vi.fn(async (args: any) => {
        await gate('findMany');
        return applyFindMany(db.quotes, args);
      }),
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
    order: {
      create: vi.fn(async ({ data }: any) => {
        if (db.failOrderCreate) throw new Error('injected order-create failure');
        if (db.enforceUnique && data.quoteId && db.orders.some((row) => row.quoteId === data.quoteId)) {
          const error = new Error('Unique constraint failed on the fields: (`quoteId`)') as Error & { code?: string };
          error.code = 'P2002';
          throw error;
        }
        const { items, ...rest } = data;
        const row = {
          id: nextId('order'),
          createdAt: stamp(),
          updatedAt: stamp(),
          ...rest,
          items: (items?.create ?? []).map((item: any) => ({ id: nextId('item'), ...item })),
        };
        db.orders.push(row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.quoteId !== undefined) return db.orders.find((row) => row.quoteId === where.quoteId) ?? null;
        return db.orders.find((row) => row.id === where.id) ?? null;
      }),
      findMany: vi.fn(async (args: any) => applyFindMany(db.orders, args)),
      count: vi.fn(async () => db.orders.length),
    },
    // Mission Stage 4.1: the accept path transfers the issued
    // terms into OrderPaymentTerms inside the transaction when
    // the quote carries them; the delegate (and its rollback
    // coverage below) exists so the Stage-2 legs keep running
    // against that path.
    orderPaymentTerms: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: nextId('terms'), createdAt: stamp(), ...data };
        db.terms.push(row);
        return row;
      }),
    },
    orderQuoteSnapshot: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: nextId('snap'), createdAt: stamp(), ...data };
        db.snapshots.push(row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.orderId !== undefined) return db.snapshots.find((row) => row.orderId === where.orderId) ?? null;
        if (where.quoteId !== undefined) return db.snapshots.find((row) => row.quoteId === where.quoteId) ?? null;
        return null;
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
        db.audits.push(data);
        return { id: nextId('audit') };
      }),
    },
  };
  const $transaction = async (fn: any) => {
    const run = async () => {
      // Closure Round 2: the backup is a JSON snapshot (the
      // quote-payment-terms.test.ts pattern), not a
      // structuredClone — composed quote rows now carry
      // Prisma.Decimal values (the stored payment-terms
      // deposit), and structuredClone throws on a Decimal.
      // Date fields are revived on restore.
      const backup = JSON.parse(
        JSON.stringify({
          requests: db.requests,
          quotes: db.quotes,
          orders: db.orders,
          snapshots: db.snapshots,
          terms: db.terms,
          customers: db.customers,
          audits: db.audits,
        }),
      );
      const reviveRow = (row: any) => ({
        ...row,
        ...(row.validUntil !== undefined
          ? { validUntil: row.validUntil ? new Date(row.validUntil) : row.validUntil }
          : {}),
        ...(row.createdAt !== undefined
          ? { createdAt: row.createdAt ? new Date(row.createdAt) : row.createdAt }
          : {}),
        ...(row.updatedAt !== undefined
          ? { updatedAt: row.updatedAt ? new Date(row.updatedAt) : row.updatedAt }
          : {}),
        ...(row.issuedAt !== undefined
          ? { issuedAt: row.issuedAt ? new Date(row.issuedAt) : row.issuedAt }
          : {}),
        ...(row.respondedAt !== undefined
          ? { respondedAt: row.respondedAt ? new Date(row.respondedAt) : row.respondedAt }
          : {}),
      });
      try {
        return await fn(tx);
      } catch (error) {
        db.requests = Object.fromEntries(
          Object.entries(backup.requests).map(([key, value]) => [key, reviveRow(value)]),
        );
        db.quotes = backup.quotes.map(reviveRow);
        db.orders = backup.orders;
        db.snapshots = backup.snapshots;
        db.terms = backup.terms;
        db.customers = backup.customers;
        db.audits = backup.audits;
        throw error;
      }
    };
    const result = db.txChain.then(run, run);
    db.txChain = result.catch(() => undefined);
    return result;
  };
  return { prisma: { ...tx, $transaction } };
});

import {
  beginQuoteRequestReview,
  composeQuote,
  createQuoteRequest,
  issueQuote,
  respondToQuote,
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
  db.audits = [];
  db.failOrderCreate = false;
  db.enforceUnique = true;
  db.txChain = Promise.resolve();
  db.readGate = null;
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

describe('G8 POSITIVE — acceptance creates the order', () => {
  it('creates exactly one linked order with the issued figures copied, and returns its reference', async () => {
    const id = await quotedRequest(FUTURE);
    const view = await respondToQuote('user-a', id, 'accept');
    expect(view.status).toBe('ACCEPTED');
    expect(view.order).toBeTruthy();
    expect(view.order!.orderNumber).toMatch(/^PP-\d{8}-[0-9A-F]{8}$/);

    expect(db.orders).toHaveLength(1);
    const order = db.orders[0];
    const quote = db.quotes[0];
    expect(order.id).toBe(view.order!.id);
    expect(order.quoteId).toBe(quote.id);
    expect(order.customerId).toBe('cust-a');
    expect(order.status).toBe('pending_review');
    expect(Number(order.subtotal)).toBe(2300.28);
    expect(Number(order.tax)).toBe(0);
    expect(Number(order.shippingCost)).toBe(0);
    expect(Number(order.total)).toBe(2300.28);
    expect(order.currency).toBe('EGP');
    expect(order.items).toHaveLength(1);
    expect(order.items[0].quantity).toBe(100);
    expect(Number(order.items[0].unitPrice)).toBe(23);
    expect(Number(order.items[0].totalPrice)).toBe(2300.28);
    expect(order.items[0].productId).toBe('prod-1');
    expect(order.items[0].config).toEqual(CONFIG);

    expect(db.requests[id].status).toBe('ACCEPTED');
    expect(db.quotes[0].status).toBe('ACCEPTED');
    expect(db.quotes[0].respondedAt).toBeTruthy();

    const actions = db.audits.map((row) => row.action);
    expect(actions).toContain('QUOTE_ACCEPTED');
    expect(actions).toContain('ORDER_CREATED_FROM_QUOTE');
    const acceptedAudit = db.audits.find((row) => row.action === 'QUOTE_ACCEPTED');
    expect(acceptedAudit.details.new.orderId).toBe(order.id);
  });

  it('stores the full snapshot as copied values in its own table', async () => {
    const id = await quotedRequest(FUTURE);
    await respondToQuote('user-a', id, 'accept');
    expect(db.snapshots).toHaveLength(1);
    const snapshot = db.snapshots[0].snapshot;
    expect(db.snapshots[0].orderId).toBe(db.orders[0].id);
    expect(db.snapshots[0].quoteId).toBe(db.quotes[0].id);
    expect(snapshot.configuration).toEqual(CONFIG);
    expect(snapshot.quantity).toBe(100);
    expect(snapshot.lines).toEqual([
      { description: 'Board and print', quantity: 100, unitPrice: 13.73, lineTotal: 1373 },
      { description: 'Setup sentinel', quantity: 1, unitPrice: 250, lineTotal: 250 },
    ]);
    expect(snapshot.figures.costSubtotal).toBe(1623);
    expect(snapshot.figures.marginRate).toBe(0.4173);
    expect(snapshot.figures.marginAmount).toBe(677.28);
    expect(snapshot.figures.totalPrice).toBe(2300.28);
    expect(snapshot.tax).toEqual({ amount: 0, basis: 'not_itemised_in_quote' });
    expect(snapshot.shipping).toEqual({ amount: 0, basis: 'not_quoted' });
    expect(snapshot.total).toBe(2300.28);
    expect(snapshot.currency).toBe('EGP');
    expect(snapshot.terms.validUntil).toBe(FUTURE.toISOString());
    expect(snapshot.terms.issuedAt).toBeTruthy();
  });

  it('the accept response carries no cost or margin trace', async () => {
    const id = await quotedRequest(FUTURE);
    const view = await respondToQuote('user-a', id, 'accept');
    const json = JSON.stringify(view);
    for (const forbidden of ['13.73', '0.4173', '677.28', 'lineItems', 'marginRate', 'unitCost', 'costSubtotal']) {
      expect(json).not.toContain(forbidden);
    }
  });
});

describe('G8 SNAPSHOT STABILITY — later changes never reach the order', () => {
  it('mutating the quote, the request configuration and the figures leaves the snapshot and totals unchanged', async () => {
    const id = await quotedRequest(FUTURE);
    await respondToQuote('user-a', id, 'accept');
    const storedBefore = structuredClone(db.snapshots[0].snapshot);
    const totalsBefore = {
      subtotal: db.orders[0].subtotal,
      tax: db.orders[0].tax,
      shippingCost: db.orders[0].shippingCost,
      total: db.orders[0].total,
    };
    // Later edits to every live source the snapshot was copied from.
    db.quotes[0].totalPrice = 999999;
    db.quotes[0].unitPrice = 1;
    db.quotes[0].subtotal = 1;
    db.quotes[0].marginRate = 0.99;
    db.quotes[0].lineItems[0].unitCost = 0.01;
    db.requests[id].configuration.dimensions.length = 1;
    db.requests[id].configuration.material.code = 'changed-later';
    expect(db.snapshots[0].snapshot).toEqual(storedBefore);
    expect(db.snapshots[0].snapshot.figures.totalPrice).toBe(2300.28);
    expect(db.snapshots[0].snapshot.configuration.dimensions.length).toBe(400);
    expect({
      subtotal: db.orders[0].subtotal,
      tax: db.orders[0].tax,
      shippingCost: db.orders[0].shippingCost,
      total: db.orders[0].total,
    }).toEqual(totalsBefore);
  });
});

describe('G8 IDEMPOTENCY — a repeated accept never creates a second order', () => {
  it('a sequential second accept is a clean invalid-state rejection', async () => {
    const id = await quotedRequest(FUTURE);
    await respondToQuote('user-a', id, 'accept');
    await expect(respondToQuote('user-a', id, 'accept')).rejects.toThrow(/cannot move to ACCEPTED/);
    expect(db.orders).toHaveLength(1);
    expect(db.snapshots).toHaveLength(1);
  });

  it('even with the statuses rewritten to QUOTED/ISSUED, the unique-link backstop refuses a second order', async () => {
    const id = await quotedRequest(FUTURE);
    await respondToQuote('user-a', id, 'accept');
    // Simulate a stale retry landing after a status rewrite: the
    // pre-checks and the conditional transition all pass again,
    // so only the order-exists check on the unique link can stop it.
    db.requests[id].status = 'QUOTED';
    db.quotes[0].status = 'ISSUED';
    await expect(respondToQuote('user-a', id, 'accept')).rejects.toThrow(/already been converted to an order/);
    expect(db.orders).toHaveLength(1);
    expect(db.snapshots).toHaveLength(1);
    // The refused attempt rolled back: the rewritten statuses stand
    // as the rewrite left them, untouched by the failed accept.
    expect(db.requests[id].status).toBe('QUOTED');
  });
});

describe('G8 CONCURRENCY — two raced accepts produce exactly one order', () => {
  it('the loser fails on the in-transaction guard with the defined rejection', async () => {
    const id = await quotedRequest(FUTURE);
    // Hold both racers' pre-transaction reads until both have
    // read the QUOTED/ISSUED state, so the race is decided inside
    // the transaction, not by read timing.
    let release!: () => void;
    const promise = new Promise<void>((resolve) => {
      release = resolve;
    });
    db.readGate = { promise, release, counts: {} };
    const results = await Promise.allSettled([
      respondToQuote('user-a', id, 'accept'),
      respondToQuote('user-a', id, 'accept'),
    ]);
    db.readGate = null;
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(String(rejected[0].reason?.message ?? rejected[0].reason)).toMatch(
      /no longer awaiting a response/,
    );
    expect(db.orders).toHaveLength(1);
    expect(db.snapshots).toHaveLength(1);
    expect(db.requests[id].status).toBe('ACCEPTED');
    expect(db.audits.filter((row) => row.action === 'QUOTE_ACCEPTED')).toHaveLength(1);
    expect(db.audits.filter((row) => row.action === 'ORDER_CREATED_FROM_QUOTE')).toHaveLength(1);
  });
});

describe('G8 TRANSACTION FAILURE — a failed order creation changes nothing', () => {
  it('rolls the status transition and the audits back with the order', async () => {
    const id = await quotedRequest(FUTURE);
    const auditsBefore = db.audits.length;
    db.failOrderCreate = true;
    await expect(respondToQuote('user-a', id, 'accept')).rejects.toThrow(/injected order-create failure/);
    expect(db.requests[id].status).toBe('QUOTED');
    expect(db.quotes[0].status).toBe('ISSUED');
    expect(db.orders).toHaveLength(0);
    expect(db.snapshots).toHaveLength(0);
    expect(db.audits).toHaveLength(auditsBefore);
    expect(db.audits.some((row) => row.action === 'QUOTE_ACCEPTED')).toBe(false);
  });
});

describe('G8 NEGATIVES — no order, no status change', () => {
  it('an expired quote is rejected and persists EXPIRED without an order', async () => {
    const validUntil = new Date('2026-06-01T00:00:00Z');
    const after = new Date('2026-06-02T00:00:00Z');
    const id = await quotedRequest(validUntil);
    await expect(respondToQuote('user-a', id, 'accept', after)).rejects.toThrow(/QUOTE_EXPIRED/);
    expect(db.requests[id].status).toBe('EXPIRED');
    expect(db.orders).toHaveLength(0);
  });

  it('a declined quote cannot be accepted afterwards', async () => {
    const id = await quotedRequest(FUTURE);
    await respondToQuote('user-a', id, 'decline');
    await expect(respondToQuote('user-a', id, 'accept')).rejects.toThrow(/cannot move to ACCEPTED/);
    expect(db.requests[id].status).toBe('DECLINED');
    expect(db.orders).toHaveLength(0);
  });

  it('a request with only a draft quote (not yet issued) cannot be accepted', async () => {
    const created = await createQuoteRequest('user-a', structuredClone(CREATE_BODY));
    await expect(respondToQuote('user-a', created.id, 'accept')).rejects.toThrow(/cannot move to ACCEPTED/);
    await beginQuoteRequestReview(ADMIN, created.id);
    await composeQuote(ADMIN, created.id, {
      lineItems: [{ label: 'All-in', quantity: 100, unitCost: 20 }],
      marginRate: 0.25,
      validUntil: FUTURE,
    });
    await expect(respondToQuote('user-a', created.id, 'accept')).rejects.toThrow(/cannot move to ACCEPTED/);
    expect(db.orders).toHaveLength(0);
    expect(db.requests[created.id].status).toBe('IN_REVIEW');
  });

  it("another customer's quote is not found and untouched", async () => {
    const id = await quotedRequest(FUTURE);
    await expect(respondToQuote('user-b', id, 'accept')).rejects.toThrow(/Quote request not found/);
    expect(db.requests[id].status).toBe('QUOTED');
    expect(db.orders).toHaveLength(0);
  });

  it('a nonexistent quote request is not found', async () => {
    await expect(respondToQuote('user-a', 'qr-missing', 'accept')).rejects.toThrow(/Quote request not found/);
    expect(db.orders).toHaveLength(0);
  });
});
