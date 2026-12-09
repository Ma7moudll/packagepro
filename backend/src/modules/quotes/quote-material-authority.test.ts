import { beforeEach, describe, expect, it, vi } from 'vitest';

// Mission Phase B.1 — Quote material authority & propagation
// (DEC-B1-1 + the approved Quote.materialCode schema addition).
// The issued quote becomes the authoritative material source:
// an admin records an exact Material.code at composition
// (validated against the Material table), issuance requires a
// present + valid stored code for every draft, and acceptance
// copies the stored code verbatim into OrderItem.material.
// Legacy ISSUED quotes (materialCode NULL) keep byte-identical
// acceptance behaviour. Mocked-prisma unit style mirroring
// quote-payment-terms.test.ts: $transaction snapshots and
// restores state on a throw, so the rollback leg is real. All
// figures and codes here are fixtures, not business data.
const db = vi.hoisted(() => ({
  requests: {} as Record<string, any>,
  quotes: [] as any[],
  orders: [] as any[],
  items: [] as any[],
  snapshots: [] as any[],
  terms: [] as any[],
  customers: {} as Record<string, any>,
  users: {} as Record<string, any>,
  materials: {} as Record<string, any>,
  audits: [] as any[],
  seq: 0,
  clock: 0,
  failOrderCreate: false,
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
        items: db.items,
        snapshots: db.snapshots,
        terms: db.terms,
        customers: db.customers,
        audits: db.audits,
      }),
    );
  const revive = (rows: any[]) =>
    rows.map((row) => ({
      ...row,
      validUntil: row.validUntil ? new Date(row.validUntil) : row.validUntil,
      createdAt: row.createdAt ? new Date(row.createdAt) : row.createdAt,
      updatedAt: row.updatedAt ? new Date(row.updatedAt) : row.updatedAt,
      issuedAt: row.issuedAt ? new Date(row.issuedAt) : row.issuedAt,
      respondedAt: row.respondedAt ? new Date(row.respondedAt) : row.respondedAt,
    }));
  const restoreState = (s: any) => {
    db.requests = Object.fromEntries(
      Object.entries(s.requests).map(([k, v]: any) => [
        k,
        { ...v, createdAt: new Date(v.createdAt), updatedAt: new Date(v.updatedAt) },
      ]),
    );
    db.quotes = revive(s.quotes);
    db.orders = s.orders;
    db.items = s.items;
    db.snapshots = s.snapshots;
    db.terms = s.terms;
    db.customers = s.customers;
    db.audits = s.audits;
  };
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
    product: {
      findUnique: vi.fn(async ({ where }: any) =>
        where.id === 'prod-shipping-box' ? { id: 'prod-shipping-box' } : null,
      ),
    },
    design: {
      findUnique: vi.fn(async () => null),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    material: {
      findUnique: vi.fn(async ({ where }: any) => db.materials[where.code] ?? null),
    },
    order: {
      create: vi.fn(async ({ data }: any) => {
        if (db.failOrderCreate) throw new Error('forced order-create failure');
        const now = stamp();
        const { items, ...rest } = data;
        const row = { id: nextId('ord'), createdAt: now, updatedAt: now, ...rest };
        db.orders.push(row);
        for (const item of items?.create ?? []) {
          db.items.push({ id: nextId('item'), orderId: row.id, ...item });
        }
        return row;
      }),
      findUnique: vi.fn(async ({ where }: any) =>
        db.orders.find((o) => (where.id ? o.id === where.id : o.quoteId === where.quoteId)) ?? null,
      ),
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
        const now = stamp();
        const row = { id: nextId('terms'), createdAt: now, updatedAt: now, ...data };
        db.terms.push(row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: any) => db.terms.find((t) => t.orderId === where.orderId) ?? null),
    },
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
        restoreState(before);
        throw error;
      }
    }),
  };
  return { prisma: tx };
});

import {
  composeQuote,
  createQuoteRequest,
  getQuoteRequestAdmin,
  issueQuote,
  respondToQuote,
  validateComposeQuoteInput,
  validateCreateQuoteRequestInput,
} from './quote.service';

const ADMIN = 'admin-1';
const CUSTOMER = 'user-1';
const FUTURE = '2027-01-01T00:00:00.000Z';
const NOW = new Date('2026-06-01T00:00:00Z');
const TERMS = { basis: 'percent_of_total', percent: 50 };

function seedMaterials() {
  db.materials = {
    'corrugated-kraft': { id: 'mat-1', code: 'corrugated-kraft', name: 'Corrugated Kraft', isActive: true },
    kraft: { id: 'mat-2', code: 'kraft', name: 'Kraft', isActive: true },
    COATED_250: { id: 'mat-3', code: 'COATED_250', name: 'Coated 250', isActive: true },
    'retired-board': { id: 'mat-4', code: 'retired-board', name: 'Retired Board', isActive: false },
  };
}

async function newRequest(configuration: Record<string, unknown> = { product: { type: 'box' } }) {
  const view = await createQuoteRequest(CUSTOMER, {
    productId: 'prod-shipping-box',
    productSlug: 'custom-shipping-box',
    designId: null,
    sessionId: null,
    quantity: 100,
    configuration,
    note: null,
  });
  db.requests[view.id].status = 'IN_REVIEW';
  return view.id;
}

async function composed(materialCode?: string | null, configuration?: Record<string, unknown>) {
  const requestId = await newRequest(configuration);
  const quote = await composeQuote(ADMIN, requestId, {
    lineItems: [{ label: 'Board and print', quantity: 100, unitCost: 10 }],
    marginRate: 0,
    validUntil: FUTURE,
    paymentTerms: TERMS,
    ...(materialCode !== undefined ? { materialCode } : {}),
  });
  return { requestId, quote };
}

beforeEach(() => {
  db.requests = {};
  db.quotes = [];
  db.orders = [];
  db.items = [];
  db.snapshots = [];
  db.terms = [];
  db.customers = {};
  db.users = { [CUSTOMER]: { id: CUSTOMER, email: 'c@example.test' } };
  db.audits = [];
  db.failOrderCreate = false;
  seedMaterials();
});

describe('Phase B.1 — compose input contract (authoring)', () => {
  it('accepts materialCode and returns it verbatim (case preserved)', () => {
    const ok = validateComposeQuoteInput({
      lineItems: [{ label: 'x', quantity: 1, unitCost: 1 }],
      marginRate: 0,
      validUntil: FUTURE,
      materialCode: 'COATED_250',
    });
    expect(ok.materialCode).toBe('COATED_250');
  });

  it('absent or explicit-null materialCode parses to null (draft may be incomplete)', () => {
    const base = { lineItems: [{ label: 'x', quantity: 1, unitCost: 1 }], marginRate: 0, validUntil: FUTURE };
    expect(validateComposeQuoteInput(base).materialCode).toBeNull();
    expect(validateComposeQuoteInput({ ...base, materialCode: null }).materialCode).toBeNull();
  });

  it('rejects a non-string or empty materialCode by shape', () => {
    const base = { lineItems: [{ label: 'x', quantity: 1, unitCost: 1 }], marginRate: 0, validUntil: FUTURE };
    expect(() => validateComposeQuoteInput({ ...base, materialCode: 42 })).toThrow(/materialCode must be/);
    expect(() => validateComposeQuoteInput({ ...base, materialCode: '' })).toThrow(/materialCode must be/);
    expect(() => validateComposeQuoteInput({ ...base, materialCode: '   ' })).toThrow(/materialCode must be/);
  });

  it('a materialCode smuggled inside a cost line is refused (line allowlist unchanged)', () => {
    expect(() =>
      validateComposeQuoteInput({
        lineItems: [{ label: 'x', quantity: 1, unitCost: 1, materialCode: 'kraft' }],
        marginRate: 0,
        validUntil: FUTURE,
      }),
    ).toThrow(/field not accepted/);
  });

  it('a customer quote request carrying materialCode is refused by name (customers never set it)', () => {
    expect(() =>
      validateCreateQuoteRequestInput({
        productId: null,
        productSlug: 'custom-shipping-box',
        designId: null,
        sessionId: null,
        quantity: 10,
        configuration: { product: { type: 'box' } },
        note: null,
        materialCode: 'kraft',
      } as any),
    ).toThrow(/field not accepted on a quote request: materialCode/);
  });
});

describe('Phase B.1 — composition validation against the Material table', () => {
  it('a valid code is stored on the draft and shown on the admin view only', async () => {
    const { requestId, quote } = await composed('corrugated-kraft');
    expect(db.quotes.find((q) => q.id === quote.id)?.materialCode).toBe('corrugated-kraft');
    const admin = await getQuoteRequestAdmin(requestId, ADMIN, NOW);
    expect(admin.quotes[0].materialCode).toBe('corrugated-kraft');
    const composedAudit = db.audits.find((a) => a.action === 'QUOTE_COMPOSED');
    expect(composedAudit.details.new.materialCode).toBe('corrugated-kraft');
  });

  it('an unknown code is refused with QUOTE_MATERIAL_UNKNOWN and nothing is written', async () => {
    const requestId = await newRequest();
    await expect(
      composeQuote(ADMIN, requestId, {
        lineItems: [{ label: 'x', quantity: 1, unitCost: 1 }],
        marginRate: 0,
        validUntil: FUTURE,
        paymentTerms: TERMS,
        materialCode: 'no-such-material',
      }),
    ).rejects.toMatchObject({ reason: 'QUOTE_MATERIAL_UNKNOWN' });
    expect(db.quotes).toHaveLength(0);
  });

  it('editor vocabulary is NOT a material code: white-glossy is refused as unknown', async () => {
    const requestId = await newRequest();
    await expect(
      composeQuote(ADMIN, requestId, {
        lineItems: [{ label: 'x', quantity: 1, unitCost: 1 }],
        marginRate: 0,
        validUntil: FUTURE,
        paymentTerms: TERMS,
        materialCode: 'white-glossy',
      }),
    ).rejects.toMatchObject({ reason: 'QUOTE_MATERIAL_UNKNOWN' });
    expect(db.quotes).toHaveLength(0);
  });

  it('the frontend-only egyptian-white code is refused as unknown (not a Material row)', async () => {
    const requestId = await newRequest();
    await expect(
      composeQuote(ADMIN, requestId, {
        lineItems: [{ label: 'x', quantity: 1, unitCost: 1 }],
        marginRate: 0,
        validUntil: FUTURE,
        paymentTerms: TERMS,
        materialCode: 'egyptian-white',
      }),
    ).rejects.toMatchObject({ reason: 'QUOTE_MATERIAL_UNKNOWN' });
    expect(db.quotes).toHaveLength(0);
  });

  it('an inactive material is refused with QUOTE_MATERIAL_INACTIVE and nothing is written', async () => {
    const requestId = await newRequest();
    await expect(
      composeQuote(ADMIN, requestId, {
        lineItems: [{ label: 'x', quantity: 1, unitCost: 1 }],
        marginRate: 0,
        validUntil: FUTURE,
        paymentTerms: TERMS,
        materialCode: 'retired-board',
      }),
    ).rejects.toMatchObject({ reason: 'QUOTE_MATERIAL_INACTIVE' });
    expect(db.quotes).toHaveLength(0);
  });

  it('nothing is derived from configuration: a configuration naming a valid code does not fill the draft', async () => {
    const { quote } = await composed(undefined, {
      product: { type: 'box' },
      material: 'kraft',
    });
    expect(db.quotes.find((q) => q.id === quote.id)?.materialCode ?? null).toBeNull();
  });

  it('a draft material is editable by re-composition (the replaced draft carries the new code)', async () => {
    const { requestId, quote } = await composed('kraft');
    const second = await composeQuote(ADMIN, requestId, {
      lineItems: [{ label: 'Board and print', quantity: 100, unitCost: 11 }],
      marginRate: 0,
      validUntil: FUTURE,
      paymentTerms: TERMS,
      materialCode: 'corrugated-kraft',
    });
    expect(db.quotes).toHaveLength(1);
    expect(db.quotes[0].id).toBe(second.id);
    expect(db.quotes[0].materialCode).toBe('corrugated-kraft');
    expect(db.quotes.find((q) => q.id === quote.id)).toBeUndefined();
  });
});

describe('Phase B.1 — issuance gate (DEC-B1-1)', () => {
  it('a draft with terms but NO material cannot be issued (QUOTE_MATERIAL_REQUIRED); it stays a draft', async () => {
    const { requestId, quote } = await composed(null);
    await expect(issueQuote(ADMIN, requestId, quote.id, NOW)).rejects.toMatchObject({
      reason: 'QUOTE_MATERIAL_REQUIRED',
    });
    expect(db.quotes[0].status).toBe('DRAFT');
    expect(db.requests[requestId].status).toBe('IN_REVIEW');
  });

  it('a draft with a valid material issues with the code intact on the stored row', async () => {
    const { requestId, quote } = await composed('corrugated-kraft');
    await issueQuote(ADMIN, requestId, quote.id, NOW);
    const row = db.quotes.find((q) => q.id === quote.id);
    expect(row.status).toBe('ISSUED');
    expect(row.materialCode).toBe('corrugated-kraft');
    const issuedAudit = db.audits.find((a) => a.action === 'QUOTE_ISSUED');
    expect(issuedAudit.details.new.materialCode).toBe('corrugated-kraft');
  });

  it('a material deactivated after composition blocks issuance (QUOTE_MATERIAL_INACTIVE)', async () => {
    const { requestId, quote } = await composed('corrugated-kraft');
    db.materials['corrugated-kraft'].isActive = false;
    await expect(issueQuote(ADMIN, requestId, quote.id, NOW)).rejects.toMatchObject({
      reason: 'QUOTE_MATERIAL_INACTIVE',
    });
    expect(db.quotes[0].status).toBe('DRAFT');
  });

  it('a material removed after composition blocks issuance (QUOTE_MATERIAL_UNKNOWN)', async () => {
    const { requestId, quote } = await composed('corrugated-kraft');
    delete db.materials['corrugated-kraft'];
    await expect(issueQuote(ADMIN, requestId, quote.id, NOW)).rejects.toMatchObject({
      reason: 'QUOTE_MATERIAL_UNKNOWN',
    });
    expect(db.quotes[0].status).toBe('DRAFT');
  });
});

describe('Phase B.1 — acceptance propagation', () => {
  it('acceptance copies the issued quote material verbatim into OrderItem.material + the snapshot', async () => {
    const { requestId, quote } = await composed('corrugated-kraft');
    await issueQuote(ADMIN, requestId, quote.id, NOW);
    const accepted = await respondToQuote(CUSTOMER, requestId, 'accept', NOW);
    expect(accepted.order?.id).toBeTruthy();
    expect(db.items).toHaveLength(1);
    expect(db.items[0].material).toBe('corrugated-kraft');
    expect(db.snapshots).toHaveLength(1);
    expect(db.snapshots[0].snapshot.materialCode).toBe('corrugated-kraft');
    // Payment terms transfer is untouched by the material copy.
    expect(db.terms).toHaveLength(1);
    expect(db.snapshots[0].snapshot.paymentTerms).toMatchObject({ depositBasis: 'percent_of_total' });
    const acceptedAudit = db.audits.find((a) => a.action === 'QUOTE_ACCEPTED');
    expect(acceptedAudit.details.new.materialCode).toBe('corrugated-kraft');
  });

  it('a configuration edited after issuance cannot change the accepted material (the quote row governs)', async () => {
    const { requestId, quote } = await composed('corrugated-kraft', {
      product: { type: 'box' },
      material: { code: 'corrugated-kraft' },
    });
    await issueQuote(ADMIN, requestId, quote.id, NOW);
    // Post-issuance tampering with the request's configuration
    // (fixture-level: no service path writes it) must not reach
    // the order — acceptance reads the issued quote, not config.
    db.requests[requestId].configuration = { product: { type: 'box' }, material: 'kraft' };
    await respondToQuote(CUSTOMER, requestId, 'accept', NOW);
    expect(db.items[0].material).toBe('corrugated-kraft');
  });

  it('a legacy ISSUED quote (materialCode NULL) accepts exactly as before: item material NULL, snapshot key null, no terms row when term-less', async () => {
    // Constructed directly in fixture state: a quote issued
    // before B.1 existed (and before 4.1 terms): ISSUED, no
    // material, no terms. Acceptance must be byte-identical in
    // behaviour to the pre-B.1 path.
    const requestId = await newRequest();
    db.requests[requestId].status = 'QUOTED';
    const now = new Date(Date.UTC(2026, 0, 1));
    db.quotes.push({
      id: 'legacy-quote-1',
      quoteRequestId: requestId,
      lineItems: [{ label: 'Board', quantity: 100, unitCost: 10 }],
      marginRate: 0,
      subtotal: 1000,
      marginAmount: 0,
      unitPrice: 10,
      totalPrice: 1000,
      currency: 'EGP',
      validUntil: new Date(FUTURE),
      depositRequired: null,
      depositBasis: null,
      depositPercent: null,
      paymentTermsNote: null,
      paymentTermsSetById: null,
      paymentTermsContractVersion: null,
      materialCode: null,
      status: 'ISSUED',
      issuedAt: now,
      respondedAt: null,
      createdAt: now,
      updatedAt: now,
    });
    const accepted = await respondToQuote(CUSTOMER, requestId, 'accept', NOW);
    expect(accepted.order?.id).toBeTruthy();
    expect(db.items).toHaveLength(1);
    expect(db.items[0].material ?? null).toBeNull();
    expect(db.snapshots[0].snapshot.materialCode).toBeNull();
    expect(db.snapshots[0].snapshot.paymentTerms).toBeNull();
    expect(db.terms).toHaveLength(0);
  });

  it('duplicate acceptance stays a clean rejection with exactly one order (idempotency unchanged)', async () => {
    const { requestId, quote } = await composed('corrugated-kraft');
    await issueQuote(ADMIN, requestId, quote.id, NOW);
    await respondToQuote(CUSTOMER, requestId, 'accept', NOW);
    await expect(respondToQuote(CUSTOMER, requestId, 'accept', NOW)).rejects.toThrow();
    expect(db.orders).toHaveLength(1);
    expect(db.items).toHaveLength(1);
  });

  it('a failure writing the order rolls the whole acceptance back (no partial acceptance)', async () => {
    const { requestId, quote } = await composed('corrugated-kraft');
    await issueQuote(ADMIN, requestId, quote.id, NOW);
    db.failOrderCreate = true;
    await expect(respondToQuote(CUSTOMER, requestId, 'accept', NOW)).rejects.toThrow(/forced order-create failure/);
    expect(db.orders).toHaveLength(0);
    expect(db.items).toHaveLength(0);
    expect(db.snapshots).toHaveLength(0);
    expect(db.requests[requestId].status).toBe('QUOTED');
    expect(db.quotes.find((q) => q.id === quote.id)?.status).toBe('ISSUED');
  });
});
