// Phase 4.1.1 — runtime regression tests for rework.controller.ts.
//
// D1: on the base (ae16eb3) this file cannot even load the
// controller — it imports '../../middleware/rbac.middleware'
// (the real module is '../../middleware/rbac') and
// 'handleControllerError' from '../../utils/controller-error',
// which exists nowhere. The delivered backend did not boot.
// The import at the top of this file IS the D1 regression leg.
//
// D2: on the base every handler called requireRoles WITHOUT
// await, so the "user" handed to the services was a pending
// Promise (actor.role / actor.userId === undefined) and every
// execution endpoint refused every caller, while an
// unauthenticated metrics request fell through to the metrics
// computation and its rejected promise crashed the server.
// The legs below pin the resolved-actor contract: the services
// must receive the resolved user object, unauthenticated and
// wrong-role callers must be refused BEFORE any service runs,
// and no permission check is weakened to make that true.
//
// Auth is stubbed at the auth.middleware seam only (the role
// gate under test — rbac.requireRoles — is the real module);
// JWT verification itself is covered by the auth suites and by
// the live HTTP legs. The rework services are stubbed to
// capture the actor they receive.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AuthenticationError, AuthorizationError } from '../../utils/errors';

const captured = vi.hoisted(() => ({
  actors: {} as Record<string, any>,
  calls: [] as string[],
  metricsCalls: 0,
}));

vi.mock('../../lib/prisma', () => ({
  prisma: {
    vendor: { findUnique: async () => null },
    user: { findUnique: async () => null },
  },
}));

vi.mock('../../middleware/auth.middleware', () => ({
  authenticate: async (request: any) => {
    const role = request.headers?.['x-test-role'];
    if (!role) {
      throw new AuthenticationError('Missing or invalid authorization header');
    }
    request.user = {
      userId: `user-${String(role).toLowerCase()}`,
      role,
      email: `${String(role).toLowerCase()}@test.local`,
    };
  },
}));

vi.mock('./rework.service', () => ({
  reworkService: {
    startRework: async (id: string, actor: any) => {
      captured.calls.push('start');
      captured.actors.start = actor;
      return { id, status: 'IN_PROGRESS' };
    },
    completeRework: async (id: string, _input: any, actor: any) => {
      captured.calls.push('complete');
      captured.actors.complete = actor;
      return { id, status: 'COMPLETED' };
    },
    reassignRework: async (id: string, _input: any, actor: any) => {
      captured.calls.push('reassign');
      captured.actors.reassign = actor;
      return { id };
    },
    getRework: async (id: string, actor: any) => {
      captured.calls.push('get');
      captured.actors.get = actor;
      return { id };
    },
    listForProduction: async (id: string, actor: any) => {
      captured.calls.push('list');
      captured.actors.list = actor;
      return [];
    },
  },
}));

vi.mock('./rework-metrics.service', () => ({
  computeReworkMetrics: async () => {
    captured.metricsCalls++;
    return { totals: {} };
  },
}));

import { reworkController } from './rework.controller';

function fakeReply() {
  const reply: any = {
    statusCode: 200,
    payload: undefined as any,
    status(code: number) {
      reply.statusCode = code;
      return reply;
    },
    send(payload: any) {
      reply.payload = payload;
      return reply;
    },
  };
  return reply;
}

function fakeRequest(role: string | null, extra: Record<string, any> = {}) {
  return {
    headers: role ? { 'x-test-role': role } : {},
    params: { reworkId: 'rw-1', id: 'prod-1' },
    query: {},
    body: {},
    ...extra,
  } as any;
}

function expectResolvedActor(actor: any, role: string) {
  expect(actor).toBeDefined();
  expect(typeof actor?.then).not.toBe('function'); // not a Promise
  expect(actor.role).toBe(role);
  expect(actor.userId).toBe(`user-${role.toLowerCase()}`);
}

beforeEach(() => {
  captured.actors = {};
  captured.calls = [];
  captured.metricsCalls = 0;
});

describe('D1 — rework controller module loads', () => {
  it('exposes all six handlers', () => {
    for (const name of [
      'startRework',
      'completeRework',
      'reassignRework',
      'getRework',
      'listForProduction',
      'getMetrics',
    ] as const) {
      expect(typeof (reworkController as any)[name]).toBe('function');
    }
  });
});

describe('D2 — requireRoles is awaited: services receive the resolved user', () => {
  it('start: assigned-vendor role reaches the service as a resolved user', async () => {
    const reply = fakeReply();
    await reworkController.startRework(fakeRequest('VENDOR'), reply);
    expect(captured.calls).toEqual(['start']);
    expectResolvedActor(captured.actors.start, 'VENDOR');
    expect(reply.payload?.success).toBe(true);
  });

  it('complete: ADMIN reaches the service as a resolved user', async () => {
    const reply = fakeReply();
    await reworkController.completeRework(
      fakeRequest('ADMIN', { body: { reworkedQuantity: 3 } }),
      reply,
    );
    expect(captured.calls).toEqual(['complete']);
    expectResolvedActor(captured.actors.complete, 'ADMIN');
  });

  it('get: VENDOR reaches the service as a resolved user', async () => {
    const reply = fakeReply();
    await reworkController.getRework(fakeRequest('VENDOR'), reply);
    expect(captured.calls).toEqual(['get']);
    expectResolvedActor(captured.actors.get, 'VENDOR');
  });

  it('list: ADMIN reaches the service as a resolved user', async () => {
    const reply = fakeReply();
    await reworkController.listForProduction(fakeRequest('ADMIN'), reply);
    expect(captured.calls).toEqual(['list']);
    expectResolvedActor(captured.actors.list, 'ADMIN');
  });

  it('reassign: ADMIN reaches the service as a resolved user', async () => {
    const reply = fakeReply();
    await reworkController.reassignRework(
      fakeRequest('ADMIN', { body: { vendorId: 'vendor-2', reason: 'capacity' } }),
      reply,
    );
    expect(captured.calls).toEqual(['reassign']);
    expectResolvedActor(captured.actors.reassign, 'ADMIN');
  });
});

describe('D2 — refusals happen before any service runs', () => {
  it('unauthenticated start is refused and the service is never called', async () => {
    await expect(
      reworkController.startRework(fakeRequest(null), fakeReply()),
    ).rejects.toBeInstanceOf(AuthenticationError);
    expect(captured.calls).toEqual([]);
  });

  it('unauthenticated metrics is refused and metrics are never computed', async () => {
    await expect(
      reworkController.getMetrics(fakeRequest(null), fakeReply()),
    ).rejects.toBeInstanceOf(AuthenticationError);
    expect(captured.metricsCalls).toBe(0);
  });

  it('wrong role (VENDOR) cannot reassign: refused, service never called', async () => {
    await expect(
      reworkController.reassignRework(
        fakeRequest('VENDOR', { body: { vendorId: 'vendor-2', reason: 'x' } }),
        fakeReply(),
      ),
    ).rejects.toBeInstanceOf(AuthorizationError);
    expect(captured.calls).toEqual([]);
  });

  it('wrong role (CUSTOMER) cannot start a rework', async () => {
    await expect(
      reworkController.startRework(fakeRequest('CUSTOMER'), fakeReply()),
    ).rejects.toBeInstanceOf(AuthorizationError);
    expect(captured.calls).toEqual([]);
  });

  it('wrong role (VENDOR) cannot read metrics', async () => {
    await expect(
      reworkController.getMetrics(fakeRequest('VENDOR'), fakeReply()),
    ).rejects.toBeInstanceOf(AuthorizationError);
    expect(captured.metricsCalls).toBe(0);
  });

  it('authorised ADMIN metrics request computes exactly once', async () => {
    const reply = fakeReply();
    await reworkController.getMetrics(fakeRequest('ADMIN'), reply);
    expect(captured.metricsCalls).toBe(1);
    expect(reply.payload?.success).toBe(true);
  });
});
