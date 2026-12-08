// Phase 4.1.1 — D3 regression: POST /handshakes/:id/reject
// without a reason must answer HTTP 400, not 500.
//
// Root cause on the base (ae16eb3): the reject route parses the
// body with a raw zod `.parse()`. The thrown ZodError carries
// no statusCode and is not an AppError, so the global
// httpErrorHandler maps it to 500 — even though the service
// layer itself raises a proper ValidationError (400) for the
// same condition, and the house pattern for zod failures
// (modules/public/form-submission.ts, modules/auth) converts
// them to a 400 at the parse site.
//
// The fix is deliberately narrow: only the reject route's
// parse site converts ZodError -> ValidationError. The last
// two legs pin neighbouring paths to their CURRENT status
// codes so the narrow scope is itself under test: the create
// route's raw zod parse keeps its current behaviour (500 —
// outside this task's authorisation to change), and a
// service-thrown ConflictError still maps to 409.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Fastify, { FastifyInstance } from 'fastify';
import { httpErrorHandler } from '../../utils/http-error-handler';
import { AuthenticationError, ConflictError } from '../../utils/errors';

const captured = vi.hoisted(() => ({
  rejectReasons: [] as any[],
  conflictOnReason: null as string | null,
}));

vi.mock('../../lib/prisma', () => ({
  prisma: {
    handshake: {
      findUnique: async () => ({ vendorId: 'vendor-1' }),
      findMany: async () => [],
    },
    vendor: { findUnique: async () => ({ id: 'vendor-1' }) },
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

vi.mock('./handshake.service', () => ({
  handshakeService: {
    createHandshake: async () => ({ id: 'hs-new' }),
    acceptHandshake: async () => ({ id: 'hs-1', status: 'accepted' }),
    rejectHandshake: async (_id: string, reason?: string) => {
      captured.rejectReasons.push(reason);
      if (captured.conflictOnReason !== null && reason === captured.conflictOnReason) {
        throw new ConflictError('Handshake is accepted and can no longer be rejected');
      }
      return {
        id: 'hs-1',
        status: 'rejected',
        vendorId: 'vendor-1',
        rejectedAt: new Date(),
        rejectionReason: reason,
        expiresAt: null,
        acceptedAt: null,
      };
    },
  },
}));

import { handshakeRoutes } from './handshake.routes';

let app: FastifyInstance;

beforeEach(async () => {
  captured.rejectReasons = [];
  captured.conflictOnReason = null;
  app = Fastify();
  app.setErrorHandler(httpErrorHandler);
  await app.register(handshakeRoutes);
  await app.ready();
});

afterEach(async () => {
  await app.close();
});

function reject(role: string | null, payload: any) {
  return app.inject({
    method: 'POST',
    url: '/handshakes/hs-1/reject',
    headers: role ? { 'x-test-role': role } : {},
    payload,
  });
}

describe('D3 — handshake reject without a reason', () => {
  it('missing reason answers 400, not 500, and the service is never called', async () => {
    const res = await reject('VENDOR', {});
    expect(res.statusCode).toBe(400);
    expect(res.json().success).toBe(false);
    expect(captured.rejectReasons).toEqual([]);
  });

  it('empty-string reason answers 400', async () => {
    const res = await reject('VENDOR', { reason: '' });
    expect(res.statusCode).toBe(400);
    expect(captured.rejectReasons).toEqual([]);
  });

  it('missing body answers 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/handshakes/hs-1/reject',
      headers: { 'x-test-role': 'VENDOR' },
    });
    expect(res.statusCode).toBe(400);
    expect(captured.rejectReasons).toEqual([]);
  });

  it('a valid reason still rejects: 200, reason reaches the service verbatim', async () => {
    const res = await reject('VENDOR', { reason: 'defective tooling on site' });
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(true);
    expect(res.json().data.status).toBe('rejected');
    expect(captured.rejectReasons).toEqual(['defective tooling on site']);
  });

  it('unauthenticated reject is refused 401 before validation', async () => {
    const res = await reject(null, {});
    expect(res.statusCode).toBe(401);
    expect(captured.rejectReasons).toEqual([]);
  });
});

describe('D3 — neighbouring paths keep their current status codes (scope pins)', () => {
  it('service-thrown ConflictError still maps to 409 through the same handler', async () => {
    captured.conflictOnReason = 'already decided';
    const res = await reject('VENDOR', { reason: 'already decided' });
    expect(res.statusCode).toBe(409);
  });

  it('the create route raw zod parse keeps its current (pre-task) status for an invalid body', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/handshakes',
      headers: { 'x-test-role': 'ADMIN' },
      payload: {},
    });
    // Current behaviour on the base: a raw ZodError has no
    // statusCode and maps to 500. This task's authorisation
    // covers the reject route only; this leg pins that the
    // narrow fix did not silently change the neighbour.
    expect(res.statusCode).toBe(500);
  });
});
