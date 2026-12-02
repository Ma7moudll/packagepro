import { describe, it, expect } from 'vitest';
import { resolveCheckoutProvider, getPaymentProviderByKey, listCheckoutMethods } from './registry';
import { serializeOrder } from '../../modules/orders/order.service';

// T112b: per-checkout method selection, disabled Fawry/InstaPay, and the
// named PENDING_BANK_TRANSFER state. No database.
describe('checkout method resolution (T112b)', () => {
  it('uses the env default when no method is requested', () => {
    process.env.PAYMENT_PROVIDER = 'bank_transfer';
    // registry caches; the default path only needs to return a provider
    expect(resolveCheckoutProvider(undefined).key).toBeTruthy();
  });
  it('resolves the one selectable method by key', () => {
    expect(resolveCheckoutProvider('bank_transfer').key).toBe('bank_transfer');
  });
  it.each(['stripe', 'fawry', 'instapay', 'vodafone_cash', 'bogus'])('refuses %s before any order exists', (m) => {
    try {
      resolveCheckoutProvider(m);
      throw new Error('should have thrown');
    } catch (e: any) {
      expect(e.statusCode).toBe(409);
      expect(e.code).toBe('PAYMENT_METHOD_UNAVAILABLE');
    }
  });
  it('getPaymentProviderByKey rejects an unknown stored key', () => {
    expect(() => getPaymentProviderByKey('nope')).toThrow();
  });
  it('lists fawry and instapay as disabled, never enabled', async () => {
    const list = await listCheckoutMethods();
    for (const k of ['fawry', 'instapay']) {
      const m = list.find((x) => x.key === k)!;
      expect(m.enabled).toBe(false);
      expect(m.reason).toBe('not_integrated');
    }
    expect(list.map((m) => m.key)).not.toContain('vodafone_cash');
  });
});

describe('paymentState projection (T112b)', () => {
  const mk = (status: string, provider = 'bank_transfer') => ({
    id: 'o1', total: 100, currency: 'EGP',
    payment: { status, metadata: { provider, providerRef: 'r', instructions: 'IBAN TEST' } },
  });
  it('pending manual payment is PENDING_BANK_TRANSFER', () => {
    expect(serializeOrder(mk('pending'), 'owner').paymentState).toBe('PENDING_BANK_TRANSFER');
  });
  it('captured / refunded / failed map to PAID / REFUNDED / FAILED', () => {
    expect(serializeOrder(mk('captured'), 'owner').paymentState).toBe('PAID');
    expect(serializeOrder(mk('refunded'), 'owner').paymentState).toBe('REFUNDED');
    expect(serializeOrder(mk('failed'), 'owner').paymentState).toBe('FAILED');
  });
  it('the state is not leaked-dependent: restricted readers get it but no instructions', () => {
    const o = serializeOrder(mk('pending'));
    expect(o.paymentState).toBe('PENDING_BANK_TRANSFER');
    expect(JSON.stringify(o)).not.toContain('IBAN TEST');
  });
  it('legacy non-manual orders have no paymentState', () => {
    expect(serializeOrder(mk('pending', 'stripe'), 'owner').paymentState).toBeNull();
  });
});
