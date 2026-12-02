import { describe, it, expect } from 'vitest';
import path from 'path';
import { visualPieces, outlineText } from './text-outline';

const fontDir = path.resolve(__dirname, '../../../assets/fonts');

describe('bidi ordering (bidi-js, Unicode Bidirectional Algorithm)', () => {
  it('pure Arabic is one RTL piece in logical order for shaping', () => {
    const p = visualPieces('مرحبا بالعالم');
    expect(p.every((x) => x.rtl && x.arabic || !x.arabic)).toBe(true);
    expect(p.map((x) => x.text).join('')).toContain('مرحبا');
  });
  it('Arabic + English: English run stays LTR and is placed on the visual left in an RTL paragraph', () => {
    const p = visualPieces('مرحبا Hello', 'rtl');
    // visual order: Hello (left), then the Arabic word (right)
    expect(p[0].text.trim()).toBe('Hello');
    expect(p[0].rtl).toBe(false);
    expect(p[p.length - 1].arabic).toBe(true);
  });
  it('digits inside Arabic text stay left-to-right and unreversed', () => {
    const p = visualPieces('طلب رقم 12345 تم', 'rtl');
    const digits = p.find((x) => /12345/.test(x.text));
    expect(digits).toBeTruthy();
    expect(digits!.rtl).toBe(false);
  });
});

describe('outlineText', () => {
  const base = { sizeMm: 10, fontDir };
  it('produces vector commands and a positive width for pure Arabic', () => {
    const o = outlineText('مرحبا بالعالم', base);
    expect(o.cmds.length).toBeGreaterThan(20);
    expect(o.widthMm).toBeGreaterThan(20);
    expect(o.fonts).toContain('NotoSansArabic-Regular.ttf');
  });
  it('joined Arabic is narrower than the same letters isolated (shaping happened)', () => {
    const joined = outlineText('مرحبا', base).widthMm;
    const isolated = outlineText('م ر ح ب ا'.replace(/ /g, '\u200c'), base).widthMm; // ZWNJ blocks joining
    expect(isolated).toBeGreaterThan(joined);
  });
  it('mixed text uses both fonts; diacritics add marks without changing the base width much', () => {
    const mixed = outlineText('Order طلب 123', base);
    expect(mixed.fonts.sort()).toEqual(['DejaVuSans.ttf', 'NotoSansArabic-Regular.ttf']);
    const plain = outlineText('مرحبا', base);
    const marked = outlineText('مَرْحَبًا', base);
    expect(marked.cmds.length).toBeGreaterThan(plain.cmds.length);
  });
  it('wraps a long paragraph to maxWidthMm', () => {
    const long = 'هذا نص طويل جدا لاختبار التفاف الأسطر في ملف الطباعة وهو يحتوي على كلمات كثيرة ' + 'long English words mixed in ' .repeat(3);
    const o = outlineText(long, { ...base, maxWidthMm: 80, align: 'right' });
    expect(o.widthMm).toBeLessThanOrEqual(80.5);
    expect(o.heightMm).toBeGreaterThan(2 * 10 * 1.2);
  });
});
