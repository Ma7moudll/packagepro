import { describe, it, expect } from 'vitest';
import { serializeOrder } from './order.service';

// T75 backend projection. serializeOrder is a pure function, no database.
describe('serializeOrder manual bank-transfer projection (T75)', () => {
  const base = { id: 'o1', total: 4400, currency: 'EGP' };

  it('exposes method, reference, instructions and status for a bank-transfer payment', () => {
    const o = serializeOrder({
      ...base,
      payment: {
        status: 'pending',
        metadata: { provider: 'bank_transfer', providerRef: 'bank-transfer-o1', instructions: 'IBAN TEST' },
      },
    }, 'owner');
    expect(o.paymentMethod).toBe('bank_transfer');
    expect(o.manualPayment).toEqual({ reference: 'bank-transfer-o1', instructions: 'IBAN TEST', status: 'pending' });
  });

  it('leaves Stripe orders as stripe with no manual projection', () => {
    const o = serializeOrder({ ...base, payment: { status: 'captured', metadata: { provider: 'stripe' } } });
    expect(o.paymentMethod).toBe('stripe');
    expect(o.manualPayment).toBeNull();
  });

  it('handles an order with no payment row', () => {
    const o = serializeOrder({ ...base });
    expect(o.paymentMethod).toBe('stripe');
    expect(o.manualPayment).toBeNull();
  });

  const manual = () => ({
    ...base,
    payment: {
      status: 'pending',
      metadata: { provider: 'bank_transfer', providerRef: 'bank-transfer-o1', instructions: 'IBAN TEST' },
    },
  });

  it('shows the transfer details to an admin too', () => {
    const o = serializeOrder(manual(), 'admin');
    expect(o.manualPayment).toEqual({ reference: 'bank-transfer-o1', instructions: 'IBAN TEST', status: 'pending' });
  });

  it('hides reference and instructions from a restricted reader, in both the projection and the raw payment row', () => {
    for (const o of [serializeOrder(manual(), 'restricted'), serializeOrder(manual())]) {
      expect(o.manualPayment).toBeNull();
      expect(JSON.stringify(o)).not.toContain('IBAN TEST');
      expect(JSON.stringify(o)).not.toContain('bank-transfer-o1');
    }
  });
});
