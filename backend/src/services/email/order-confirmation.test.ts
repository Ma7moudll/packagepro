import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock SMTP: nodemailer's JSON transport (EMAIL_PROVIDER=test) renders the message in
// process and opens no connection. Set before email.service is imported.
vi.hoisted(() => { process.env.EMAIL_PROVIDER = 'test'; process.env.NODE_ENV = 'test'; });

const mocks = vi.hoisted(() => ({ order: vi.fn(), queue: vi.fn(), update: vi.fn() }));
vi.mock('../../lib/prisma', () => ({ prisma: { order: { findUniqueOrThrow: mocks.order, update: mocks.update } } }));
vi.mock('../../lib/queues', () => ({ getEmailQueue: mocks.queue }));
vi.mock('../../modules/settings/bank-transfer-settings.service', () => ({
  getEffectiveBankTransferDetails: async () => 'IBAN TEST-ONLY',
}));
vi.mock('../../modules/settings/site-contact-settings.service', () => ({
  getSiteContactSetting: async () => ({ saved: { phone: '+20 000 TEST', email: 'help@example.invalid', addressEn: 'Test Street', addressAr: 'شارع الاختبار' } }),
}));

import { enqueueOrderConfirmation, sendOrderConfirmationForOrder } from './order-confirmation.service';

const dbOrder = {
  id: 'o1', orderNumber: 'ORD-9', createdAt: new Date('2026-11-30T10:00:00Z'),
  subtotal: '1000.00', shippingCost: '60.00', tax: '140.00', total: '1200.00', currency: 'EGP',
  shippingName: 'Test Buyer', shippingPhone: '+20000', shippingAddress: { street: '1 St', city: 'Cairo', country: 'Egypt' }, notes: null,
  items: [{ sku: null, productType: 'box', dimensions: { length: 20, width: 15, height: 5, unit: 'cm' }, quantity: 10, unitPrice: '100.00', totalPrice: '1000.00' }],
  payment: { status: 'pending', metadata: { provider: 'bank_transfer', providerRef: 'bank-transfer-o1', instructions: 'IBAN TEST-ONLY' } },
  customer: { user: { email: 'buyer@example.invalid', firstName: 'Test', lastName: 'Buyer' } },
};

beforeEach(() => { mocks.order.mockReset(); mocks.queue.mockReset(); mocks.update.mockReset(); mocks.update.mockResolvedValue({}); delete process.env.EMAIL_DEFAULT_LANGUAGE; });

describe('order confirmation enqueue (T113)', () => {
  it('queues only the order id, with a per-order jobId', async () => {
    const add = vi.fn(async () => ({}));
    mocks.queue.mockReturnValue({ add });
    expect(await enqueueOrderConfirmation('o1')).toBe('queued');
    const [name, payload, opts] = add.mock.calls[0] as unknown as [string, any, any];
    expect(name).toBe('order-confirmation');
    expect(payload).toEqual({ type: 'order-confirmation', data: { orderId: 'o1' } });
    expect(opts.jobId).toBe('order-confirmation-o1');
  });
  it('without a queue it sends inline after the response, once, and stamps the order', async () => {
    mocks.queue.mockReturnValue(null);
    mocks.order.mockResolvedValue({ ...dbOrder, metadata: { shippingBreakdown: [1] } });
    expect(await enqueueOrderConfirmation('o1')).toBe('inline');
    expect(await enqueueOrderConfirmation('o1')).toBe('inline'); // in flight: no second send
    expect(mocks.order).not.toHaveBeenCalled(); // deferred: nothing runs before the response path returns
    await new Promise((r) => setTimeout(r, 1500));
    expect(mocks.order).toHaveBeenCalledTimes(1);
    const stamp = (mocks.update.mock.calls[0][0] as any).data.metadata;
    expect(typeof stamp.confirmationEmailSentAt).toBe('string');
    expect(stamp.shippingBreakdown).toEqual([1]); // existing metadata kept
  });
  it('an inline failure is logged, never thrown into checkout', async () => {
    mocks.queue.mockReturnValue(null);
    mocks.order.mockRejectedValue(new Error('db down'));
    await expect(enqueueOrderConfirmation('o2')).resolves.toBe('inline');
    await new Promise((r) => setTimeout(r, 300));
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it('skips when the order already carries confirmationEmailSentAt', async () => {
    mocks.order.mockResolvedValue({ ...dbOrder, metadata: { confirmationEmailSentAt: '2026-11-30T00:00:00Z' } });
    const r = await sendOrderConfirmationForOrder('o1');
    expect(r.skipped).toBe(true);
    expect(mocks.update).not.toHaveBeenCalled();
  });
  it('the same order twice yields exactly one email (stateful stamp, not a preset marker)', async () => {
    let stored: any = { ...dbOrder, metadata: { language: 'en' } };
    mocks.order.mockImplementation(async () => stored);
    mocks.update.mockImplementation(async (a: any) => { stored = { ...stored, metadata: a.data.metadata }; return stored; });
    const first = await sendOrderConfirmationForOrder('o1');
    const second = await sendOrderConfirmationForOrder('o1');
    expect(first.messageId).toBeTruthy();
    expect(first.skipped).toBeFalsy();
    expect(second.skipped).toBe(true);
    expect(second.messageId).toBeFalsy();
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(stored.metadata.language).toBe('en');
  });
  it('a failed stamp does not fail the send', async () => {
    mocks.order.mockResolvedValue(dbOrder);
    mocks.update.mockRejectedValue(new Error('stamp failed'));
    const r = await sendOrderConfirmationForOrder('o1');
    expect(r.messageId).toBeTruthy();
  });
  it('never throws when the queue rejects', async () => {
    mocks.queue.mockReturnValue({ add: async () => { throw new Error('redis down'); } });
    expect(await enqueueOrderConfirmation('o1')).toBe('failed');
  });
});

describe('order confirmation send through mock SMTP (T113)', () => {
  it('sends the EN email to the customer with the receipt PDF attached', async () => {
    mocks.order.mockResolvedValue(dbOrder);
    const r = await sendOrderConfirmationForOrder('o1');
    expect(r.messageId).toBeTruthy();
    const { emailService } = await import('./email.service');
    const info: any = await emailService.deliver({ to: 'x@example.invalid', subject: 's', text: 't' });
    expect(JSON.parse(info.message).to[0].address).toBe('x@example.invalid');
  });
  it('renders amounts as amount then EGP and keeps the bank text and placeholders', async () => {
    mocks.order.mockResolvedValue(dbOrder);
    const sent: any[] = [];
    const { emailService } = await import('./email.service');
    const orig = emailService.deliver.bind(emailService);
    const spy = vi.spyOn(emailService, 'deliver').mockImplementation(async (o) => { sent.push(o); return orig(o); });
    await sendOrderConfirmationForOrder('o1');
    spy.mockRestore();
    const o = sent[0];
    expect(o.to).toBe('buyer@example.invalid');
    expect(o.html).toContain('1200.00 EGP');
    expect(o.html).toContain('IBAN TEST-ONLY');
    expect(o.html).toContain('TODO_OWNER_INPUT_LEGAL_NAME');
    expect(o.html).not.toContain('TODO_BUSINESS_INPUT');
    expect(o.attachments).toHaveLength(1);
    expect(o.attachments[0].filename).toBe('receipt-ORD-9.pdf');
    expect(o.attachments[0].contentType).toBe('application/pdf');
    // jsonTransport rewrites the Buffer as base64 in place; JVBER is base64 for %PDF-
    const c = o.attachments[0].content;
    expect(typeof c === 'string' ? c.startsWith('JVBER') : Buffer.from(c).subarray(0, 5).toString() === '%PDF-').toBe(true);
  });
  it('the delivered message carries the attachment (transport level)', async () => {
    mocks.order.mockResolvedValue(dbOrder);
    const { emailService } = await import('./email.service');
    const orig = emailService.deliver.bind(emailService);
    let info: any;
    const spy = vi.spyOn(emailService, 'deliver').mockImplementation(async (o) => { info = await orig(o); return info; });
    await sendOrderConfirmationForOrder('o1');
    spy.mockRestore();
    const msg = JSON.parse(info.message);
    expect(msg.attachments[0].filename).toBe('receipt-ORD-9.pdf');
    expect(msg.attachments[0].content.startsWith('JVBER')).toBe(true);
    expect(msg.to[0].address).toBe('buyer@example.invalid');
  });
  it('the language stored on the order wins over the default', async () => {
    process.env.EMAIL_DEFAULT_LANGUAGE = 'en';
    mocks.order.mockResolvedValue({ ...dbOrder, metadata: { language: 'ar' } });
    const sent: any[] = [];
    const { emailService } = await import('./email.service');
    const orig = emailService.deliver.bind(emailService);
    const spy = vi.spyOn(emailService, 'deliver').mockImplementation(async (o) => { sent.push(o); return orig(o); });
    await sendOrderConfirmationForOrder('o1');
    spy.mockRestore();
    expect(sent[0].html).toContain('dir="rtl"');
  });
  it('an invalid stored language falls back to the default', async () => {
    mocks.order.mockResolvedValue({ ...dbOrder, metadata: { language: 'fr' } });
    const sent: any[] = [];
    const { emailService } = await import('./email.service');
    const orig = emailService.deliver.bind(emailService);
    const spy = vi.spyOn(emailService, 'deliver').mockImplementation(async (o) => { sent.push(o); return orig(o); });
    await sendOrderConfirmationForOrder('o1');
    spy.mockRestore();
    expect(sent[0].html).not.toContain('dir="rtl"');
  });
  it('honours EMAIL_DEFAULT_LANGUAGE=ar', async () => {
    process.env.EMAIL_DEFAULT_LANGUAGE = 'ar';
    mocks.order.mockResolvedValue(dbOrder);
    const sent: any[] = [];
    const { emailService } = await import('./email.service');
    const orig = emailService.deliver.bind(emailService);
    const spy = vi.spyOn(emailService, 'deliver').mockImplementation(async (o) => { sent.push(o); return orig(o); });
    await sendOrderConfirmationForOrder('o1');
    spy.mockRestore();
    expect(sent[0].html).toContain('dir="rtl"');
    expect(sent[0].subject).toContain('تأكيد الطلب');
  });
});
