import { describe, it, expect } from 'vitest';
import { writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { PDFDocument, PDFArray, PDFRawStream } from 'pdf-lib';
import { invoiceService } from './invoice.service';
import { invoicePdfText } from '../orders/invoice-pdf.test-helper';

const base = (name: string, shippingName: string, productType: string) => ({
  orderNumber: 'ORD-AR-1', createdAt: new Date('2026-11-30T10:00:00Z'), status: 'pending', currency: 'EGP',
  subtotal: '1000', tax: '140', shippingCost: '60', total: '1200',
  customer: { user: { name, email: 'buyer@example.invalid' } },
  shippingName, shippingPhone: '+20100000000',
  items: [{ productType, sku: 'SKU-1', quantity: 10, dimensions: { length: 20, width: 15, height: 5, unit: 'cm' }, material: null, totalPrice: '1000' }],
  payment: { status: 'pending' },
});

async function fillOps(pdf: Buffer): Promise<number> {
  const d = await PDFDocument.load(pdf);
  let n = 0;
  for (const page of d.getPages()) {
    const c = page.node.Contents();
    const refs = c instanceof PDFArray ? c.asArray() : c ? [c] : [];
    for (const r of refs) {
      const s = d.context.lookup(r) as PDFRawStream;
      n += (inflateSync(Buffer.from(s.contents)).toString('latin1').match(/\nf\n|\nf\*\n/g) || []).length;
    }
  }
  return n;
}

describe('invoice Arabic (T119)', () => {
  it('Latin-only invoice stays selectable PDFKit text with no outlined glyph fills', async () => {
    const pdf = await invoiceService.generateInvoice(base('Test Buyer', 'Test Buyer', 'box'));
    const text = await invoicePdfText(pdf);
    expect(text).toContain('Name: Test Buyer');
    expect(text).toContain('Total: EGP 1200.00');
    expect(await fillOps(pdf)).toBe(0);
  });
  it('Arabic name, shipping name and product are outlined, Latin lines stay text', async () => {
    const pdf = await invoiceService.generateInvoice(base('محمد أحمد الشرشابي', 'شركة النور للتغليف', 'علبة شحن'));
    if (process.env.INVOICE_AR_OUT) writeFileSync(process.env.INVOICE_AR_OUT, pdf);
    const text = await invoicePdfText(pdf);
    expect(text).not.toContain('Name: '); // old behaviour: PDFKit wrote the line with wrong glyphs
    expect(text).not.toMatch(/Shipping: (?!EGP)/);
    expect(text).toContain('Email: buyer@example.invalid');
    expect(text).toContain('Total: EGP 1200.00');
    expect(await fillOps(pdf)).toBe(3);
  });
  it('a long Arabic name wraps inside the page margins and stays on one page', async () => {
    const LONG = 'شركة النور الدولية للتغليف والطباعة والتجارة العامة والتوريدات الصناعية والمستلزمات الورقية بالقاهرة الجديدة';
    const pdf = await invoiceService.generateInvoice(base(LONG, LONG, LONG));
    if (process.env.INVOICE_AR_LONG_OUT) writeFileSync(process.env.INVOICE_AR_LONG_OUT, pdf);
    const d = await PDFDocument.load(pdf);
    expect(d.getPageCount()).toBe(1);
    const text = await invoicePdfText(pdf);
    expect(text).toContain('Total: EGP 1200.00');
    expect(await fillOps(pdf)).toBe(3);
  });
  it('item dimensions come from the stored fields and a missing one never prints "undefined"', async () => {
    const full = base('A', 'A', 'box');
    const missing = base('A', 'A', 'box');
    (missing.items[0] as any).dimensions = { length: 20, unit: 'cm' };
    const none = base('A', 'A', 'box');
    (none.items[0] as any).dimensions = {};
    const t1 = await invoicePdfText(await invoiceService.generateInvoice(full));
    const t2 = await invoicePdfText(await invoiceService.generateInvoice(missing));
    const t3 = await invoicePdfText(await invoiceService.generateInvoice(none));
    expect(t1).toContain('20 x 15 x 5 cm');
    expect(t2).toContain('20 cm');
    for (const t of [t1, t2, t3]) expect(t).not.toContain('undefined');
  });
});
