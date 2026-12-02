declare module 'fontkit' {
  export interface Glyph { id: number; name: string; advanceWidth: number; path: { commands: Array<{ command: string; args: number[] }> } }
  export interface GlyphPosition { xAdvance: number; yAdvance: number; xOffset: number; yOffset: number }
  export interface Font {
    unitsPerEm: number; ascent: number; descent: number; familyName: string;
    hasGlyphForCodePoint(cp: number): boolean;
    layout(text: string, features?: string[] | Record<string, boolean>, script?: string, language?: string, direction?: 'ltr' | 'rtl'): { glyphs: Glyph[]; positions: GlyphPosition[] };
  }
  export function openSync(path: string): Font;
}
