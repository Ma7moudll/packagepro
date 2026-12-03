import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Batch T207m — the admin gate on the provider-readiness
// endpoint, and the endpoint's leak-proofing end to end. The
// middleware is mocked exactly as in the T98 controller test:
// authenticate attaches the user the test chooses; requireAdmin
// reproduces the real middleware's refusal for a non-admin. The
// readiness payload must carry variable NAMES only — the final
// leg seeds the environment with sentinel values and asserts
// none of them reaches the reply.

const state = vi.hoisted(() => ({ role: 'CUSTOMER' }));
vi.mock('../../middleware/auth.middleware', () => ({
  authenticate: vi.fn(async (request: any) => {
    request.user = { id: 'user-1', userId: 'user-1', role: state.role };
  }),
}));
vi.mock('../../middleware/rbac', () => ({
  requireAdmin: vi.fn(async (request: any) => {
    if (request.user?.role !== 'ADMIN') {
      const { AuthorizationError } = await import('../../utils/errors');
      throw new AuthorizationError('Only admins can view provider readiness');
    }
  }),
}));
vi.mock('../auth/services/audit-log.service', () => ({
  auditLogService: { log: vi.fn(async () => 'audit-1') },
}));
vi.mock('../../lib/prisma', () => ({
  prisma: { $transaction: async (fn: any) => fn({}) },
}));
import { settingsController } from './settings.controller';

function fakeReply() {
  return { send: vi.fn((body: any) => body) } as any;
}

const SENTINEL_VARS = ['SENDGRID_API_KEY', 'DHL_API_KEY', 'S3_SECRET_ACCESS_KEY'] as const;
const saved = new Map<string, string | undefined>();

beforeEach(() => {
  saved.clear();
  for (const name of SENTINEL_VARS) {
    saved.set(name, process.env[name]);
    process.env[name] = `SENTINEL-VALUE-${name}-9f27c1`;
  }
});

afterEach(() => {
  for (const name of SENTINEL_VARS) {
    const value = saved.get(name);
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

describe('the admin gate (T207m)', () => {
  it('a non-admin read is refused and nothing is sent', async () => {
    state.role = 'CUSTOMER';
    const reply = fakeReply();
    await expect(
      settingsController.getProviderReadiness({} as any, reply),
    ).rejects.toThrow(/Only admins/);
    expect(reply.send).not.toHaveBeenCalled();
  });

  it('an admin read returns the readiness report', async () => {
    state.role = 'ADMIN';
    const reply = fakeReply();
    await settingsController.getProviderReadiness({} as any, reply);
    expect(reply.send).toHaveBeenCalledWith(
      expect.objectContaining({ success: true }),
    );
    const body = reply.send.mock.calls[0][0];
    const keys = body.data.providers.map((p: any) => p.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        'email',
        'dhl',
        'bosta',
        'aramex',
        's3',
        'fawry',
        'instapay',
        'vodafone_cash',
        'paypal',
      ]),
    );
  });

  it('the reply carries no env values, only names', async () => {
    state.role = 'ADMIN';
    const reply = fakeReply();
    await settingsController.getProviderReadiness({} as any, reply);
    const serialized = JSON.stringify(reply.send.mock.calls[0][0]);
    for (const name of SENTINEL_VARS) {
      expect(serialized).not.toContain(`SENTINEL-VALUE-${name}-9f27c1`);
    }
  });
});
