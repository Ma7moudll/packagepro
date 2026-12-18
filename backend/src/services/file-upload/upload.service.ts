import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'crypto';
import { constants as fsConstants } from 'fs';
import { mkdir, open, readFile, realpath, writeFile, unlink } from 'fs/promises';
import path from 'path';
import { ValidationError } from '../../utils/errors';

const s3Client = new S3Client({
  // Empty (compose optional pass-through) must mean "no custom endpoint",
  // not an empty-string endpoint handed to the SDK.
  endpoint: process.env.S3_ENDPOINT || undefined,
  region: process.env.S3_REGION || 'auto',
  credentials: {
    accessKeyId: process.env.S3_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',
  },
});

const BUCKET_NAME = process.env.S3_BUCKET_NAME || 'packagepro-files';
const CDN_URL = process.env.CDN_URL || '';

// Entry-point upload validation for uploadFile() (T179, T160 F-10). The
// limits are DERIVED from what this service's callers already enforce —
// uploadFile() itself previously validated nothing and relied on each
// caller. Allowed types are the union of: the presigned-upload policy in
// this file (generatePresignedUploadUrl), the sample-photo types the
// samples controller admits (image/webp joins the presigned set there),
// the approval flow's stored-file fallback type
// (application/octet-stream, approval.service), and the type an in-repo
// purchase-order integration fixture passes (text/plain). The size cap is
// the largest caller-side limit in the system: the presigned policy's
// 50MB ceiling, the same value as MAX_STORED_FILE_BYTES in
// stored-file-fetch.ts. Callers keep their own (often tighter) checks.
const UPLOAD_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/svg+xml',
  'image/webp',
  'application/pdf',
  'application/postscript',
  'application/illustrator',
  'application/octet-stream',
  'text/plain',
];
const UPLOAD_MAX_BYTES = 50 * 1024 * 1024; // 50MB, derived as above

function validateUpload(buffer: Buffer, mimeType: string): void {
  // Fail closed: an absent or unlisted type is rejected, as is any buffer
  // over the cap, before any storage write is attempted. Error shape and
  // wording mirror generatePresignedUploadUrl's ValidationError usage.
  if (!mimeType || !UPLOAD_ALLOWED_MIME_TYPES.includes(mimeType)) {
    throw new ValidationError(
      `File type ${mimeType || '(missing)'} not allowed. Allowed types: ${UPLOAD_ALLOWED_MIME_TYPES.join(', ')}`
    );
  }
  if (buffer.length > UPLOAD_MAX_BYTES) {
    throw new ValidationError('File size cannot exceed 50MB');
  }
}

// Stored-key extension, derived from the validated MIME type (T187m, the
// second half of T160 F-10). Before this change the extension was taken
// from the caller-supplied filename (fileName.split('.').pop()), unchecked
// against the type validateUpload() had just approved — a PNG named
// "photo.html" was stored under .html. The spellings follow what the repo
// already produces and serves: jpg for image/jpeg (the samples URL shape
// in files.routes.ts), eps for application/postscript and ai for
// application/illustrator (the presigned set's own caller cases), txt for
// text/plain (the purchase-order fixture).
const UPLOAD_EXTENSION_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/svg+xml': 'svg',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'application/postscript': 'eps',
  'application/illustrator': 'ai',
  'text/plain': 'txt',
};

// application/octet-stream is in the allowed set only as the approval
// flow's fallback for a stored file whose type was never recorded, so it
// has no fixed extension. For that one type the filename's extension is
// kept only when it is on this short allowlist of inert formats the local
// file route can serve (files.routes.ts MIME_BY_EXTENSION, minus svg —
// active content the route forces to download — and gif, which no caller
// produces); anything else is stored with no extension rather than under
// a claimed .html/.exe/.svg it was never validated as.
const OCTET_STREAM_EXTENSION_ALLOWLIST = ['pdf', 'png', 'jpg', 'jpeg', 'webp'];

/**
 * The extension for a stored key, from the validated MIME type — never
 * from the filename, except for the allowlisted octet-stream case above.
 * Returns '' when the key should carry no extension.
 */
function extensionForUpload(mimeType: string, fileName: string): string {
  const mapped = UPLOAD_EXTENSION_BY_MIME[mimeType];
  if (mapped) return mapped;
  if (mimeType === 'application/octet-stream') {
    const claimed = (fileName.split('.').pop() || '').toLowerCase();
    if (OCTET_STREAM_EXTENSION_ALLOWLIST.includes(claimed)) return claimed;
  }
  return '';
}

// When S3 credentials are absent — or still template placeholders (local dev,
// CI) — uploads are written to disk under LOCAL_UPLOAD_DIR and served back
// through GET /api/files/<key>.
const LOCAL_UPLOAD_DIR = path.resolve(process.cwd(), '.data/uploads');
export const isPlaceholder = (value?: string) =>
  !value || /^(your|change[-_]?me|<|example)/i.test(value.trim());
export function isS3Configured(): boolean {
  return (
    !isPlaceholder(process.env.S3_ACCESS_KEY_ID) &&
    !isPlaceholder(process.env.S3_SECRET_ACCESS_KEY)
  );
}

export interface UploadResult {
  fileId: string;
  fileName: string;
  fileUrl: string;
  fileSize: number;
  mimeType: string;
}

export class FileUploadService {
  // Local-only until an isolated private S3 policy is independently verified.
  // An object ACL cannot override a bucket-wide public-read policy.
  private requireLocalReviews(): void {
    if (isS3Configured()) throw new ValidationError('S3 artwork reviews are disabled pending verified private storage policy');
  }

  async writePrivateReview(buffer: Buffer, designId: string): Promise<string> {
    this.requireLocalReviews();
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(designId)) throw new ValidationError('Invalid review design');
    if (buffer.length > 10 * 1024 * 1024) throw new ValidationError('Review PDF exceeds 10MB');
    const key = `private-artwork-reviews/${designId}/${randomUUID()}.pdf`;
    const dest = path.join(LOCAL_UPLOAD_DIR, '..', key);
    await mkdir(path.dirname(dest), { recursive: true, mode: 0o700 });
    await writeFile(dest, buffer, { flag: 'wx', mode: 0o600 });
    return key;
  }

  async readPrivateReview(key: string): Promise<Buffer> {
    this.requireLocalReviews();
    if (!/^private-artwork-reviews\/[a-zA-Z0-9_-]{1,100}\/[a-f0-9-]{36}\.pdf$/.test(key)) throw new ValidationError('Invalid review storage key');
    const bytes = await readFile(path.join(LOCAL_UPLOAD_DIR, '..', key));
    if (bytes.length > 10 * 1024 * 1024) throw new ValidationError('Review PDF exceeds 10MB');
    return bytes;
  }

  async deletePrivateReview(key: string): Promise<void> {
    this.requireLocalReviews();
    if (!/^private-artwork-reviews\/[a-zA-Z0-9_-]{1,100}\/[a-f0-9-]{36}\.pdf$/.test(key)) throw new ValidationError('Invalid review storage key');
    await unlink(path.join(LOCAL_UPLOAD_DIR, '..', key));
  }
  /**
   * Generate presigned URL for direct upload from client
   */
  async generatePresignedUploadUrl(
    fileName: string,
    mimeType: string,
    maxSizeBytes: number = 10 * 1024 * 1024 // 10MB default
  ): Promise<{ uploadUrl: string; fileId: string; fileUrl: string }> {
    // Validate file type
    const allowedTypes = [
      'image/jpeg',
      'image/png',
      'image/svg+xml',
      'application/pdf',
      'application/postscript',
      'application/illustrator',
    ];

    if (!allowedTypes.includes(mimeType)) {
      throw new ValidationError(
        `File type ${mimeType} not allowed. Allowed types: ${allowedTypes.join(', ')}`
      );
    }

    // Validate file size
    if (maxSizeBytes > 50 * 1024 * 1024) {
      throw new ValidationError('File size cannot exceed 50MB');
    }

    const fileId = randomUUID();
    const extension = extensionForUpload(mimeType, fileName);
    const key = extension ? `uploads/${fileId}.${extension}` : `uploads/${fileId}`;

    const command = new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: key,
      ContentType: mimeType,
      ContentLength: maxSizeBytes,
    });

    const uploadUrl = await getSignedUrl(s3Client, command, {
      expiresIn: 3600, // 1 hour
    });

    const fileUrl = CDN_URL
      ? `${CDN_URL}/${key}`
      : `https://${BUCKET_NAME}.s3.amazonaws.com/${key}`;

    return {
      uploadUrl,
      fileId,
      fileUrl,
    };
  }

  /**
   * Upload file buffer to S3 (or local disk when S3 is not configured)
   */
  async uploadFile(
    buffer: Buffer,
    fileName: string,
    mimeType: string,
    folder: string = 'uploads'
  ): Promise<UploadResult> {
    validateUpload(buffer, mimeType);
    const fileId = randomUUID();
    const extension = extensionForUpload(mimeType, fileName);
    const key = extension ? `${folder}/${fileId}.${extension}` : `${folder}/${fileId}`;

    if (!isS3Configured()) {
      const dest = path.join(LOCAL_UPLOAD_DIR, key);
      await mkdir(path.dirname(dest), { recursive: true });
      await writeFile(dest, buffer);
      return {
        fileId,
        fileName,
        fileUrl: `/api/files/${key}`,
        fileSize: buffer.length,
        mimeType,
      };
    }

    const command = new PutObjectCommand({
      Bucket: BUCKET_NAME,
      Key: key,
      Body: buffer,
      ContentType: mimeType,
    });

    await s3Client.send(command);

    const fileUrl = CDN_URL
      ? `${CDN_URL}/${key}`
      : `https://${BUCKET_NAME}.s3.amazonaws.com/${key}`;

    return {
      fileId,
      fileName,
      fileUrl,
      fileSize: buffer.length,
      mimeType,
    };
  }

  /**
   * Generate presigned URL for file download
   */
  async generatePresignedDownloadUrl(
    fileKey: string,
    expiresIn: number = 3600
  ): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: BUCKET_NAME,
      Key: fileKey,
    });

    return getSignedUrl(s3Client, command, { expiresIn });
  }

  /**
   * Get public URL for file
   */
  getPublicUrl(fileKey: string): string {
    if (!isS3Configured()) {
      return `/api/files/${fileKey}`;
    }
    if (CDN_URL) {
      return `${CDN_URL}/${fileKey}`;
    }
    return `https://${BUCKET_NAME}.s3.amazonaws.com/${fileKey}`;
  }

  /**
   * Read a previously uploaded file from local disk (local-storage mode).
   * Returns null when the file does not exist or the key escapes the
   * upload root (path traversal guard).
   */
  async readLocalFile(
    fileKey: string,
    options: { maxBytes?: number } = {}
  ): Promise<{ buffer: Buffer; extension: string } | null> {
    try {
      // Containment: resolve symlinks on both sides before opening.
      // Threat boundary: this stops client-supplied keys (traversal, links
      // that already exist). It does not defend against a second local writer
      // swapping path components between this check and the open; the upload
      // directory is only written by this service, so that is out of scope.
      const safeRoot = await realpath(LOCAL_UPLOAD_DIR);
      const dest = await realpath(path.resolve(safeRoot, fileKey));
      if (!dest.startsWith(safeRoot + path.sep)) {
        return null;
      }
      const extension = path.extname(dest).replace('.', '');
      if (options.maxBytes === undefined) {
        return { buffer: await readFile(dest), extension };
      }
      // Bounded read from one descriptor: the cap is enforced on the bytes
      // actually read, so a file that grows after the check still cannot
      // exceed it. O_NOFOLLOW refuses a final-component symlink at open.
      const fh = await open(dest, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
      try {
        const info = await fh.stat();
        if (!info.isFile() || info.size > options.maxBytes) return null;
        const chunks: Buffer[] = [];
        let total = 0;
        for (;;) {
          const chunk = Buffer.allocUnsafe(Math.min(1024 * 1024, options.maxBytes + 1 - total));
          const { bytesRead } = await fh.read(chunk, 0, chunk.length, null);
          if (bytesRead === 0) break;
          total += bytesRead;
          if (total > options.maxBytes) return null;
          chunks.push(chunk.subarray(0, bytesRead));
        }
        return { buffer: Buffer.concat(chunks, total), extension };
      } finally {
        await fh.close();
      }
    } catch {
      return null;
    }
  }
}

export const fileUploadService = new FileUploadService();
