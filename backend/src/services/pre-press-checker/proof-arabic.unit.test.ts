import { describe, it, expect } from 'vitest';
import { writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import sharp from 'sharp';
import { PDFDocument, PDFArray, PDFRawStream } from 'pdf-lib';
import { composeProofPdf } from './proof-generator';

async function png() {
  return sharp({ create: { width: 200, height: 120, channels: 3, background: '#dde' } }).png().toBuffer();
}
async function coverStream(pdf: Buffer) {
  const d = await PDFDocument.load(pdf);
  const c = d.getPage(0).node.Contents();
  const refs = c instanceof PDFArray ? c.asArray() : c ? [c] : [];
  const raw = refs.map((r) => inflateSync(Buffer.from((d.context.lookup(r) as PDFRawStream).contents)).toString('latin1')).join('\n');
  // pdf-lib writes standard-font text as <hex> Tj; decode it so assertions read the real strings.
  const text = [...raw.matchAll(/<([0-9a-fA-F]+)>\s*Tj/g)].map((m) => Buffer.from(m[1], 'hex').toString('latin1')).join('\n');
  return raw + '\n' + text;
}

describe('proof cover page with Arabic item text (T119c)', () => {
  it('does not throw and outlines the Arabic line; Latin item lines stay text', async () => {
    const pdf = await composeProofPdf(await png(), {
      orderNumber: 'ORD-AR-1',
      items: [{ description: 'box', quantity: 10 }, { description: 'علبة شحن مخصصة', quantity: 25 }],
      manifest: { faces: { front: { w: 100, h: 60 } } } as any,
    });
    if (process.env.PROOF_AR_OUT) writeFileSync(process.env.PROOF_AR_OUT, pdf);
    const stream = await coverStream(pdf);
    expect(stream).toContain('Order Number: ORD-AR-1');
    expect(stream).toContain('1. box');
    expect((stream.match(/\nf\n/g) || []).length).toBe(1);
  });
  it('Latin-only items keep the original single drawText path (no outlined fills)', async () => {
    const pdf = await composeProofPdf(await png(), { orderNumber: 'ORD-1', items: [{ description: 'box', quantity: 1 }], manifest: { faces: { front: { w: 100, h: 60 } } } as any });
    expect(((await coverStream(pdf)).match(/\nf\n/g) || []).length).toBe(0);
  });
});
