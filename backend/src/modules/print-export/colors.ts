import sharp from 'sharp';

export interface Rgba { r: number; g: number; b: number; a: number }
export type Cmyk = [number, number, number, number]; // 0..1

const NAMED: Record<string, string> = { black: '#000000', white: '#ffffff' };

/** Parses #rgb, #rrggbb, #rrggbbaa, rgb(), rgba(), black, white, transparent. Returns null for anything else. */
export function parseCssColor(input: string | undefined | null): Rgba | null {
  if (typeof input !== 'string') return null;
  let s = input.trim().toLowerCase();
  if (s === 'transparent' || s === 'none') return { r: 0, g: 0, b: 0, a: 0 };
  if (NAMED[s]) s = NAMED[s];
  let m = /^#([0-9a-f]{3})$/.exec(s);
  if (m) { const h = m[1]; return { r: parseInt(h[0] + h[0], 16), g: parseInt(h[1] + h[1], 16), b: parseInt(h[2] + h[2], 16), a: 1 }; }
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s);
  if (m) return { r: parseInt(m[1].slice(0, 2), 16), g: parseInt(m[1].slice(2, 4), 16), b: parseInt(m[1].slice(4, 6), 16), a: m[2] ? parseInt(m[2], 16) / 255 : 1 };
  m = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*([0-9.]+)\s*)?\)$/.exec(s);
  if (m) {
    const [r, g, b] = [m[1], m[2], m[3]].map(Number);
    if (r > 255 || g > 255 || b > 255) return null;
    return { r, g, b, a: m[4] === undefined ? 1 : Math.min(1, Number(m[4])) };
  }
  return null;
}

/**
 * Deterministic UNMANAGED conversion used only when no ICC profile is configured.
 * Neutral greys become K only. This is not colour accurate and the report says so.
 */
export function naiveCmyk(r: number, g: number, b: number): Cmyk {
  const R = r / 255, G = g / 255, B = b / 255;
  const k = 1 - Math.max(R, G, B);
  if (k >= 1) return [0, 0, 0, 1];
  return [(1 - R - k) / (1 - k), (1 - G - k) / (1 - k), (1 - B - k) / (1 - k), k];
}

/** Colour conversion: sharp/lcms through the ICC profile when configured, otherwise the unmanaged formula. */
export class ColorConverter {
  private cache = new Map<string, Cmyk>();
  constructor(readonly iccProfilePath: string | null) {}
  get managed(): boolean { return this.iccProfilePath !== null; }

  async prepare(colors: Rgba[]): Promise<void> {
    for (const c of colors) await this.convert(c);
  }
  private key(c: Rgba) { return `${c.r},${c.g},${c.b}`; }
  private async convert(c: Rgba): Promise<Cmyk> {
    const k = this.key(c);
    const hit = this.cache.get(k);
    if (hit) return hit;
    let out: Cmyk;
    if (this.iccProfilePath) {
      const { data } = await sharp(Buffer.from([c.r, c.g, c.b]), { raw: { width: 1, height: 1, channels: 3 } })
        .toColourspace('cmyk').withIccProfile(this.iccProfilePath).raw().toBuffer({ resolveWithObject: true });
      out = [data[0] / 255, data[1] / 255, data[2] / 255, data[3] / 255];
    } else {
      out = naiveCmyk(c.r, c.g, c.b);
    }
    this.cache.set(k, out);
    return out;
  }
  get(c: Rgba): Cmyk {
    const v = this.cache.get(this.key(c));
    if (!v) throw new Error('colour not prepared');
    return v;
  }
}
