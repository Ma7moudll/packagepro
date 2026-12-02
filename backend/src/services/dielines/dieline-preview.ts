import type { PanelMapEntry } from './dieline-map';

/**
 * Preview seam. A renderer takes the dieline blank size, an optional underlay (the uploaded SVG as a
 * data URI) and the panel map, and returns an SVG string. The standalone colour-test renderer being
 * built elsewhere plugs in here. `renderBasicPreview` is the built-in fallback: flat colour per face,
 * a letter "F" turned by the rotation/mirror, and the face name. It does not render a test design.
 */
export interface DielinePreviewInput {
  blankWidthMm: number;
  blankHeightMm: number;
  underlayDataUri: string | null;
  panels: PanelMapEntry[];
}
export type DielinePreviewRenderer = (input: DielinePreviewInput) => { svg: string };

const COLORS: Record<string, string> = { top: '#ef4444', bottom: '#f59e0b', front: '#22c55e', back: '#06b6d4', left: '#3b82f6', right: '#a855f7' };

export const renderBasicPreview: DielinePreviewRenderer = ({ blankWidthMm: W, blankHeightMm: H, underlayDataUri, panels }) => {
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}mm" height="${H}mm">`);
  parts.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  for (const p of panels) {
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
    const sx = p.mirror === 'horizontal' ? -1 : 1, sy = p.mirror === 'vertical' ? -1 : 1;
    const size = Math.min(p.w, p.h) * 0.5;
    parts.push(`<g><rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="${COLORS[p.faceId] ?? '#999'}" fill-opacity="0.55"/>`);
    parts.push(`<g transform="translate(${cx} ${cy}) rotate(${p.rotation}) scale(${sx} ${sy})"><text x="0" y="${size / 3}" font-size="${size}" font-family="sans-serif" font-weight="700" text-anchor="middle" fill="#111">F</text></g>`);
    parts.push(`<text x="${p.x + 2}" y="${p.y + 6}" font-size="5" font-family="sans-serif" fill="#111">${p.faceId}</text></g>`);
  }
  if (underlayDataUri) parts.push(`<image href="${underlayDataUri}" x="0" y="0" width="${W}" height="${H}" opacity="0.8"/>`);
  parts.push('</svg>');
  return { svg: parts.join('') };
};
