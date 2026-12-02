import { describe, expect, it, vi } from 'vitest';

// Batch T101 — the gates on the site-contact endpoints.
// The middleware is mocked exactly like the T98 controller
// test: authenticate attaches the chosen user; requireAdmin
// reproduces the real refusal for a non-admin. The claims:
// a non-admin write is refused BEFORE any setting is read
// or written, and the public footer read needs no gate at
// all (it succeeds for a non-admin caller because the
// public controller method never invokes the gate).

const state = vi.hoisted(() => ({ role: 'CUSTOMER', upserts: 0, finds: 0 }));
vi.mock('../../middleware/auth.middleware', () => ({
  authenticate: vi.fn(async (request: any) => {
    request.user = { id: 'user-1', role: state.role };
  }),
}));
vi.mock('../../middleware/rbac', () => ({
  requireAdmin: vi.fn(async (request: any) => {
    if (request.user?.role !== 'ADMIN') {
      const { AuthorizationError } = await import('../../utils/errors');
      throw new AuthorizationError('Only admins can change settings');
    }
  }),
}));
vi.mock('../auth/services/audit-log.service', () => ({
  auditLogService: { log: vi.fn(async () => 'audit-1') },
}));
vi.mock('../../lib/prisma', () => {
  const tx = {
    siteContactSetting: {
      findUnique: vi.fn(async () => {
        state.finds += 1;
        return null;
      }),
      upsert: vi.fn(async () => {
        state.upserts += 1;
        return { id: 'singleton' };
      }),
    },
    auditLog: { create: vi.fn(async () => ({ id: 'audit-1' })) },
  };
  return { prisma: { ...tx, $transaction: async (fn: any) => fn(tx) } };
});
import { settingsController } from './settings.controller';

function fakeReply() {
  return { send: vi.fn((body: any) => body) } as any;
}

describe('the site-contact gates (T101)', () => {
  it('a non-admin write is refused and nothing is read or written', async () => {
    state.role = 'CUSTOMER';
    state.upserts = 0;
    state.finds = 0;
    await expect(
      settingsController.updateSiteContact({ body: { phone: '+20 100 000 0000' } } as any, fakeReply()),
    ).rejects.toThrow();
    expect(state.upserts).toBe(0);
    expect(state.finds).toBe(0);
  });

  it('an admin write goes through', async () => {
    state.role = 'ADMIN';
    const reply = fakeReply();
    await settingsController.updateSiteContact({ body: { phone: '+20 100 000 0000' } } as any, reply);
    expect(reply.send).toHaveBeenCalled();
    expect(state.upserts).toBe(1);
  });

  it('the public footer read answers a non-admin caller (no gate on the read)', async () => {
    state.role = 'CUSTOMER';
    const reply = fakeReply();
    await settingsController.getSiteContactPublic({} as any, reply);
    expect(reply.send).toHaveBeenCalledWith({
      success: true,
      data: { phone: null, email: null, addressEn: null, addressAr: null },
    });
  });
});
