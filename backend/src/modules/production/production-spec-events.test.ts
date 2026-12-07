// Mission Stage 5B — D6 specification-snapshot start gate + D7
// production/sample event foundation. Mocked-Prisma tests in the
// repo's conventions (decision logic only, NOT real queries or
// HTTP): the fakes return the stored rows, and the REAL
// production service, sample service and production-event
// service must refuse unverified starts and record exactly the
// events of the operations that happened. The same legs are
// executed against the fully real module set by the Stage-5B
// stub harness (~/workspace/packagepro-mission/stage5/rig-5b),
// which is the behavioural evidence in the authoring sandbox
// (this repo's backend vitest cannot run there — no backend
// node_modules, Prisma engine downloads prohibited); this file
// is the in-repo regression artefact.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';

const sha256 = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');
const PRINT_BYTES = Buffer.from('APPROVED-PRINT-FILE-BYTES-V1');
const PRINT_URL = 'snap://appr-1/print.pdf';

const state = vi.hoisted(() => ({
  approval: null as any,
  design: null as any,
  order: null as any,
  items: [] as any[],
  po: null as any,
  production: null as any,
  sample: null as any,
  audit: [] as any[],
  bytesTampered: false,
}));

function designRow() {
  return {
    id: 'design-1', orderId: 'ord-1',
    designData: { model: { material: 'cardboard-kraft' }, layers: [{ type: 'art', print: 'offset-4c' }] },
    productId: 'prod-1', variantId: null, sku: 'SKU-1',
    designConfig: { finish: 'matte' },
  };
}

vi.mock('../../lib/prisma', () => {
  const prisma: any = {
    purchaseOrder: {
      findUnique: async ({ where }: any) =>
        state.po && (where.id === state.po.id || where.poId === state.po.id) ? state.po : null,
    },
    approvalRequest: {
      findFirst: async () => state.approval,
    },
    order: {
      findUnique: async () => state.order,
      findUniqueOrThrow: async () => ({
        ...state.order,
        items: state.items,
        design: state.design,
      }),
      update: async ({ data }: any) => {
        Object.assign(state.order, data);
        return state.order;
      },
    },
    vendor: {
      findUnique: async ({ where }: any) =>
        where.userId === 'u-vA' ? { id: 'v-A' } : null,
    },
    production: {
      findUnique: async () =>
        state.production && state.production.poId === state.po?.id
          ? { ...state.production, purchaseOrder: { ...state.po, order: state.order }, vendor: { id: 'v-A' } }
          : null,
      findUniqueOrThrow: async () => ({
        ...state.production,
        purchaseOrder: { ...state.po, order: state.order },
        vendor: { id: 'v-A' },
      }),
      create: async ({ data }: any) => {
        state.production = { id: 'run-1', notes: null, completedAt: null, ...data };
        return state.production;
      },
      update: async ({ data }: any) => {
        Object.assign(state.production, data);
        return state.production;
      },
    },
    sample: {
      findUnique: async () => state.sample,
      findUniqueOrThrow: async () => ({
        ...state.sample,
        production: {
          id: 'run-1', poId: 'po-1', vendorId: 'v-A', status: 'sample_production',
          purchaseOrder: { id: 'po-1', orderId: 'ord-1', order: state.order },
        },
      }),
      update: async ({ data }: any) => {
        Object.assign(state.sample, data);
        return state.sample;
      },
      create: async ({ data }: any) => {
        state.sample = { id: 'sample-1', ...data };
        return state.sample;
      },
    },
    auditLog: {
      create: async ({ data }: any) => {
        const row = { id: `audit-${state.audit.length + 1}`, createdAt: new Date(), ...data };
        state.audit.push(row);
        return row;
      },
      findMany: async () => state.audit,
    },
    $queryRaw: async () => [],
    $transaction: async (cb: any) => cb(prisma),
  };
  return { prisma };
});

vi.mock('../orders/approval.service', () => ({
  approvalService: {
    verifyBytes: async (request: any) => {
      const pairs: Array<[string | null, string | null]> = [
        [request.printSnapshotUrl, request.printSha256],
        [request.dielineSnapshotUrl, request.dielineSha256],
        [request.proofUrl, request.proofSha256],
      ];
      for (const [url, hash] of pairs) {
        if (!url && !hash) continue;
        if (!url || !hash || state.bytesTampered || sha256(PRINT_BYTES) !== hash) {
          const { ConflictError } = await import('../../utils/errors');
          throw new ConflictError(
            'Approved snapshot bytes are unavailable or changed; manual review required',
          );
        }
      }
    },
  },
}));

vi.mock('../notifications/notifications.service', () => ({
  notificationService: {
    createIfUnseenInTx: async () => ({ status: 'skipped', notification: null }),
  },
}));
vi.mock('../notifications/notification-hub', () => ({
  notificationHub: { publish: () => undefined },
}));

import { productionService } from './production.service';
import { sampleService } from '../samples/sample.service';
import {
  recordProductionEvent,
  recordVendorCommunication,
  PRODUCTION_EVENT_ACTIONS,
} from '../production-events/production-event.service';
import { approvalContentHash } from '../orders/approval-snapshot';
import { prisma } from '../../lib/prisma';

const VA = { userId: 'u-vA', role: 'VENDOR' };
const ADMIN = { userId: 'u-admin', role: 'ADMIN' };

function seedWorld() {
  state.design = designRow();
  state.approval = {
    id: 'appr-1', orderId: 'ord-1', designId: 'design-1', status: 'approved',
    contentHash: approvalContentHash(state.design),
    designSnapshot: {
      designData: state.design.designData, productId: 'prod-1',
      variantId: null, sku: 'SKU-1', designConfig: { finish: 'matte' },
    },
    printFileId: 'file-print', printSha256: sha256(PRINT_BYTES),
    printSnapshotUrl: PRINT_URL,
    dielineFileId: null, dielineSha256: null, dielineSnapshotUrl: null,
    proofFileId: null, proofSha256: null, proofUrl: null,
  };
  state.order = {
    id: 'ord-1', customerId: 'cust-1', orderNumber: 'ORD-1',
    status: 'vendor_confirmed', currency: 'EGP',
    customer: { userId: 'u-cust' },
  };
  state.items = [{
    id: 'oi-1', orderId: 'ord-1', productType: 'box', quantity: 100,
    dimensions: { length: 200, width: 150, height: 100, unit: 'mm' },
    material: 'kraft', productId: 'prod-1', variantId: null, sku: 'SKU-1',
    config: {}, designId: 'design-1',
  }];
  state.po = {
    id: 'po-1', orderId: 'ord-1', vendorId: 'v-A', poNumber: 'PO-1',
    productType: 'box', status: 'confirmed',
    printFileUrl: PRINT_URL, dielineFileUrl: null,
    costSpec: {
      engine: 'supplier-cost',
      items: [{ productId: 'prod-1', materialCode: 'kraft', quantity: 100 }],
    },
    order: state.order,
  };
  state.production = null;
  state.sample = null;
  state.audit = [];
  state.bytesTampered = false;
}

beforeEach(seedWorld);

describe('D6 — production start verifies the approved specification snapshot', () => {
  it('starts when the snapshot binding verifies, and records PRODUCTION_STARTED', async () => {
    const run = await productionService.startProduction('po-1', VA);
    expect(run.status).toBe('in_progress');
    const started = state.audit.filter((r) => r.action === 'PRODUCTION_STARTED');
    expect(started).toHaveLength(1);
    expect(started[0].details.approvalId).toBe('appr-1');
    expect(started[0].details.contentHash).toBe(state.approval.contentHash);
  });

  it('refuses with SPEC_SNAPSHOT_MISSING when no approval binds the PO', async () => {
    state.approval = null;
    await expect(productionService.startProduction('po-1', VA)).rejects.toMatchObject({
      reason: 'SPEC_SNAPSHOT_MISSING',
    });
    expect(state.production).toBeNull();
    expect(state.audit).toHaveLength(0);
  });

  it('refuses with SPEC_SNAPSHOT_MISSING when the approval is not approved', async () => {
    state.approval = { ...state.approval, status: 'pending' };
    await expect(productionService.startProduction('po-1', VA)).rejects.toMatchObject({
      reason: 'SPEC_SNAPSHOT_MISSING',
    });
  });

  it('refuses with SPEC_SNAPSHOT_MISMATCH when the design changed after approval', async () => {
    state.design = { ...state.design, designData: { model: { material: 'other' }, layers: [] } };
    await expect(productionService.startProduction('po-1', VA)).rejects.toMatchObject({
      reason: 'SPEC_SNAPSHOT_MISMATCH',
    });
    expect(state.production).toBeNull();
  });

  it('refuses with SPEC_SNAPSHOT_MISMATCH when the PO file binding was re-pointed', async () => {
    state.po = { ...state.po, printFileUrl: 'https://files.test/substituted.pdf' };
    await expect(productionService.startProduction('po-1', VA)).rejects.toMatchObject({
      reason: 'SPEC_SNAPSHOT_MISMATCH',
    });
  });

  it('refuses with SPEC_SNAPSHOT_MISMATCH when order lines diverge from the frozen record', async () => {
    state.items = [{ ...state.items[0], quantity: 250 }];
    await expect(productionService.startProduction('po-1', VA)).rejects.toMatchObject({
      reason: 'SPEC_SNAPSHOT_MISMATCH',
    });
  });

  it('refuses with SPEC_SNAPSHOT_MISMATCH when the snapshot file bytes changed', async () => {
    state.bytesTampered = true;
    await expect(productionService.startProduction('po-1', VA)).rejects.toMatchObject({
      reason: 'SPEC_SNAPSHOT_MISMATCH',
    });
    expect(state.production).toBeNull();
  });

  it('a repeat start observes the run without re-verifying or re-emitting', async () => {
    const first = await productionService.startProduction('po-1', VA);
    state.design = { ...state.design, designData: { model: { material: 'tampered' }, layers: [] } };
    const second = await productionService.startProduction('po-1', VA);
    expect(second.id).toBe(first.id);
    expect(state.audit.filter((r) => r.action === 'PRODUCTION_STARTED')).toHaveLength(1);
  });
});

describe('D7 — production event service', () => {
  it('carries exactly the nine allowlisted actions', () => {
    expect(PRODUCTION_EVENT_ACTIONS).toHaveLength(9);
  });

  it('refuses an action outside the allowlist', async () => {
    await expect(
      recordProductionEvent(prisma, {
        actor: ADMIN, action: 'QUOTE_ISSUED' as any, orderId: 'ord-1',
      }),
    ).rejects.toThrow(/allowlist/);
  });

  it('refuses money-shaped metadata at any depth', async () => {
    await expect(
      recordProductionEvent(prisma, {
        actor: ADMIN, action: 'PRODUCTION_STARTED', orderId: 'ord-1',
        details: { nested: { vendorCost: 1 } },
      }),
    ).rejects.toThrow(/may not carry/);
    expect(state.audit).toHaveLength(0);
  });

  it('records a vendor communication with validated linkage', async () => {
    const event = await recordVendorCommunication(
      prisma,
      ADMIN,
      { channel: 'whatsapp', vendorId: 'v-A', poId: 'po-1', summary: 'Called about the timeline.' },
    );
    expect(event.action).toBe('VENDOR_COMMUNICATION_RECORDED');
    expect(event.userId).toBe('u-admin');
    expect(event.details.manualLog).toBe(true);
    expect(event.details.orderId).toBe('ord-1');
  });

  it("refuses a communication naming another vendor's PO", async () => {
    await expect(
      recordVendorCommunication(prisma, ADMIN, {
        channel: 'email', vendorId: 'v-B', poId: 'po-1', summary: 'cross-vendor',
      }),
    ).rejects.toThrow(/different vendor/);
  });
});

describe('D7 — sample review events', () => {
  it('approve emits SAMPLE_APPROVED once; the same-decision retry emits nothing', async () => {
    state.sample = {
      id: 'sample-1', productionId: 'run-1', submissionId: 'sub-1',
      status: 'pending', photoUrls: [], reviewedBy: null, reviewedAt: null,
    };
    state.production = {
      id: 'run-1', poId: 'po-1', vendorId: 'v-A', status: 'sample_production',
      progressPercent: 20,
    };
    await sampleService.approveSample('sample-1', 'u-admin', 'sub-1', ADMIN);
    await sampleService.approveSample('sample-1', 'u-admin', 'sub-1', ADMIN);
    expect(state.audit.filter((r) => r.action === 'SAMPLE_APPROVED')).toHaveLength(1);
    expect(
      state.audit.filter(
        (r) => r.action === 'PRODUCTION_STATUS_CHANGED' && r.details.via === 'sample_approved',
      ),
    ).toHaveLength(1);
  });
});
