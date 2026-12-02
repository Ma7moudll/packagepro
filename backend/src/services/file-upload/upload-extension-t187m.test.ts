import { describe, it, expect, vi } from 'vitest';
import { fileUploadService } from './upload.service';

// The presigned path signs locally; stub the signer so the test is
// deterministic offline. The stub echoes the command's Key into the URL,
// which makes the key construction observable exactly as in production
// (where fileUrl is built from the same key).
vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: async (_client: unknown, command: { input: { Key: string } }) =>
    `https://example.invalid/signed/${command.input.Key}`,
}));

// T187m (T160 F-10, second half): the stored key's extension is derived
// from the validated MIME type, not from the caller-supplied filename.
// Before this change uploadFile() and generatePresignedUploadUrl() both
// built the key with fileName.split('.').pop(), unchecked against the
// type T179's validateUpload() had just approved. These legs run in
// local-storage mode (no S3 credentials in the test environment), where
// uploadFile's returned fileUrl is /api/files/<key> — the key, and so the
// extension, is asserted from it. The uuid segment is random per call;
// assertions pin the folder and the extension only.
function keyOf(fileUrl: string): string {
  return fileUrl.replace(/^\/api\/files\//, '').replace(/^https:\/\/[^/]+\//, '');
}
function extensionOf(key: string): string | null {
  const last = key.split('/').pop() || '';
  const dot = last.lastIndexOf('.');
  return dot === -1 ? null : last.slice(dot + 1);
}

describe('stored-key extension derived from the validated MIME type (T187m)', () => {
  it.each([
    ['png named .html', 'photo.html', 'image/png', 'png'],
    ['jpeg named .exe', 'photo.exe', 'image/jpeg', 'jpg'],
    ['pdf named .png', 'doc.png', 'application/pdf', 'pdf'],
    ['png named with no dot', 'mystery', 'image/png', 'png'],
    ['webp named .jpg', 'photo.jpg', 'image/webp', 'webp'],
    ['svg named .png', 'art.png', 'image/svg+xml', 'svg'],
    ['postscript named .bin', 'art.bin', 'application/postscript', 'eps'],
    ['illustrator named .png', 'art.png', 'application/illustrator', 'ai'],
    ['text named .md', 'notes.md', 'text/plain', 'txt'],
  ])('uploadFile: %s is stored under the type’s extension', async (_label, fileName, mimeType, ext) => {
    const result = await fileUploadService.uploadFile(
      Buffer.from('caller-bytes'),
      fileName,
      mimeType,
      't187m-test'
    );
    expect(extensionOf(keyOf(result.fileUrl))).toBe(ext);
  });

  it.each([
    ['named .html', 'payload.html', null],
    ['named .exe', 'payload.exe', null],
    ['named .svg', 'payload.svg', null],
    ['named .bin', 'print.bin', null],
    ['named .pdf (allowlisted)', 'print.pdf', 'pdf'],
    ['named .png (allowlisted)', 'print.png', 'png'],
  ])(
    'uploadFile: octet-stream %s keeps no unvalidated extension',
    async (_label, fileName, ext) => {
      const result = await fileUploadService.uploadFile(
        Buffer.from('caller-bytes'),
        fileName,
        'application/octet-stream',
        't187m-test'
      );
      expect(extensionOf(keyOf(result.fileUrl))).toBe(ext);
    }
  );

  it.each([
    ['design caller png', 'design.png', 'image/png', 'png'],
    ['approval frozen print png', 'print.png', 'image/png', 'png'],
    ['approval proof pdf', 'proof-ORD-1.pdf', 'application/pdf', 'pdf'],
    ['po generated pdf', 'PO-1.pdf', 'application/pdf', 'pdf'],
    ['sample jpeg', 'photo.jpg', 'image/jpeg', 'jpg'],
    ['sample webp', 'photo.webp', 'image/webp', 'webp'],
    ['presigned-set svg', 'art.svg', 'image/svg+xml', 'svg'],
    ['presigned-set postscript', 'art.eps', 'application/postscript', 'eps'],
    ['presigned-set illustrator', 'art.ai', 'application/illustrator', 'ai'],
    ['po test fixture text/plain', 'fixture.txt', 'text/plain', 'txt'],
  ])('uploadFile control: the %s caller case keeps its extension', async (_label, fileName, mimeType, ext) => {
    const result = await fileUploadService.uploadFile(
      Buffer.from('caller-bytes'),
      fileName,
      mimeType,
      't187m-test'
    );
    expect(extensionOf(keyOf(result.fileUrl))).toBe(ext);
    expect(result.mimeType).toBe(mimeType);
  });

  it('generatePresignedUploadUrl derives the extension from the type too', async () => {
    const png = await fileUploadService.generatePresignedUploadUrl('photo.html', 'image/png');
    expect(extensionOf(keyOf(png.fileUrl))).toBe('png');
    const ai = await fileUploadService.generatePresignedUploadUrl('art.png', 'application/illustrator');
    expect(extensionOf(keyOf(ai.fileUrl))).toBe('ai');
  });

  it('T179 regression: a disallowed type still rejects before any write', async () => {
    await expect(
      fileUploadService.uploadFile(Buffer.from('MZ'), 'evil.exe', 'application/x-msdownload', 't187m-test')
    ).rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
  });
});
