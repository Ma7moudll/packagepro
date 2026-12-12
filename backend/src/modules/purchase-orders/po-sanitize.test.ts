import { describe, it, expect } from 'vitest';
import { sanitizePo } from './po.controller';

describe('sanitizePo', () => {
  it('removes vendor user and password hash at every level', () => {
    const input = {
      id: 'po1', status: 'pending', vendorCost: '1000',
      vendor: { id: 'v1', user: { id: 'u1', passwordHash: 'secret' } },
      handshake: { purchaseOrder: { vendor: { user: { passwordHash: 'x' } } } },
    };
    const out = JSON.stringify(sanitizePo(input));
    expect(out).not.toContain('passwordHash');
    expect(out).not.toContain('secret');
    expect(out).not.toContain('"user"');
  });
  it('keeps operational PO fields', () => {
    const out = sanitizePo({ id: 'po1', status: 'pending', vendorCost: '1000', poNumber: 'PO-1' }) as Record<string, unknown>;
    expect(out.id).toBe('po1');
    expect(out.vendorCost).toBe('1000');
    expect(out.poNumber).toBe('PO-1');
  });
  it('handles null and optional values', () => {
    expect(sanitizePo(null)).toBeNull();
    expect(sanitizePo({ a: null, b: undefined })).toEqual({ a: null, b: undefined });
  });
  it('does not mutate the original', () => {
    const input = { vendor: { user: { passwordHash: 's' } } };
    sanitizePo(input);
    expect(input.vendor.user.passwordHash).toBe('s');
  });
});
