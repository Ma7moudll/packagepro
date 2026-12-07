// Mission Stage 5D — rework workflow & production recovery.
// Mocked-Prisma tests in the repo's conventions: the pure
// quantity validators, the metrics computation over a fake db,
// and the ReworkService lifecycle (transitions, assignment,
// reassignment, projections) against an in-memory store. The
// same legs are executed against the fully real module set by
// the Stage-5D stub harness
// (~/workspace/packagepro-mission/stage5/rig-5d), which is the
// behavioural evidence in the authoring sandbox (this repo's
// backend vitest cannot run there — no backend node_modules,
// Prisma engine downloads prohibited); this file is the in-repo
// regression artefact.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = vi.hoisted(() => ({
  rework: new Map<string, any>(),
  productions: new Map<string, any>(),
  pos: new Map<string, any>(),
  orders: new Map<string, any>(),
  vendors: new Map<string, any>(),
  audit: [] as any[],
}));

vi.mock('../../lib/prisma', () => {
  const matches = (row: any, where: any = {}) =>
    Object.entries(where).every(([key, value]) => {
      if (value === undefined) return true;
      if (value && typeof value === 'object' && 'in' in value)
        return value.in.includes(row[key]);
      return row[key] === value;
    });
  const withIncludes = (model: string, row: any, include: any) => {
    if (!row || !include) return row;
    const out = { ...row };
    if (model === 'production' && include.purchaseOrder) {
      const po = state.pos.get(row.poId);
      out.purchaseOrder = po
        ? withIncludes('purchaseOrder', po, include.purchaseOrder.include)
        : null;
    }
    if (model === 'purchaseOrder' && include.order) {
      out.order = state.orders.get(row.orderId) ?? null;
    }
    return out;
  };
  const delegate = (map: Map<string, any>, model: string) => ({
    findUnique: async ({ where, include }: any) => {
      const row = [...map.values()].find((r) => matches(r, where)) ?? null;
      return withIncludes(model, row, include);
    },
    findUniqueOrThrow: async (args: any) => {
      const row = await delegate(map, model).findUnique(args);
      if (!row) throw new Error('not found');
      return row;
    },
    findFirst: async ({ where }: any) =>
      [...map.values()].find((r) => matches(r, where)) ?? null,
    findMany: async ({ where, orderBy }: any = {}) => {
      let rows = [...map.values()].filter((r) => matches(r, where));
      if (orderBy?.createdAt === 'asc')
        rows.sort((a, b) => a.createdAt - b.createdAt);
      if (orderBy?.createdAt === 'desc')
        rows.sort((a, b) => b.createdAt - a.createdAt);
      return rows;
    },
    create: async ({ data }: any) => {
      const row = {
        id: `${model}-${map.size + 1}`,
        createdAt: new Date(),
        updatedAt: new Date(),
        ...data,
      };
      map.set(row.id, row);
      return row;
    },
    update: async ({ where, data, include }: any) => {
      const row = [...map.values()].find((r) => matches(r, where));
      Object.assign(row, data);
      return withIncludes(model, row, include);
    },
  });
  const prismaMock: any = {
    reworkRecord: delegate(state.rework, 'reworkRecord'),
    production: delegate(state.productions, 'production'),
    purchaseOrder: delegate(state.pos, 'purchaseOrder'),
    order: delegate(state.orders, 'order'),
    vendor: delegate(state.vendors, 'vendor'),
    auditLog: {
      create: async ({ data }: any) => {
        state.audit.push(data);
        return data;
      },
      findMany: async () => state.audit,
    },
    $queryRaw: async () => [],
    $transaction: async (fn: any) => fn(prismaMock),
  };
  return { prisma: prismaMock };
});

import {
  ReworkService,
  validateDecisionQuantities,
  validateOutcomeQuantities,
} from './rework.service';
import { computeReworkMetrics } from './rework-metrics.service';

const ADMIN = { userId: 'u-admin', role: 'ADMIN' };
const VA = { userId: 'u-vA', role: 'VENDOR' };
const VB = { userId: 'u-vB', role: 'VENDOR' };

function seedWorld() {
  state.rework.clear();
  state.productions.clear();
  state.pos.clear();
  state.orders.clear();
  state.vendors.clear();
  state.audit.length = 0;
  state.vendors.set('vA', { id: 'vA', userId: 'u-vA' });
  state.vendors.set('vB', { id: 'vB', userId: 'u-vB' });
  state.orders.set('ord-1', { id: 'ord-1', status: 'quality_check' });
  state.pos.set('po-1', {
    id: 'po-1', orderId: 'ord-1', vendorId: 'vA', productType: 'box',
  });
  state.productions.set('run-1', {
    id: 'run-1', poId: 'po-1', vendorId: 'vA', status: 'quality_review',
  });
  state.rework.set('rw-1', {
    id: 'rw-1', decisionId: 'dec-1', productionId: 'run-1', poId: 'po-1',
    orderId: 'ord-1', reason: 'defects', status: 'REQUESTED', cycle: 1,
    producedQuantity: 500, defectiveQuantity: 120, requiredQuantity: 100,
    reworkedQuantity: null, acceptedQuantity: null, rejectedQuantity: null,
    assignedVendorId: 'vA',
    assignmentHistory: [
      { fromVendorId: null, toVendorId: 'vA', actorId: 'u-admin', reason: 'originating decision', at: 'x' },
    ],
    createdAt: new Date(), updatedAt: new Date(),
  });
}

describe('quantity validators', () => {
  it('refuses defective above produced and negative quantities', () => {
    expect(() =>
      validateDecisionQuantities({ producedQuantity: 500, defectiveQuantity: 600 }),
    ).toThrow(/exceeds the quantity produced/);
    expect(() =>
      validateDecisionQuantities({ producedQuantity: 500, requiredQuantity: -1 }),
    ).toThrow(/non-negative/);
  });

  it('refuses outcome quantities that exceed the reworked total', () => {
    expect(() =>
      validateOutcomeQuantities(
        { producedQuantity: 500, reworkedQuantity: 100 },
        { acceptedQuantity: 90, rejectedQuantity: 20 },
      ),
    ).toThrow(/exceed the quantity actually reworked/);
    expect(() =>
      validateOutcomeQuantities(
        { producedQuantity: 500, reworkedQuantity: 100 },
        { acceptedQuantity: 90, rejectedQuantity: 10 },
      ),
    ).not.toThrow();
  });
});

describe('ReworkService lifecycle', () => {
  beforeEach(seedWorld);
  const svc = new ReworkService();

  it('the assigned vendor starts and completes; transitions are guarded', async () => {
    await expect(svc.startRework('rw-1', VB)).rejects.toThrow(/not assigned/);
    const started = await svc.startRework('rw-1', VA);
    expect(started.status).toBe('IN_PROGRESS');
    await expect(svc.startRework('rw-1', VA)).rejects.toThrow(/cannot be started/);
    await expect(
      svc.completeRework('rw-1', { reworkedQuantity: 110 }, VA),
    ).rejects.toThrow(/justification/);
    const done = await svc.completeRework(
      'rw-1',
      { reworkedQuantity: 110, overRequiredJustification: 'spares' },
      VA,
    );
    expect(done.status).toBe('COMPLETED');
    expect(done.overRequiredJustification).toBe('spares');
    // No close operation exists on the service at all.
    expect((svc as any).closeRework).toBeUndefined();
    expect((svc as any).deleteRework).toBeUndefined();
  });

  it('reassignment is admin-only, reasoned and append-only', async () => {
    await expect(
      svc.reassignRework('rw-1', { vendorId: 'vB', reason: 'capacity' }, VA),
    ).rejects.toThrow(/Only an admin/);
    const moved = await svc.reassignRework(
      'rw-1', { vendorId: 'vB', reason: 'capacity' }, ADMIN);
    expect(moved.assignedVendorId).toBe('vB');
    expect(moved.assignmentHistory).toHaveLength(2);
    expect(moved.assignmentHistory[0].toVendorId).toBe('vA');
    await expect(svc.startRework('rw-1', VA)).rejects.toThrow(/not assigned/);
    const started = await svc.startRework('rw-1', VB);
    expect(started.status).toBe('IN_PROGRESS');
  });

  it('vendor reads are projected: no attribution, no history, no actor ids', async () => {
    const view = await svc.getRework('rw-1', VA);
    expect(view.defectiveQuantity).toBe(120);
    expect(view.proposedResponsibleParty).toBeUndefined();
    expect(view.assignmentHistory).toBeUndefined();
    await expect(svc.getRework('rw-1', VB)).rejects.toThrow(/not assigned/);
  });
});

describe('rework metrics', () => {
  it('counts incomplete-quantity records separately and never as zero', async () => {
    const db = {
      production: {
        findMany: async () => [
          { id: 'run-1', vendorId: 'vA' },
          { id: 'run-2', vendorId: 'vA' },
        ],
      },
      reworkRecord: {
        findMany: async () => [
          {
            productionId: 'run-1', status: 'CLOSED_ACCEPTED', cycle: 1,
            defectiveQuantity: 10, affectedQuantity: null,
            reworkedQuantity: 10, acceptedQuantity: 10,
            reinspectionId: 'i-2', defectType: 'print',
          },
          {
            productionId: 'run-2', status: 'REQUESTED', cycle: 1,
            defectiveQuantity: null, affectedQuantity: null,
            reworkedQuantity: null, acceptedQuantity: null,
            reinspectionId: null, defectType: null,
          },
        ],
      },
    };
    const m = await computeReworkMetrics(db);
    expect(m.totalRuns).toBe(2);
    expect(m.runsNeedingRework).toBe(2);
    expect(m.totalAffectedQuantity).toBe(10);
    expect(m.incompleteQuantityRecords.affected).toBe(1);
    expect(m.firstReinspectionSuccessRate).toBe(1);
    expect(m.definitions.runReworkRate).toContain('/');
  });
});
