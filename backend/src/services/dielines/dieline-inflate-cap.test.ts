import { describe, it, expect, vi } from 'vitest';
import { deflateSync } from 'zlib';

// Output-cap guard: every inflateSync call must pass a bounded maxOutputLength.
const seen = vi.hoisted(() => ({ opts: [] as any[] }));
vi.mock('zlib', async (importOriginal) => {
  const orig = await importOriginal<typeof import('zlib')>();
  return {
    ...orig,
    inflateSync: (input: any, options: any) => {
      seen.opts.push(options);
      return orig.inflateSync(input, options);
    },
  };
});
import { validateDielineFile } from './dieline-file';

describe('dieline PDF: inflate output cap', () => {
  it('a decompression bomb is not fully inflated and the file is still judged', () => {
    const bomb = deflateSync(Buffer.alloc(64 * 1024 * 1024, 0x20)); // 64 MB of spaces, tiny compressed
    const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj<</Type/Page/MediaBox[0 0 600 600]>>endobj\nstream\n'), bomb, Buffer.from('\nendstream\n%%EOF')]);
    const r = validateDielineFile('x.pdf', pdf);
    expect(r.ok).toBe(false); // no vector content found, but it returned
    expect(seen.opts.length > 0).toBe(true);
    for (const o of seen.opts) { expect(!!o && o.maxOutputLength > 0 && o.maxOutputLength <= 32 * 1024 * 1024).toBe(true); }
  });
});
