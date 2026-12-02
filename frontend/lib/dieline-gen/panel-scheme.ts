// T157 Phase 1 — panel scheme layer over the existing dieline
// generators. DRAFT / LOCAL.
//
// For every panel of a generated dieline this layer produces one
// scheme entry: { panelId, face, panelType, rotation, mirror,
// region }. It is DERIVED from the dieline itself: the iteration
// is over the dieline's actual panels, the region is each panel's
// actual polygon bounding box in the blank (mm), and the
// classification is keyed by the panel's identity in the layout.
// A panel this layer does not know is an error, never a silent
// default — so a generator change that adds or renames a panel
// fails loudly here instead of producing a wrong scheme.
//
// Scheme conventions (T157 Step-1 plan, families F1–F5):
// - face: the erected box face the panel forms — top, bottom,
//   front, back, left, right — or "none" for a glue flap, which
//   forms no face.
// - panelType: lid / wall / side / bottom / flap. Side walls of a
//   box body are "side"; the rigid lid's skirt walls are "side";
//   glue, tuck, dust and roll-end panels are "flap"; a tuck-end
//   carton's closing flaps are its "lid" at each end.
// - rotation: the panel artwork's rotation in the flat layout
//   relative to the front panel's upright orientation, following
//   the plan tables (front 0, back 180, left 90, right 270 in the
//   cross layouts; RSC tube walls all 0 with flaps assigned by
//   tube position 0/90/180/270).
// - mirror: none for every Phase-1 panel — the plan tables for
//   F1–F5 specify no mirrored artwork (the rigid wrap's inside
//   mirroring is not drawn by the generator; see library.ts).
//
// Phase 3 (T157) adds tables for the newly dispatched types
// (snaplock, autobottom, pillow, carrier, bag, tube, flat),
// following the plan's family tables F4, F6, F7, F10, F12 with
// these stated derivations where a plan table does not name
// every panel:
// - F4 tube walls follow the Phase-1 tuck table (front/back
//   walls 0, side panels classified "wall", rotation 0); the
//   snap-lock / crash-lock bottom sets are classified by the
//   panel they hinge from (front-attached 0, back-attached 180,
//   side-attached 90/270), type "bottom" for the two main
//   flaps and "flap" for the side tab/side flaps, per the plan
//   table's "bottom panel(s) — interlock set" row.
// - Pillow wrap segments follow the cross-layout convention
//   (face-a front 0, side-a right 90, face-b back 180, side-b
//   left 270); the plan's "curved end flaps" are not separate
//   panels in the generator (see library.ts), so no scheme
//   entries exist for them.
// - Carrier: the plan's F6 bottom gusset is a seal feature in
//   the generator, not a panel, so it has no scheme entry.
// - Bag: the peel flap is classified face "top" (it closes the
//   top), type "flap", rotation 180, per the plan's F7 row.
// - Tube: the wrap is one continuous panel covering all four
//   side faces; it is classified front / wall / 0 as the plan's
//   F10 single wrap row, and the seam tab is face "none".
// - Flat: the single sheet is the plan's F12 front face panel,
//   classified front / wall / 0; no back face is generated
//   (its mirror convention is Q10).
// - mirror stays "none" for every Phase-3 panel too: the only
//   mirrored cases in the plan (rigid inside wrap, bag back,
//   flat back face) are asterisked to open question Q10, and
//   none of those panels is drawn by the generators.

import type { Dieline, Panel } from "./types.ts"

export type SchemeFace = "top" | "bottom" | "front" | "back" | "left" | "right" | "none"
export type SchemePanelType = "lid" | "wall" | "side" | "bottom" | "flap"
export type SchemeRotation = 0 | 90 | 180 | 270
export type SchemeMirror = "none" | "horizontal" | "vertical"

export interface PanelSchemeEntry {
  panelId: string
  face: SchemeFace
  panelType: SchemePanelType
  rotation: SchemeRotation
  mirror: SchemeMirror
  /** The panel's actual bounding box in the blank, mm. */
  region: { x: number; y: number; width: number; height: number }
}

type Classification = { face: SchemeFace; panelType: SchemePanelType; rotation: SchemeRotation }

const C = (face: SchemeFace, panelType: SchemePanelType, rotation: SchemeRotation): Classification => ({ face, panelType, rotation })

// Classification by panel id, per generator type. Every panel id
// the covered generators can emit is listed; anything else
// throws in panelScheme().
const TABLES: Record<string, Record<string, Classification>> = {
  mailer: {
    bottom: C("bottom", "bottom", 0),
    "front-wall": C("front", "wall", 0),
    "back-wall": C("back", "wall", 180),
    lid: C("top", "lid", 180),
    tuck: C("top", "flap", 180),
    "side-wall-l": C("left", "side", 90),
    "side-wall-r": C("right", "side", 270),
    "roll-l": C("left", "flap", 90),
    "roll-r": C("right", "flap", 270),
    "dust-back-l": C("back", "flap", 90),
    "dust-back-r": C("back", "flap", 270),
    "dust-front-l": C("front", "flap", 90),
    "dust-front-r": C("front", "flap", 270),
  },
  rsc: {
    glue: C("none", "flap", 0),
    "panel-l1": C("front", "wall", 0),
    "panel-w1": C("right", "wall", 0),
    "panel-l2": C("back", "wall", 0),
    "panel-w2": C("left", "wall", 0),
    "panel-l1-flap-top": C("top", "flap", 0),
    "panel-w1-flap-top": C("top", "flap", 90),
    "panel-l2-flap-top": C("top", "flap", 180),
    "panel-w2-flap-top": C("top", "flap", 270),
    "panel-l1-flap-bottom": C("bottom", "flap", 0),
    "panel-w1-flap-bottom": C("bottom", "flap", 90),
    "panel-l2-flap-bottom": C("bottom", "flap", 180),
    "panel-w2-flap-bottom": C("bottom", "flap", 270),
  },
  pizza: {
    bottom: C("bottom", "bottom", 0),
    "front-wall": C("front", "wall", 0),
    "back-wall": C("back", "wall", 180),
    lid: C("top", "lid", 180),
    "lid-front-flap": C("top", "flap", 180),
    "lid-flap-l": C("left", "flap", 90),
    "lid-flap-r": C("right", "flap", 270),
    "side-wall-l": C("left", "side", 90),
    "side-wall-r": C("right", "side", 270),
    "dust-back-l": C("back", "flap", 90),
    "dust-back-r": C("back", "flap", 270),
    "dust-front-l": C("front", "flap", 90),
    "dust-front-r": C("front", "flap", 270),
  },
  tuck: {
    glue: C("none", "flap", 0),
    front: C("front", "wall", 0),
    "side-r": C("right", "wall", 0),
    back: C("back", "wall", 0),
    "side-l": C("left", "wall", 0),
    "tuck-top": C("top", "lid", 180),
    "tuck-bottom": C("bottom", "lid", 180),
    "dust-top-side-l": C("top", "flap", 90),
    "dust-top-side-r": C("top", "flap", 270),
    "dust-bottom-side-l": C("bottom", "flap", 90),
    "dust-bottom-side-r": C("bottom", "flap", 270),
  },
  rigid: {
    "base-bottom": C("bottom", "bottom", 0),
    "base-front": C("front", "wall", 0),
    "base-back": C("back", "wall", 180),
    "base-left": C("left", "side", 90),
    "base-right": C("right", "side", 270),
    "lid-top": C("top", "lid", 0),
    "lid-front": C("front", "side", 0),
    "lid-back": C("back", "side", 180),
    "lid-left": C("left", "side", 90),
    "lid-right": C("right", "side", 270),
  },
  // --- Phase 3 tables (T157) ---
  snaplock: {
    glue: C("none", "flap", 0),
    front: C("front", "wall", 0),
    "side-r": C("right", "wall", 0),
    back: C("back", "wall", 0),
    "side-l": C("left", "wall", 0),
    "tuck-top": C("top", "lid", 180),
    "dust-top-side-l": C("top", "flap", 90),
    "dust-top-side-r": C("top", "flap", 270),
    "main-front": C("bottom", "bottom", 0),
    "main-back": C("bottom", "bottom", 180),
    "tabflap-side-l": C("bottom", "flap", 90),
    "tabflap-side-r": C("bottom", "flap", 270),
  },
  autobottom: {
    glue: C("none", "flap", 0),
    front: C("front", "wall", 0),
    "side-r": C("right", "wall", 0),
    back: C("back", "wall", 0),
    "side-l": C("left", "wall", 0),
    "tuck-top": C("top", "lid", 180),
    "dust-top-side-l": C("top", "flap", 90),
    "dust-top-side-r": C("top", "flap", 270),
    "bottom-main-front": C("bottom", "bottom", 0),
    "bottom-main-back": C("bottom", "bottom", 180),
    "bottom-side-side-l": C("bottom", "flap", 90),
    "bottom-side-side-r": C("bottom", "flap", 270),
  },
  pillow: {
    glue: C("none", "flap", 0),
    "face-a": C("front", "wall", 0),
    "side-a": C("right", "side", 90),
    "face-b": C("back", "wall", 180),
    "side-b": C("left", "side", 270),
  },
  carrier: {
    "gusset-l": C("left", "side", 90),
    front: C("front", "wall", 0),
    "gusset-r": C("right", "side", 270),
    back: C("back", "wall", 180),
  },
  bag: {
    flap: C("top", "flap", 180),
    back: C("back", "wall", 180),
    front: C("front", "wall", 0),
  },
  tube: {
    wrap: C("front", "wall", 0),
    tab: C("none", "flap", 0),
  },
  flat: {
    sheet: C("front", "wall", 0),
  },
}

function bboxOf(panel: Panel): { x: number; y: number; width: number; height: number } {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of panel.polygon) {
    minX = Math.min(minX, p.x)
    minY = Math.min(minY, p.y)
    maxX = Math.max(maxX, p.x)
    maxY = Math.max(maxY, p.y)
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

/**
 * Build the panel scheme for a generated dieline. One entry per
 * panel, in the dieline's panel order. Throws on a dieline type
 * with no classification table or on any panel the scheme does
 * not classify — completeness is enforced, never assumed.
 */
export function panelScheme(d: Dieline): PanelSchemeEntry[] {
  const table = TABLES[d.type]
  if (!table) {
    throw new Error(`panel scheme has no classification table for dieline type "${d.type}"`)
  }
  return d.panels.map((panel) => {
    const cls = table[panel.id]
    if (!cls) {
      throw new Error(`panel "${panel.id}" of dieline type "${d.type}" has no panel-scheme classification`)
    }
    return {
      panelId: panel.id,
      face: cls.face,
      panelType: cls.panelType,
      rotation: cls.rotation,
      mirror: "none" as SchemeMirror,
      region: bboxOf(panel),
    }
  })
}
