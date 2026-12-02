import { describe, it, expect, vi } from 'vitest';
import { writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { PDFDocument, PDFArray, PDFRawStream } from 'pdf-lib';
import { invoicePdfText } from '../orders/invoice-pdf.test-helper';

const mocks = vi.hoisted(() => ({ po: vi.fn(), approval: vi.fn() }));
vi.mock('../../lib/prisma', () => ({ prisma: { purchaseOrder: { findUnique: mocks.po }, approvalRequest: { findFirst: mocks.approval } } }));
vi.mock('../orders/approval.service', () => ({ approvalService: { verifyBytes: async () => undefined } }));
vi.mock('../orders/approval-snapshot', () => ({ approvalContentHash: () => 'h' }));

import { poGenerator } from './po-generator';

const LONG = 'شركة النور الدولية للتغليف والطباعة والتجارة العامة والتوريدات الصناعية والمستلزمات الورقية بالقاهرة الجديدة';
function po(company: string, productType: string, address: string) {
  return {
    id: 'po1', orderId: 'o1', poNumber: 'PO-AR-1', currency: 'EGP', vendorCost: '500', requestedDeliveryDate: null,
    printFileUrl: 'p', dielineFileUrl: 'd', specsFileUrl: null,
    vendor: { companyName: company, address, city: 'Cairo', country: 'EG', postalCode: '11511' },
    order: { orderNumber: 'ORD-1', design: {}, items: [{ productType, quantity: 10, dimensions: { length: 20, width: 15, height: 10, unit: 'mm' }, material: null, color: null, finish: null }] },
  };
}
async function fills(pdf: Buffer) {
  const d = await PDFDocument.load(pdf); let n = 0;
  for (const page of d.getPages()) {
    const c = page.node.Contents(); const refs = c instanceof PDFArray ? c.asArray() : c ? [c] : [];
    for (const r of refs) n += (inflateSync(Buffer.from((d.context.lookup(r) as PDFRawStream).contents)).toString('latin1').match(/\nf\n/g) || []).length;
  }
  return { n, pages: d.getPageCount() };
}
const setup = (p: any) => { mocks.po.mockResolvedValue(p); mocks.approval.mockResolvedValue({ status: 'approved', contentHash: 'h', printSnapshotUrl: 'p', dielineSnapshotUrl: 'd' }); };

describe('PO PDF Arabic (T119)', () => {
  it('Latin-only PO is unchanged selectable text', async () => {
    setup(po('Acme Boxes', 'box', '1 Main St'));
    const pdf = await poGenerator.generatePO('po1');
    const t = await invoicePdfText(pdf);
    expect(t).toContain('Company: Acme Boxes');
    expect(t).toContain('Dimensions: 20 x 15 x 10 mm');
    expect(t).not.toContain('{');
    expect((await fills(pdf)).n).toBe(0);
  });
  it('Arabic company, address and product are outlined; long names wrap on the page', async () => {
    setup(po(LONG, 'علبة شحن', LONG));
    const pdf = await poGenerator.generatePO('po1');
    if (process.env.PO_AR_OUT) writeFileSync(process.env.PO_AR_OUT, pdf);
    const text = await invoicePdfText(pdf);
    expect(text).not.toContain('Company: ');
    expect(text).not.toContain('Address: ');
    expect(text).toContain('City: Cairo, EG');
    expect(text).toContain('Qty: 10');
    const f = await fills(pdf);
    expect(f.n).toBe(3); // company, address, product header: one fill per line
    expect(f.pages).toBe(1);
  });
});
