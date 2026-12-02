import sharp from 'sharp';
import { AppError } from '../../utils/errors';
import { naiveCmyk } from './colors';

export const MAX_IMAGE_BYTES = 30_000_000;
export const MAX_IMAGE_PIXELS = 100_000_000;

export interface PreparedImage {
  width: number;
  height: number;
  /** Interleaved 8-bit C,M,Y,K, 255 = full ink, row major, top row first. */
  cmyk: Buffer;
  /** 8-bit alpha plane when the source has transparency. */
  alpha: Buffer | null;
  sourceFormat: string;
  sourceHadIcc: boolean;
}

export function decodeDataUrl(src: string): Buffer | null {
  const m = /^data:image\/(png|jpe?g|webp|gif|tiff?);base64,([A-Za-z0-9+/=\s]+)$/i.exec(src);
  if (!m) return null;
  const buf = Buffer.from(m[2].replace(/\s/g, ''), 'base64');
  if (buf.length > MAX_IMAGE_BYTES) throw new AppError(422, 'Image is larger than the print export limit', 'PRINT_EXPORT_IMAGE_TOO_LARGE');
  return buf;
}

/** Original pixels, converted to CMYK. With an ICC profile this goes through sharp/lcms, otherwise through the unmanaged formula. */
export async function prepareImage(buf: Buffer, iccProfilePath: string | null): Promise<PreparedImage> {
  let meta;
  try { meta = await sharp(buf, { limitInputPixels: MAX_IMAGE_PIXELS }).metadata(); }
  catch { throw new AppError(422, 'An image in the design could not be decoded', 'PRINT_EXPORT_IMAGE_INVALID'); }
  if (!meta.width || !meta.height) throw new AppError(422, 'An image in the design has no dimensions', 'PRINT_EXPORT_IMAGE_INVALID');
  const w = meta.width, h = meta.height;
  const rgba = await sharp(buf, { limitInputPixels: MAX_IMAGE_PIXELS }).ensureAlpha().toColourspace('srgb').raw().toBuffer();
  const n = w * h;
  let alpha: Buffer | null = null;
  let hasAlpha = false;
  const a = Buffer.alloc(n);
  for (let i = 0; i < n; i++) { a[i] = rgba[i * 4 + 3]; if (a[i] !== 255) hasAlpha = true; }
  if (hasAlpha) alpha = a;
  const cmyk = Buffer.alloc(n * 4);
  if (iccProfilePath) {
    const rgb = Buffer.alloc(n * 3);
    for (let i = 0; i < n; i++) { rgb[i * 3] = rgba[i * 4]; rgb[i * 3 + 1] = rgba[i * 4 + 1]; rgb[i * 3 + 2] = rgba[i * 4 + 2]; }
    const out = await sharp(rgb, { raw: { width: w, height: h, channels: 3 } }).toColourspace('cmyk').withIccProfile(iccProfilePath).raw().toBuffer();
    out.copy(cmyk);
  } else {
    for (let i = 0; i < n; i++) {
      const [c, m, y, k] = naiveCmyk(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
      cmyk[i * 4] = Math.round(c * 255); cmyk[i * 4 + 1] = Math.round(m * 255); cmyk[i * 4 + 2] = Math.round(y * 255); cmyk[i * 4 + 3] = Math.round(k * 255);
    }
  }
  return { width: w, height: h, cmyk, alpha, sourceFormat: meta.format ?? 'unknown', sourceHadIcc: !!meta.icc };
}
