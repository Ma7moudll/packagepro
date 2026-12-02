/**
 * Safe-zone check for text layers. Text closer than `marginMm` to any edge of
 * its face (or past the edge) is flagged, because it risks the cut or a fold.
 * The margin is an ASSUMPTION (PRINT_SAFE_MARGIN_MM, default 3 mm), not a
 * printer value. Only text is checked: images and shapes are often full bleed
 * on purpose. The edge of the face is used on all four sides, including sides
 * that meet a fold; real fold-zone widths need the factory dieline.
 */
export interface SafeZoneFinding {
  layerId: string;
  faceId: string;
  kind: 'inside_margin' | 'outside_face';
  /** Smallest distance from the layer's bounds to a face edge; negative when past it. */
  clearanceMm: number;
}

export function rotatedHalfExtents(wMm: number, hMm: number, rotation: number) {
  const c = Math.abs(Math.cos(rotation)), s = Math.abs(Math.sin(rotation));
  return { hx: (c * wMm + s * hMm) / 2, hy: (s * wMm + c * hMm) / 2 };
}

/** Centre (cx, cy) and size are in mm, face-local, origin at the face's top-left. */
export function checkTextSafeZone(
  layer: { id: string; faceId: string; rotation: number },
  centre: { x: number; y: number },
  sizeMm: { w: number; h: number },
  face: { w: number; h: number },
  marginMm: number,
): SafeZoneFinding | null {
  const { hx, hy } = rotatedHalfExtents(sizeMm.w, sizeMm.h, layer.rotation);
  const clearance = Math.min(centre.x - hx, face.w - (centre.x + hx), centre.y - hy, face.h - (centre.y + hy));
  if (clearance >= marginMm) return null;
  return { layerId: layer.id, faceId: layer.faceId, kind: clearance < 0 ? 'outside_face' : 'inside_margin', clearanceMm: Math.round(clearance * 100) / 100 };
}
