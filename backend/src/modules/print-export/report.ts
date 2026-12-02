export interface ImageReportEntry {
  layerId: string;
  faceId: string;
  pixelWidth: number;
  pixelHeight: number;
  placedWidthMm: number;
  placedHeightMm: number;
  effectiveDpi: number;
  belowThreshold: boolean;
}

export interface PrintReport {
  jobId: string;
  generatedAt: string;
  product: { type: string; dielineType: string; support: 'supported_by_assumption' | 'uploaded_dieline_confirmed' };
  /** Present when the export used an admin-uploaded, confirmed dieline. */
  dielineSource?: { kind: 'uploaded'; fileName: string; format: string; sha256: string; widthMm: number; heightMm: number; drawnLines: 'panel-map regions, not the uploaded drawing' };
  dimensionsMm: { length: number; width: number; height: number };
  boardThickness: { valueMm: number; source: 'env' | 'default-assumption'; verified: false };
  page: { widthMm: number; heightMm: number; trimWidthMm: number; trimHeightMm: number; bleedMm: number; cropMarks: boolean };
  color: { mode: 'cmyk'; managed: boolean; iccProfile: string | null; accuracy: 'UNKNOWN'; note: string };
  dpiThreshold: number;
  images: ImageReportEntry[];
  lowDpiImages: ImageReportEntry[];
  text: { layers: number; outlined: true; fonts: string[]; substitutions: Array<{ layerId: string; requested: string; used: string[] }> };
  faces: Array<{ faceId: string; panelId: string; layers: number }>;
  safeZone: { marginMm: number; source: 'assumption'; checked: 'text only'; findings: Array<{ layerId: string; faceId: string; kind: 'inside_margin' | 'outside_face'; clearanceMm: number }> };
  warnings: string[];
}

export function reportToText(r: PrintReport): string {
  const L: string[] = [];
  L.push(`PRINT EXPORT REPORT  job ${r.jobId}  ${r.generatedAt}`);
  L.push(`Product: ${r.product.type} (dieline: ${r.product.dielineType}, ${r.product.support})`);
  if (r.dielineSource) L.push(`Dieline source: uploaded file ${r.dielineSource.fileName} (${r.dielineSource.format}, sha256 ${r.dielineSource.sha256.slice(0, 12)}), confirmed panel map. Cut/fold lines in this PDF are drawn from ${r.dielineSource.drawnLines}.`);
  L.push(`Inner size: ${r.dimensionsMm.length} x ${r.dimensionsMm.width} x ${r.dimensionsMm.height} mm`);
  L.push(`Board thickness: ${r.boardThickness.valueMm} mm (${r.boardThickness.source}, NOT verified by a factory)`);
  L.push(`Page: ${r.page.widthMm.toFixed(2)} x ${r.page.heightMm.toFixed(2)} mm; trim ${r.page.trimWidthMm.toFixed(2)} x ${r.page.trimHeightMm.toFixed(2)} mm; bleed ${r.page.bleedMm} mm; crop marks ${r.page.cropMarks ? 'yes' : 'no'}`);
  L.push(`Colour: CMYK. ${r.color.managed ? `ICC profile ${r.color.iccProfile}` : 'NO ICC profile configured'}. Accuracy: ${r.color.accuracy}. ${r.color.note}`);
  L.push(`Images: ${r.images.length}; below ${r.dpiThreshold} effective DPI: ${r.lowDpiImages.length}`);
  for (const i of r.lowDpiImages) L.push(`  LOW DPI  layer ${i.layerId} on ${i.faceId}: ${i.pixelWidth}x${i.pixelHeight}px over ${i.placedWidthMm.toFixed(1)}x${i.placedHeightMm.toFixed(1)} mm = ${i.effectiveDpi.toFixed(0)} DPI`);
  L.push(`Text: ${r.text.layers} layer(s) converted to outlines. Fonts: ${r.text.fonts.join(', ') || 'none'}`);
  for (const s of r.text.substitutions) L.push(`  FONT SUBSTITUTION layer ${s.layerId}: requested "${s.requested}", outlined with ${s.used.join(', ')}`);
  for (const w of r.warnings) L.push(`WARNING: ${w}`);
  return L.join('\n') + '\n';
}
