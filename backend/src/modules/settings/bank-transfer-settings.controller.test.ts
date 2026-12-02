import { describe, expect, it, vi } from 'vitest';

// Batch T98 — the admin gate on the bank-transfer details
// endpoints. The middleware is mocked: authenticate attaches
// the user the test chooses; requireAdmin reproduces the real
// middleware's refusal (AuthorizationError) for a non-admin.
// The claim: a non-admin write is refused BEFORE any setting
// is read or written (the service's prisma is mocked and must
// stay untouched).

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
    bankTransferSetting: {
      findUnique: vi.fn(async () => {
        state.finds += 1;
        return null;
      }),
      upsert: vi.fn(async () => {
        state.upserts += 1;
        return { id: 'singleton', details: 'x', updatedBy: 'user-1' };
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

describe('the admin gate (T98)', () => {
  it('a non-admin write is refused and nothing is read or written', async () => {
    state.role = 'CUSTOMER';
    state.upserts = 0;
    state.finds = 0;
    const request = { body: { details: 'anything' } } as any;
    await expect(settingsController.updateBankTransfer(request, fakeReply())).rejects.toThrow(
      /Only admins/,
    );
    expect(state.upserts).toBe(0);
    expect(state.finds).toBe(0);
  });

  it('a non-admin read is refused too', async () => {
    state.role = 'CUSTOMER';
    const request = {} as any;
    await expect(settingsController.getBankTransfer(request, fakeReply())).rejects.toThrow(
      /Only admins/,
    );
  });

  it('an admin write goes through', async () => {
    state.role = 'ADMIN';
    state.upserts = 0;
    const request = { body: { details: 'admin text' } } as any;
    const reply = fakeReply();
    await settingsController.updateBankTransfer(request, reply);
    expect(state.upserts).toBe(1);
    expect(reply.send).toHaveBeenCalledWith(
      expect.objectContaining({ success: true }),
    );
  });
});
