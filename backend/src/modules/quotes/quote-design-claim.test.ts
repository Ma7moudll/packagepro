import { beforeEach, describe, expect, it, vi } from 'vitest';

// Phase A (X1 — DEC-3 Option 1): accepting a quote claims the
// request's design for the created order, inside the accept
// transaction, under checkout's guard set (holder + unclaimed +
// DRAFT), resolved by designId for a named design and by the
// unique sessionId for a session-only request. Mocked-prisma
// unit style mirroring quote-acceptance-order.test.ts: the
// $transaction ROLLS BACK on a throw (JSON snapshot restore,
// designs included), updateMany is conditional with full
// where-matching (equality + OR), and Design.orderId
// uniqueness is enforced. All rows here are fixtures.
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
  txChain: Promise.resolve() as Promise<unknown>,
  readGate: null as null | {
    promise: Promise<void>;
    release: () => void;
    counts: Record<string, number>;
  },
}));

function matchesWhere(row: any, where: any): boolean {
  for (const [key, value] of Object.entries(where ?? {})) {
    if (value === undefined) continue;
    if (key === 'OR') {
      const clauses = value as any[];
      if (!clauses.some((clause) => matchesWhere(row, clause))) return false;
      continue;
    }
    if (key === 'AND') {
      const clauses = value as any[];
      if (!clauses.every((clause) => matchesWhere(row, clause))) return false;
      continue;
    }
    const actual = row[key] === undefined ? null : row[key];
    if (actual !== value) return false;
  }
  return true;
}

vi.mock('../../lib/prisma', () => {
  const nextId = (prefix: string) => `${prefix}-${++db.seq}`;
  const stamp = () => new Date(Date.UTC(2026, 0, 1) + ++db.clock * 1000);
  const applyFindMany = (rows: any[], args: any = {}) => {
    let out = rows.slice();
    if (args.where) out = out.filter((row) => matchesWhere(row, args.where));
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
      findUnique: vi.fn(async ({ where }: any) => db.requests[where.id] ?? null),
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
        if (!matchesWhere(row, where)) return { count: 0 };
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
        if (data.quoteId && db.orders.some((row) => row.quoteId === data.quoteId)) {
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
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.id !== undefined) return db.designs[where.id] ?? null;
        if (where.sessionId !== undefined)
          return Object.values(db.designs).find((row) => row.sessionId === where.sessionId) ?? null;
        if (where.orderId !== undefined)
          return Object.values(db.designs).find((row) => (row.orderId ?? null) === where.orderId) ?? null;
        return null;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const row of Object.values(db.designs)) {
          if (!matchesWhere(row, where)) continue;
          if (data.orderId !== undefined && data.orderId !== null) {
            const clash = Object.values(db.designs).some(
              (other) => other !== row && (other.orderId ?? null) === data.orderId,
            );
            if (clash) {
              const error = new Error('Unique constraint failed on the fields: (`orderId`)') as Error & { code?: string };
              error.code = 'P2002';
              throw error;
            }
          }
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
      const backup = JSON.parse(
        JSON.stringify({
          requests: db.requests,
          quotes: db.quotes,
          orders: db.orders,
          snapshots: db.snapshots,
          terms: db.terms,
          customers: db.customers,
          designs: db.designs,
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
        ...(row.issuedAt !== undefined ? { issuedAt: row.issuedAt ? new Date(row.issuedAt) : row.issuedAt } : {}),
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
        db.designs = backup.designs;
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
import { approvalContentHash } from '../orders/approval-snapshot';

const ADMIN = 'admin-1';
const FUTURE = new Date('2027-01-01T00:00:00Z');
const CONFIG = {
  product: { slug: 'custom-corrugated-box', type: 'box' },
  dimensions: { length: 400, width: 300, height: 200, unit: 'mm' },
  material: { code: 'corrugated-kraft', printCoverage: 'both' },
  options: { selectedMaterial: 'corrugated-kraft', selectedFinish: 'matte' },
};

function designRow(over: Record<string, unknown> = {}) {
  return {
    id: 'design-a',
    ownerId: 'user-a',
    sessionId: 'sess-a',
    orderId: null,
    lifecycleStatus: 'DRAFT',
    status: 'draft',
    designData: { elements: [{ type: 'text', value: 'ACME' }] },
    productId: 'prod-1',
    variantId: null,
    sku: null,
    designConfig: { printCoverage: 'both' },
    ...over,
  };
}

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
    'design-a': designRow(),
    'design-b': designRow({ id: 'design-b', ownerId: 'user-b', sessionId: 'sess-b' }),
  };
  db.seq = 0;
  db.clock = 0;
  db.audits = [];
  db.txChain = Promise.resolve();
  db.readGate = null;
}

beforeEach(seed);

async function issueFor(userId: string, body: Record<string, unknown>) {
  const created = await createQuoteRequest(userId, structuredClone(body) as any);
  await beginQuoteRequestReview(ADMIN, created.id);
  const draft = await composeQuote(ADMIN, created.id, {
    lineItems: [{ label: 'Board and print', quantity: 100, unitCost: 13.73 }],
    marginRate: 0.4173,
    validUntil: FUTURE,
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

const SESSION_ONLY_BODY = {
  productId: 'prod-1',
  productSlug: 'custom-corrugated-box',
  sessionId: 'sess-a',
  quantity: 100,
  configuration: CONFIG,
  note: 'Session-only request.',
};
const NAMED_BODY = { ...SESSION_ONLY_BODY, designId: 'design-a' };

describe('Phase A — X1 design claim at quote acceptance', () => {
  it('leg 1+2: a session-only acceptance creates the order and claims the design by sessionId; lifecycle untouched', async () => {
    const requestId = await issueFor('user-a', SESSION_ONLY_BODY);
    const view = await respondToQuote('user-a', requestId, 'accept');
    expect(db.orders).toHaveLength(1);
    expect(view.order?.id).toBe(db.orders[0].id);
    expect(db.designs['design-a'].orderId).toBe(db.orders[0].id);
    // The claim is a link write only: the design stays DRAFT.
    expect(db.designs['design-a'].lifecycleStatus).toBe('DRAFT');
  });

  it('leg 1b: a designId-named acceptance claims the named design', async () => {
    const requestId = await issueFor('user-a', NAMED_BODY);
    await respondToQuote('user-a', requestId, 'accept');
    expect(db.orders).toHaveLength(1);
    expect(db.designs['design-a'].orderId).toBe(db.orders[0].id);
  });

  it('leg 3: another customer\'s session design is refused and the acceptance rolls back in full', async () => {
    const requestId = await issueFor('user-a', { ...SESSION_ONLY_BODY, sessionId: 'sess-b' });
    await expect(respondToQuote('user-a', requestId, 'accept')).rejects.toThrow(/DESIGN_CLAIM_CONFLICT/);
    expect(db.designs['design-b'].orderId).toBeNull();
    expect(db.orders).toHaveLength(0);
    expect(db.requests[requestId].status).toBe('QUOTED');
    expect(db.quotes.find((q) => q.quoteRequestId === requestId)?.status).toBe('ISSUED');
  });

  it('leg 4: a non-DRAFT design is refused', async () => {
    db.designs['design-a'] = designRow({ lifecycleStatus: 'SUBMITTED' });
    const requestId = await issueFor('user-a', NAMED_BODY);
    await expect(respondToQuote('user-a', requestId, 'accept')).rejects.toThrow(/DESIGN_CLAIM_CONFLICT/);
    expect(db.orders).toHaveLength(0);
    expect(db.designs['design-a'].orderId).toBeNull();
  });

  it('leg 5+9: an already-claimed design is refused; no order, no snapshot, no terms, no acceptance audit survives', async () => {
    db.designs['design-a'] = designRow({ orderId: 'order-previous' });
    const requestId = await issueFor('user-a', NAMED_BODY);
    await expect(respondToQuote('user-a', requestId, 'accept')).rejects.toThrow(/DESIGN_CLAIM_CONFLICT/);
    expect(db.designs['design-a'].orderId).toBe('order-previous');
    expect(db.orders).toHaveLength(0);
    expect(db.snapshots).toHaveLength(0);
    expect(db.terms).toHaveLength(0);
    expect(db.requests[requestId].status).toBe('QUOTED');
    expect(db.audits.some((a) => a.action === 'QUOTE_ACCEPTED')).toBe(false);
  });

  it('leg 6a: a design with no sessionId, named by designId and held by the customer, claims by id (current contract)', async () => {
    db.designs['design-a'] = designRow({ sessionId: null });
    const requestId = await issueFor('user-a', {
      productId: 'prod-1',
      productSlug: 'custom-corrugated-box',
      designId: 'design-a',
      quantity: 100,
      configuration: CONFIG,
    });
    await respondToQuote('user-a', requestId, 'accept');
    expect(db.orders).toHaveLength(1);
    expect(db.designs['design-a'].orderId).toBe(db.orders[0].id);
  });

  it('leg 6b: a design-less request (no designId, no sessionId) accepts exactly as before — no claim attempted', async () => {
    const requestId = await issueFor('user-a', {
      productId: 'prod-1',
      productSlug: 'custom-corrugated-box',
      quantity: 100,
      configuration: CONFIG,
    });
    const view = await respondToQuote('user-a', requestId, 'accept');
    expect(view.order?.id).toBeTruthy();
    expect(db.orders).toHaveLength(1);
    expect(db.designs['design-a'].orderId).toBeNull();
    expect(db.designs['design-b'].orderId).toBeNull();
  });

  it('leg 7: two concurrent acceptances over one design produce exactly one order and one claim', async () => {
    const first = await issueFor('user-a', SESSION_ONLY_BODY);
    const second = await issueFor('user-a', { ...NAMED_BODY });
    // Hold both racers' last pre-transaction read so both enter
    // their transactions believing the design is unclaimed.
    let release!: () => void;
    const promise = new Promise<void>((resolve) => {
      release = resolve;
    });
    db.readGate = { promise, release, counts: {} };
    const results = await Promise.allSettled([
      respondToQuote('user-a', first, 'accept'),
      respondToQuote('user-a', second, 'accept'),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(db.orders).toHaveLength(1);
    expect(db.designs['design-a'].orderId).toBe(db.orders[0].id);
  });

  it('leg 8: a repeat acceptance creates no new order and no additional claim (standing clean rejection)', async () => {
    const requestId = await issueFor('user-a', SESSION_ONLY_BODY);
    await respondToQuote('user-a', requestId, 'accept');
    const claimedOrderId = db.designs['design-a'].orderId;
    await expect(respondToQuote('user-a', requestId, 'accept')).rejects.toThrow();
    expect(db.orders).toHaveLength(1);
    expect(db.designs['design-a'].orderId).toBe(claimedOrderId);
  });

  it('leg 10: the approval content hash of the design is identical before and after the claim', async () => {
    const before = approvalContentHash(db.designs['design-a'] as any);
    const requestId = await issueFor('user-a', NAMED_BODY);
    await respondToQuote('user-a', requestId, 'accept');
    const after = approvalContentHash(db.designs['design-a'] as any);
    expect(after).toBe(before);
  });

  it('leg 11: after acceptance the order resolves its design through the claim, and item + snapshot carry the same design', async () => {
    const requestId = await issueFor('user-a', NAMED_BODY);
    const view = await respondToQuote('user-a', requestId, 'accept');
    const order = db.orders.find((o) => o.id === view.order?.id);
    expect(order).toBeTruthy();
    // The relation the approval flow and the PO gate read:
    // Design.orderId -> order.
    const claimed = Object.values(db.designs).find((d) => (d.orderId ?? null) === order.id);
    expect(claimed?.id).toBe('design-a');
    expect(order.items[0].designId).toBe('design-a');
    const snapshot = db.snapshots.find((s) => s.orderId === order.id);
    expect(snapshot?.snapshot.product.designId).toBe('design-a');
  });
});
