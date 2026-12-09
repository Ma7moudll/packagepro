import { beforeEach, describe, expect, it, vi } from 'vitest';

// Mission Phase B (F2, B3) — the SupplierRoutingReview lifecycle.
// Mocked-prisma unit style: the fake delegate set implements just
// the review table, the live-PO probe, the vendor read and the
// audit sink. The PostgreSQL legs (the real partial unique index,
// the real P2002, true concurrency) run against an isolated
// cluster in the Phase B verification rigs — this file pins the
// service logic: create-or-refresh, the exactly-once P2002 retry,
// the SPEC_CHANGED invalidation, the decision actions, and the
// single RESOLVED flip in closeReviewInTx.

vi.mock('@prisma/client', () => ({
  AuditAction: {
    ROUTING_REVIEW_OPENED: 'ROUTING_REVIEW_OPENED',
    ROUTING_REVIEW_RESOLVED: 'ROUTING_REVIEW_RESOLVED',
    ROUTING_REVIEW_DISMISSED: 'ROUTING_REVIEW_DISMISSED',
  },
  PrismaClient: class {},
  Prisma: { Decimal: class {} },
}));

const db = vi.hoisted(() => ({
  reviews: [] as any[],
  vendors: new Map<string, any>(),
  livePOs: [] as any[],
  audits: [] as any[],
  seq: 0,
  p2002Once: false,
  winnerAppears: true,
}));

function matches(row: any, where: any): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (value !== null && typeof value === 'object') return true; // e.g. status: { in: [...] } — unused on reviews
    return row[key] === value;
  });
}

vi.mock('../../lib/prisma', () => {
  const client: any = {
    supplierRoutingReview: {
      findFirst: vi.fn(async ({ where }: any) => db.reviews.find((r) => matches(r, where)) ?? null),
      findMany: vi.fn(async ({ where }: any) => db.reviews.filter((r) => matches(r, where ?? {}))),
      findUnique: vi.fn(async ({ where }: any) => db.reviews.find((r) => r.id === where.id) ?? null),
      create: vi.fn(async ({ data }: any) => {
        if (db.p2002Once) {
          db.p2002Once = false;
          // The concurrent creator's row lands as ours fails.
          if (db.winnerAppears && !db.reviews.some((r) => r.status === 'OPEN')) {
            db.reviews.push({
              id: `rev-winner`,
              createdAt: new Date(),
              updatedAt: new Date(),
              resolvedVendorId: null,
              resolvedVendorName: null,
              resolvedById: null,
              resolvedAt: null,
              resolutionNote: null,
              resolvedRfqId: null,
              ...data,
              failureReason: 'WINNER_REASON',
            });
          }
          const error: any = new Error('Unique constraint failed');
          error.code = 'P2002';
          throw error;
        }
        const row = {
          id: `rev-${++db.seq}`,
          createdAt: new Date(),
          updatedAt: new Date(),
          resolvedVendorId: null,
          resolvedVendorName: null,
          resolvedById: null,
          resolvedAt: null,
          resolutionNote: null,
          resolvedRfqId: null,
          ...data,
        };
        db.reviews.push(row);
        return row;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        const row = db.reviews.find((r) => matches(r, where));
        if (!row) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const row = db.reviews.find((r) => r.id === where.id);
        Object.assign(row, data);
        return row;
      }),
    },
    purchaseOrder: {
      findFirst: vi.fn(
        async ({ where }: any) =>
          db.livePOs.find(
            (po) =>
              po.orderId === where.orderId &&
              po.productType === where.productType &&
              where.status.in.includes(po.status),
          ) ?? null,
      ),
    },
    vendor: {
      findUnique: vi.fn(async ({ where }: any) => db.vendors.get(where.id) ?? null),
    },
    auditLog: {
      create: vi.fn(async ({ data }: any) => {
        db.audits.push(data);
        return { id: 'audit-1' };
      }),
    },
  };
  client.$transaction = async (fn: any) => fn(client);
  return { prisma: client };
});

import {
  canonicalSpec,
  closeReviewInTx,
  dismissRoutingReview,
  invalidateReviewDecisionIfSpecChanged,
  recordRoutingFailure,
  resolveRoutingReview,
} from './routing-review.service';

const ACTOR = 'admin-1';
const SPEC = {
  items: [{ productId: 'prod-1', materialCode: 'corrugated-kraft', quantity: 100 }],
  currency: 'EGP',
};

function failure(overrides: Record<string, unknown> = {}) {
  return {
    orderId: 'order-1',
    productType: 'box',
    routedVendorId: 'v-a',
    routedVendorName: 'Company v-a',
    failureReason: 'CAPABILITY_MISMATCH',
    failureDetail: 'material capability unverified',
    spec: SPEC,
    actorUserId: ACTOR,
    ...overrides,
  };
}

beforeEach(() => {
  db.reviews = [];
  db.vendors = new Map([
    ['v-a', { id: 'v-a', companyName: 'Company v-a' }],
    ['v-b', { id: 'v-b', companyName: 'Company v-b' }],
  ]);
  db.livePOs = [];
  db.audits = [];
  db.seq = 0;
  db.p2002Once = false;
  db.winnerAppears = true;
});

describe('recordRoutingFailure', () => {
  it('creates the OPEN review and its audit event on the first failure', async () => {
    const row = await recordRoutingFailure(failure());
    expect(row.status).toBe('OPEN');
    expect(row.failureReason).toBe('CAPABILITY_MISMATCH');
    expect(db.reviews).toHaveLength(1);
    expect(db.audits).toHaveLength(1);
    expect(db.audits[0].action).toBe('ROUTING_REVIEW_OPENED');
    expect(db.audits[0].userId).toBe(ACTOR);
    expect(db.audits[0].details.refreshed).toBe(false);
  });

  it('a repeated failure refreshes the same OPEN row — never a duplicate', async () => {
    const first = await recordRoutingFailure(failure());
    const second = await recordRoutingFailure(
      failure({ failureReason: 'PRICE_EXPIRED', failureDetail: 'tier lapsed' }),
    );
    expect(db.reviews).toHaveLength(1);
    expect(second.id).toBe(first.id);
    expect(second.failureReason).toBe('PRICE_EXPIRED');
    expect(db.audits).toHaveLength(2);
    expect(db.audits[1].details.refreshed).toBe(true);
  });

  it('a live PO covering the group leaves nothing to review', async () => {
    db.livePOs = [{ orderId: 'order-1', productType: 'box', status: 'draft' }];
    const row = await recordRoutingFailure(failure());
    expect(row).toBeNull();
    expect(db.reviews).toHaveLength(0);
    expect(db.audits).toHaveLength(0);
  });

  it('a P2002 from a concurrent create is retried exactly once, as the refresh', async () => {
    db.p2002Once = true;
    const row = await recordRoutingFailure(failure());
    expect(row.id).toBe('rev-winner');
    expect(row.failureReason).toBe('CAPABILITY_MISMATCH'); // refreshed with OUR failure
    expect(db.reviews).toHaveLength(1);
    expect(db.audits.some((a) => a.details.refreshed === true)).toBe(true);
  });

  it('when the retry also cannot complete, a clear error surfaces (no silent loss)', async () => {
    db.p2002Once = true;
    db.winnerAppears = false; // the race resolved without a review row to refresh
    await expect(recordRoutingFailure(failure())).rejects.toThrow(/no OPEN review/);
    expect(db.reviews).toHaveLength(0);
  });
});

describe('admin decision actions', () => {
  it('resolve records the decision on the OPEN row — status stays OPEN, nothing is approved', async () => {
    const review = await recordRoutingFailure(failure());
    const row = await resolveRoutingReview(ACTOR, review.id, {
      alternativeVendorId: 'v-b',
      note: 'try B',
    });
    expect(row.status).toBe('OPEN');
    expect(row.resolvedVendorId).toBe('v-b');
    expect(row.resolvedVendorName).toBe('Company v-b');
    expect(row.resolvedById).toBe(ACTOR);
    expect(row.resolvedAt).toBeInstanceOf(Date);
    const audit = db.audits.find((a) => a.action === 'ROUTING_REVIEW_RESOLVED');
    expect(audit.details.stage).toBe('alternative_selected');
  });

  it('resolve refuses an unknown vendor and a non-OPEN review', async () => {
    const review = await recordRoutingFailure(failure());
    await expect(
      resolveRoutingReview(ACTOR, review.id, { alternativeVendorId: 'v-404' }),
    ).rejects.toThrow(/Vendor not found/);
    await dismissRoutingReview(ACTOR, review.id, { note: 'no supplier can do this' });
    await expect(
      resolveRoutingReview(ACTOR, review.id, { alternativeVendorId: 'v-b' }),
    ).rejects.toThrow(/not open/);
  });

  it('dismiss requires a note and closes the review as DISMISSED with its audit', async () => {
    const review = await recordRoutingFailure(failure());
    await expect(dismissRoutingReview(ACTOR, review.id, {})).rejects.toThrow(/note is required/);
    const row = await dismissRoutingReview(ACTOR, review.id, { note: 'sourcing abandoned' });
    expect(row.status).toBe('DISMISSED');
    expect(row.resolutionNote).toBe('sourcing abandoned');
    expect(db.audits.some((a) => a.action === 'ROUTING_REVIEW_DISMISSED')).toBe(true);
  });
});

describe('SPEC_CHANGED invalidation', () => {
  it('a changed spec invalidates the recorded decision BEFORE evaluation, preserving it in the event', async () => {
    const review = await recordRoutingFailure(failure());
    await resolveRoutingReview(ACTOR, review.id, { alternativeVendorId: 'v-b' });
    const changed = {
      items: [{ productId: 'prod-1', materialCode: 'corrugated-kraft', quantity: 250 }],
      currency: 'EGP',
    };
    const invalidated = await invalidateReviewDecisionIfSpecChanged({
      orderId: 'order-1',
      productType: 'box',
      currentSpec: changed,
      actorUserId: ACTOR,
    });
    expect(invalidated).toBe(true);
    const row = db.reviews[0];
    expect(row.status).toBe('OPEN');
    expect(row.resolvedVendorId).toBeNull();
    expect(row.resolvedById).toBeNull();
    expect(row.spec).toEqual(canonicalSpec(changed));
    const event = db.audits.find(
      (a) => a.action === 'ROUTING_REVIEW_OPENED' && a.details.cause === 'SPEC_CHANGED',
    );
    expect(event.details.invalidatedDecision.resolvedVendorId).toBe('v-b');
  });

  it('an unchanged spec leaves the decision standing', async () => {
    const review = await recordRoutingFailure(failure());
    await resolveRoutingReview(ACTOR, review.id, { alternativeVendorId: 'v-b' });
    const invalidated = await invalidateReviewDecisionIfSpecChanged({
      orderId: 'order-1',
      productType: 'box',
      currentSpec: SPEC,
      actorUserId: ACTOR,
    });
    expect(invalidated).toBe(false);
    expect(db.reviews[0].resolvedVendorId).toBe('v-b');
  });
});

describe('closeReviewInTx — the only RESOLVED flip', () => {
  it('closes with the recorded decision intact and stage po_created', async () => {
    const review = await recordRoutingFailure(failure());
    await resolveRoutingReview(ACTOR, review.id, { alternativeVendorId: 'v-b' });
    const { prisma } = await import('../../lib/prisma');
    const id = await closeReviewInTx(prisma as any, {
      orderId: 'order-1',
      productType: 'box',
      vendorId: 'v-b',
      vendorName: 'Company v-b',
      actorUserId: ACTOR,
    });
    expect(id).toBe(review.id);
    expect(db.reviews[0].status).toBe('RESOLVED');
    const audit = db.audits.find(
      (a) => a.action === 'ROUTING_REVIEW_RESOLVED' && a.details.stage === 'po_created',
    );
    expect(audit.details.decisionRecorded).toBe(true);
  });

  it('closes without a prior decision, recording the closure actor and decisionRecorded: false', async () => {
    await recordRoutingFailure(failure());
    const { prisma } = await import('../../lib/prisma');
    await closeReviewInTx(prisma as any, {
      orderId: 'order-1',
      productType: 'box',
      vendorId: 'v-b',
      vendorName: 'Company v-b',
      actorUserId: ACTOR,
    });
    const row = db.reviews[0];
    expect(row.status).toBe('RESOLVED');
    expect(row.resolvedVendorId).toBe('v-b');
    expect(row.resolvedById).toBe(ACTOR);
    expect(row.resolvedAt).toBeInstanceOf(Date);
    const audit = db.audits.find(
      (a) => a.action === 'ROUTING_REVIEW_RESOLVED' && a.details.stage === 'po_created',
    );
    expect(audit.details.decisionRecorded).toBe(false);
  });

  it('no OPEN review: returns null and writes nothing', async () => {
    const { prisma } = await import('../../lib/prisma');
    const id = await closeReviewInTx(prisma as any, {
      orderId: 'order-1',
      productType: 'box',
      vendorId: 'v-b',
      vendorName: 'Company v-b',
      actorUserId: ACTOR,
    });
    expect(id).toBeNull();
    expect(db.audits).toHaveLength(0);
  });
});
