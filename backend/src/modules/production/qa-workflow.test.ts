// Mission Stage 5C — production QA workflow & quality decisions.
// Mocked-Prisma tests in the repo's conventions (decision logic
// only, NOT real queries or HTTP): the fakes return the stored
// rows, and the REAL QA service + the REAL D1 derivation must
// persist inspections, refuse incomplete checklists, keep
// decisions final, gate conditional acceptance on the customer's
// recorded approval (D3), complete production exactly once, and
// derive the multi-PO order status from every PO's own state.
// The same legs are executed against the fully real module set
// by the Stage-5C stub harness
// (~/workspace/packagepro-mission/stage5/rig-5c), which is the
// behavioural evidence in the authoring sandbox (this repo's
// backend vitest cannot run there — no backend node_modules,
// Prisma engine downloads prohibited); this file is the in-repo
// regression artefact.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const state = vi.hoisted(() => ({
  seq: 0,
  orders: new Map<string, any>(),
  customers: new Map<string, any>(),
  pos: new Map<string, any>(),
  productions: new Map<string, any>(),
  vendors: new Map<string, any>(),
  inspections: new Map<string, any>(),
  decisions: new Map<string, any>(),
  approvals: new Map<string, any>(),
  rework: new Map<string, any>(),
  audit: [] as any[],
}));

vi.mock('../../lib/prisma', () => {
  const matches = (row: any, where: any = {}) =>
    Object.entries(where).every(([key, value]) =>
      value === undefined
        ? true
        : value === null
          ? row[key] == null
          : row[key] === value,
    );
  const sortDesc = (rows: any[], orderBy: any) => {
    if (!orderBy?.createdAt) return rows;
    const dir = orderBy.createdAt === 'desc' ? -1 : 1;
    return [...rows].sort(
      (a, b) => dir * (a.createdAt.getTime() - b.createdAt.getTime()),
    );
  };
  const attach = (model: string, row: any, include: any) => {
    if (!row || !include) return row;
    const out = { ...row };
    if (model === 'production' && include.purchaseOrder) {
      const po = state.pos.get(row.poId);
      out.purchaseOrder = po
        ? attach('purchaseOrder', po, include.purchaseOrder.include)
        : null;
    }
    if (model === 'purchaseOrder' && include.order) {
      out.order = attach('order', state.orders.get(row.orderId), include.order.include);
    }
    if (model === 'purchaseOrder' && include.production) {
      out.production =
        [...state.productions.values()].find((p) => p.poId === row.id) ?? null;
    }
    if (model === 'order' && include.customer) {
      out.customer = state.customers.get(row.customerId) ?? null;
    }
    if (model === 'qualityDecision' && include.order) {
      out.order = attach('order', state.orders.get(row.orderId), include.order.include);
    }
    return out;
  };
  const delegate = (model: string, map: Map<string, any>) => ({
    create: async ({ data }: any) => {
      const now = new Date(Date.now() + ++state.seq);
      const row = { id: `row-${++state.seq}`, createdAt: now, updatedAt: now, ...data };
      map.set(row.id, row);
      return row;
    },
    findUnique: async ({ where, include }: any) => {
      const row = [...map.values()].find((r) => matches(r, where));
      return row ? attach(model, row, include) : null;
    },
    findUniqueOrThrow: async ({ where, include }: any) => {
      const row = [...map.values()].find((r) => matches(r, where));
      if (!row) throw new Error(`record not found in ${model}`);
      return attach(model, row, include);
    },
    findFirst: async ({ where, orderBy }: any) => {
      const rows = sortDesc([...map.values()].filter((r) => matches(r, where)), orderBy);
      return rows[0] ?? null;
    },
    findMany: async ({ where, orderBy, include }: any) =>
      sortDesc([...map.values()].filter((r) => matches(r, where)), orderBy).map(
        (r) => attach(model, r, include),
      ),
    update: async ({ where, data }: any) => {
      const row = [...map.values()].find((r) => matches(r, where));
      if (!row) throw new Error(`record missing in ${model}`);
      Object.assign(row, data);
      return row;
    },
  });
  const prisma: any = {
    order: delegate('order', state.orders),
    customer: delegate('customer', state.customers),
    purchaseOrder: delegate('purchaseOrder', state.pos),
    production: delegate('production', state.productions),
    vendor: delegate('vendor', state.vendors),
    qualityInspection: delegate('qualityInspection', state.inspections),
    qualityDecision: delegate('qualityDecision', state.decisions),
    qualityCustomerApproval: delegate('qualityCustomerApproval', state.approvals),
    reworkRecord: delegate('reworkRecord', state.rework),
    auditLog: {
      create: async ({ data }: any) => {
        const row = { id: `audit-${++state.seq}`, createdAt: new Date(), ...data };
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

import { QAService, QA_CHECKLIST_V1 } from './qa.service';
import {
  deriveOrderStatus,
  derivePOState,
  unapprovedProductConditions,
  conditionTextHash,
} from './order-fulfilment';

const ADMIN = { userId: 'u-admin', role: 'ADMIN' };
const VENDOR = { userId: 'u-vA', role: 'VENDOR' };
const CUSTOMER = { userId: 'u-cust', role: 'CUSTOMER' };

const ALL_PASS = QA_CHECKLIST_V1.items.map((item) => ({
  key: item.key,
  result: 'pass' as const,
}));

function seedRun(orderStatus = 'quality_check') {
  state.customers.set('cust-1', { id: 'cust-1', userId: 'u-cust' });
  state.orders.set('ord-1', {
    id: 'ord-1', status: orderStatus, customerId: 'cust-1',
  });
  state.vendors.set('v-A', { id: 'v-A', userId: 'u-vA' });
  state.pos.set('po-1', {
    id: 'po-1', orderId: 'ord-1', vendorId: 'v-A', status: 'confirmed',
    productType: 'box', createdAt: new Date(),
  });
  state.productions.set('run-1', {
    id: 'run-1', poId: 'po-1', vendorId: 'v-A', status: 'quality_review',
    progressPercent: 100,
  });
}

async function submittedInspection(svc: QAService, runId = 'run-1') {
  const draft = await svc.createInspection(runId, { items: ALL_PASS }, ADMIN);
  return svc.submitInspection(draft.id, ADMIN);
}

beforeEach(() => {
  state.seq = 0;
  for (const map of [
    state.orders, state.customers, state.pos, state.productions,
    state.vendors, state.inspections, state.decisions, state.approvals,
    state.rework,
  ]) map.clear();
  state.audit = [];
});

describe('D1 derivation (pure)', () => {
  it('maps the priority table', () => {
    expect(deriveOrderStatus(['complete'])).toBe('ready_to_ship');
    expect(deriveOrderStatus(['complete', 'in_production'])).toBe('in_production');
    expect(deriveOrderStatus(['complete', 'in_quality_review'])).toBe('quality_check');
    expect(deriveOrderStatus(['complete', 'quality_rejected'])).toBe('quality_check');
    expect(deriveOrderStatus(['complete', 'rework_required'])).toBe('quality_check');
    expect(deriveOrderStatus(['complete', 'open'])).toBe('vendor_confirmed');
    expect(deriveOrderStatus(['excluded', 'complete'])).toBe('ready_to_ship');
    expect(deriveOrderStatus(['excluded'])).toBeNull();
  });

  it('derives a rejected PO as blocked until a newer PO supersedes it', () => {
    const base = {
      production: null, latestDecision: null, decisionApprovals: [],
    };
    const rejected = {
      id: 'po-old', status: 'rejected', productType: 'box',
      createdAt: new Date('2026-01-01'),
    };
    expect(
      derivePOState({ ...base, po: rejected, siblings: [rejected] }),
    ).toBe('blocked');
    const newer = {
      id: 'po-new', status: 'confirmed', productType: 'box',
      createdAt: new Date('2026-02-01'),
    };
    expect(
      derivePOState({ ...base, po: rejected, siblings: [rejected, newer] }),
    ).toBe('excluded');
  });

  it('binds a customer approval to decision + condition + exact wording', () => {
    const decision: any = {
      id: 'dec-1',
      conditions: [{ id: 'c1', text: 'Logo sits 2mm left', affectsDeliveredProduct: true }],
    };
    const good = [{
      decisionId: 'dec-1', conditionId: 'c1',
      conditionTextHash: conditionTextHash('Logo sits 2mm left'),
    }];
    expect(unapprovedProductConditions(decision, good)).toHaveLength(0);
    expect(unapprovedProductConditions(decision, [])).toHaveLength(1);
    const otherWording = [{
      decisionId: 'dec-1', conditionId: 'c1',
      conditionTextHash: conditionTextHash('Logo sits 3mm left'),
    }];
    expect(unapprovedProductConditions(decision, otherWording)).toHaveLength(1);
    const otherDecision = [{ ...good[0], decisionId: 'dec-0' }];
    expect(unapprovedProductConditions(decision, otherDecision)).toHaveLength(1);
  });
});

describe('QA workflow (service, mocked prisma)', () => {
  it('persists the checklist, refuses an incomplete submission, then completes exactly once', async () => {
    seedRun();
    const svc = new QAService();
    const draft = await svc.createInspection('run-1', {
      items: [{ key: 'packaging', result: 'pass' }],
    }, ADMIN);
    expect(draft.status).toBe('DRAFT');
    expect(draft.items.find((i: any) => i.key === 'packaging').result).toBe('pass');
    expect(draft.items.find((i: any) => i.key === 'print_quality').result).toBeNull();
    await expect(svc.submitInspection(draft.id, ADMIN)).rejects.toMatchObject({
      reason: 'QA_INSPECTION_INCOMPLETE',
    });
    await svc.updateInspectionItems(draft.id, ALL_PASS, ADMIN);
    const submitted = await svc.submitInspection(draft.id, ADMIN);
    expect(submitted.status).toBe('SUBMITTED');
    const decision = await svc.recordDecision(draft.id, { disposition: 'PASSED' }, ADMIN);
    expect(decision.disposition).toBe('PASSED');
    const done = await svc.completeQA('run-1', ADMIN);
    expect(done.alreadyCompleted).toBe(false);
    expect(state.productions.get('run-1').status).toBe('completed');
    expect(state.orders.get('ord-1').status).toBe('ready_to_ship');
    const actions = state.audit.map((a) => a.action);
    expect(actions).toContain('QA_APPROVED');
    expect(actions).toContain('PRODUCTION_COMPLETED');
    expect(actions).toContain('ORDER_READY_FOR_SHIPPING');
    const auditCount = state.audit.length;
    const again = await svc.completeQA('run-1', ADMIN);
    expect(again.alreadyCompleted).toBe(true);
    expect(state.audit.length).toBe(auditCount);
    expect(state.decisions.size).toBe(1);
  });

  it('refuses vendor QA writes and a second decision on one inspection', async () => {
    seedRun();
    const svc = new QAService();
    await expect(
      svc.createInspection('run-1', {}, VENDOR),
    ).rejects.toThrow(/Only an admin/);
    const submitted = await submittedInspection(svc);
    await expect(
      svc.recordDecision(submitted.id, { disposition: 'PASSED' }, VENDOR),
    ).rejects.toThrow(/Only an admin/);
    await svc.recordDecision(submitted.id, { disposition: 'PASSED' }, ADMIN);
    await expect(
      svc.recordDecision(submitted.id, { disposition: 'REJECTED', reason: 'x' }, ADMIN),
    ).rejects.toThrow(/already has a final quality decision/);
    await expect(
      svc.recordDecision(submitted.id, { disposition: 'PENDING_INSPECTION' }, ADMIN),
    ).rejects.toThrow(/not a decision outcome/);
  });

  it('gates a product-affecting conditional acceptance on the customer approval (D3)', async () => {
    seedRun();
    const svc = new QAService();
    const submitted = await submittedInspection(svc);
    const decision = await svc.recordDecision(submitted.id, {
      disposition: 'CONDITIONALLY_ACCEPTED',
      reason: 'Minor print offset, within the agreed tolerance if the customer accepts it',
      conditions: [
        { text: 'Logo sits 2mm left of centre', affectsDeliveredProduct: true },
        { text: 'Inner flap glue line visible on opening', affectsDeliveredProduct: false },
      ],
    }, ADMIN);
    await expect(svc.completeQA('run-1', ADMIN)).rejects.toMatchObject({
      reason: 'QA_CUSTOMER_APPROVAL_REQUIRED',
    });
    // An admin-recorded approval without evidence is not an approval.
    await expect(
      svc.recordCustomerApproval(decision.id, 'c1', { channel: 'admin_recorded_whatsapp' }, ADMIN),
    ).rejects.toThrow(/evidence reference/);
    // The order's own customer approves through the portal path.
    const approval = await svc.recordCustomerApproval(decision.id, 'c1', {}, CUSTOMER);
    expect(approval.channel).toBe('portal');
    expect(approval.customerUserId).toBe('u-cust');
    const done = await svc.completeQA('run-1', ADMIN);
    expect(done.orderStatus).toBe('ready_to_ship');
  });

  it('opens a rework record on REWORK_REQUIRED and links the follow-up inspection (D9)', async () => {
    seedRun();
    const svc = new QAService();
    const submitted = await submittedInspection(svc);
    const decision = await svc.recordDecision(submitted.id, {
      disposition: 'REWORK_REQUIRED',
      reason: 'Print registration off on the front panel',
      rework: { affectedQuantity: 400, affectedScope: 'Front-panel sheets' },
    }, ADMIN);
    expect(state.rework.size).toBe(1);
    const record: any = [...state.rework.values()][0];
    expect(record.decisionId).toBe(decision.id);
    expect(record.affectedQuantity).toBe(400);
    expect(record.reinspectionId).toBeNull();
    await expect(svc.completeQA('run-1', ADMIN)).rejects.toMatchObject({
      reason: 'QA_DECISION_REQUIRED',
    });
    const followUp = await svc.createInspection('run-1', { items: ALL_PASS }, ADMIN);
    expect(followUp.previousInspectionId).toBe(submitted.id);
    expect(record.reinspectionId).toBe(followUp.id);
    expect(record.reinspectedAt).toBeTruthy();
  });
});
