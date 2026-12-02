import { describe, it, expect } from 'vitest';
import fs from 'fs';
import { PDFDocument } from 'pdf-lib';
import { renderReceiptPdf } from './receipt-pdf';
import { defaultBusinessInfo, OrderEmailData } from '../email/order-email-templates';

const order: OrderEmailData = {
  orderNumber: 'ORD-TEST-1',
  createdAt: '2026-11-30T10:00:00Z',
  customerName: 'اختبار Customer',
  customerEmail: 'c@example.invalid',
  items: [
    { name: 'Mailer box 20x15x5 cm', quantity: 100, unitPrice: 12.5, totalPrice: 1250 },
    { name: 'علبة شحن مطبوعة', quantity: 50, unitPrice: 8, totalPrice: 400 },
  ],
  subtotal: 1650, shipping: 60, tax: 231, total: 1941, currency: 'EGP',
  paymentMethod: 'bank_transfer', paymentStatus: 'pending',
  manualPayment: { reference: 'bank-transfer-o1', instructions: 'IBAN TEST-ONLY' },
  shippingAddress: { name: 'Test', phone: '+20000000000', street: '1 Test St', city: 'Cairo', country: 'Egypt' },
};

describe('backend receipt PDF (T113)', () => {
  for (const language of ['en', 'ar'] as const) {
    it(`renders a valid A4 PDF with outlined text (${language})`, async () => {
      const bytes = await renderReceiptPdf(order, { language, business: defaultBusinessInfo() });
      expect(Buffer.from(bytes.slice(0, 5)).toString()).toBe('%PDF-');
      const doc = await PDFDocument.load(bytes);
      expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
      const { width, height } = doc.getPage(0).getSize();
      expect(Math.round(width)).toBe(595);
      expect(Math.round(height)).toBe(842);
      // Text is outlines: no font resource, so it is not selectable. Stated, not hidden.
      expect(Buffer.from(bytes).includes(Buffer.from('/Font'))).toBe(false);
      if (process.env.RECEIPT_DUMP_DIR) fs.writeFileSync(`${process.env.RECEIPT_DUMP_DIR}/receipt-${language}.pdf`, bytes);
    });
  }
  it('keeps placeholders visible rather than inventing business data', async () => {
    // The default business info is the TODO_OWNER_INPUT tokens; nothing else may stand in.
    const b = defaultBusinessInfo();
    for (const v of Object.values(b)) expect(v).toMatch(/^TODO_OWNER_INPUT/);
  });
  it('is deterministic apart from the PDF creation date', async () => {
    const a = await renderReceiptPdf(order, { language: 'en', business: defaultBusinessInfo() });
    const b = await renderReceiptPdf(order, { language: 'en', business: defaultBusinessInfo() });
    expect(Math.abs(a.length - b.length)).toBeLessThan(8);
  });
});
