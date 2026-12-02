import { describe, it, expect } from 'vitest';
import { readdir } from 'fs/promises';
import path from 'path';
import { fileUploadService } from './upload.service';

// T179 (T160 F-10): uploadFile() validates at the entry point. These legs
// run in local-storage mode (no S3 credentials in the test environment),
// so an accepted upload writes under .data/uploads and a rejected one
// must leave the directory untouched. The allowed set and the 50MB cap
// are derived from the callers (see upload.service.ts); the per-caller
// controls below are the callers' own representative files.
const MB = 1024 * 1024;
const uploadsRoot = path.resolve(process.cwd(), '.data/uploads');

async function countFiles(dir: string): Promise<number> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    let n = 0;
    for (const e of entries) {
      n += e.isDirectory() ? await countFiles(path.join(dir, e.name)) : 1;
    }
    return n;
  } catch {
    return 0;
  }
}

describe('uploadFile entry-point validation (T179)', () => {
  it('rejects a type no caller allows, before any storage write', async () => {
    const before = await countFiles(uploadsRoot);
    await expect(
      fileUploadService.uploadFile(Buffer.from('MZ'), 'evil.exe', 'application/x-msdownload', 't179-test')
    ).rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    expect(await countFiles(uploadsRoot)).toBe(before);
  });

  it('rejects a file over the derived 50MB cap, before any storage write', async () => {
    const before = await countFiles(uploadsRoot);
    await expect(
      fileUploadService.uploadFile(Buffer.alloc(50 * MB + 1, 1), 'big.pdf', 'application/pdf', 't179-test')
    ).rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    expect(await countFiles(uploadsRoot)).toBe(before);
  });

  it('rejects an undeterminable (empty) type — fail closed', async () => {
    await expect(
      fileUploadService.uploadFile(Buffer.from('data'), 'mystery', '', 't179-test')
    ).rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
  });

  it.each([
    ['design/approval print png', 'print.png', 'image/png'],
    ['approval stored-file fallback', 'print.bin', 'application/octet-stream'],
    ['approval proof / PO pdf', 'doc.pdf', 'application/pdf'],
    ['sample photo jpeg', 'photo.jpg', 'image/jpeg'],
    ['sample photo webp', 'photo.webp', 'image/webp'],
    ['presigned-set svg', 'art.svg', 'image/svg+xml'],
    ['presigned-set postscript', 'art.eps', 'application/postscript'],
    ['presigned-set illustrator', 'art.ai', 'application/illustrator'],
    ['PO integration fixture', 'fixture.txt', 'text/plain'],
  ])('accepts the %s caller case', async (_label, fileName, mimeType) => {
    const result = await fileUploadService.uploadFile(
      Buffer.from('caller-bytes'),
      fileName,
      mimeType,
      't179-test'
    );
    expect(result.fileSize).toBe(12);
    expect(result.mimeType).toBe(mimeType);
  });

  it('accepts a sample photo at its own caller limit (10MB)', async () => {
    const result = await fileUploadService.uploadFile(
      Buffer.alloc(10 * MB, 2),
      'photo.jpg',
      'image/jpeg',
      't179-test'
    );
    expect(result.fileSize).toBe(10 * MB);
  });

  it('accepts a file exactly at the derived cap (50MB, <= semantics)', async () => {
    const result = await fileUploadService.uploadFile(
      Buffer.alloc(50 * MB, 3),
      'max.pdf',
      'application/pdf',
      't179-test'
    );
    expect(result.fileSize).toBe(50 * MB);
  });
});
