import type { Dieline, Panel } from '../../lib/dieline-gen';
import { polyBbox } from './geometry';

/** 2D affine in PDF order [a b c d e f]: x' = a x + c y + e, y' = b x + d y + f. Units mm, y down. */
export type Affine = [number, number, number, number, number, number];

export interface FacePlacement {
  faceId: string;
  panelId: string;
  /** Rotation/mirror of the face about its own centre: [a b c d]. */
  rot: [number, number, number, number];
  /** Human reason, kept so a reviewer can check it against the folded box. */
  why: string;
}

/**
 * Mailer (FEFCO 0427 style), printed side = outside of the box, blank seen from the printed side.
 * Face orientation is the editor's canonical net: faces upright around the front, top above front
 * (top v=0 is the back edge), bottom below front (bottom v=0 is the front edge).
 * Central column of the blank, top to bottom: tuck, lid, back-wall, bottom, front-wall.
 * Derived by following which face edge touches which neighbour in the blank. CLAIMED until a printer
 * or a person folds a proof: no mirroring is needed because the printed side is the outside view.
 */
export const MAILER_PLACEMENTS: FacePlacement[] = [
  { faceId: 'top', panelId: 'lid', rot: [-1, 0, 0, -1], why: 'lid hinges on the back wall: top v=0 (back edge) is the lid edge next to back-wall, i.e. lower' },
  { faceId: 'back', panelId: 'back-wall', rot: [1, 0, 0, 1], why: 'back wall hangs below the lid fold: its top edge (next to the top face) is the upper edge' },
  { faceId: 'bottom', panelId: 'bottom', rot: [-1, 0, 0, -1], why: 'bottom v=0 is the front edge, and front-wall is below the bottom in the blank' },
  { faceId: 'front', panelId: 'front-wall', rot: [-1, 0, 0, -1], why: 'front wall hangs below the bottom fold: its bottom edge is the upper edge' },
  { faceId: 'right', panelId: 'side-wall-l', rot: [0, -1, 1, 0], why: 'bottom is rotated 180, so the box right edge is on the blank left; face u=0 touches the front (lower), v=h touches the bottom (right)' },
  { faceId: 'left', panelId: 'side-wall-r', rot: [0, 1, -1, 0], why: 'bottom is rotated 180, so the box left edge is on the blank right; face u=w touches the front (lower), v=h touches the bottom (left)' },
];

export const PLACEMENTS: Record<string, FacePlacement[]> = { mailer_box: MAILER_PLACEMENTS };

export interface PlacedFace { placement: FacePlacement; panel: Panel; faceW: number; faceH: number; matrix: Affine }

/** Face-local mm (origin top-left of the face) -> blank mm. The face is centred on its panel. */
export function placeFace(d: Dieline, pl: FacePlacement, faceW: number, faceH: number): PlacedFace {
  const panel = d.panels.find((p) => p.id === pl.panelId);
  if (!panel) throw new Error(`dieline has no panel "${pl.panelId}"`);
  const b = polyBbox(panel.polygon);
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  const [a, bb, c, dd] = pl.rot;
  // p = centre + R * (q - faceCentre)
  const hx = faceW / 2, hy = faceH / 2;
  const e = cx - (a * hx + c * hy);
  const f = cy - (bb * hx + dd * hy);
  return { placement: pl, panel, faceW, faceH, matrix: [a, bb, c, dd, e, f] };
}

export function apply(m: Affine, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}
