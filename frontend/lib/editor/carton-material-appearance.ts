// Batch T33 Part 3 — carton material appearance
// (prototype, logic layer).
//
// PROTOTYPE APPEARANCE ONLY. The colours and the
// flute pattern below are illustrative values chosen
// so the three boards read as visibly different on
// the carton models. They are not measured from real
// stock and are not a manufacturing specification.
//
// The keys are the real editor material codes (the
// editorCode mapping from batch T32 step 31):
// cardboard-kraft (brown kraft), cardboard-white
// (imported white), corrugated-white (the code the
// 3D canvas itself uses for the Egyptian-white look,
// DesignCanvas3D). The imported / Egyptian
// distinction remains a prototype label, not a
// catalogue fact (step 31).
//
// Each appearance carries a face colour, a paler
// inside, a darker board edge, and a flute pattern
// (a darker stripe on the edge colour) used as the
// corrugation cue on the panels' cut edges. The
// wiring lives in BoxModels' useProductStock, behind
// NEXT_PUBLIC_CARTON_MATERIAL_APPEARANCE (default
// off), and applies only to the carton families in
// CARTON_APPEARANCE_FAMILIES.

import type { BilingualLabel } from "./simple-flow.ts"

export interface CartonAppearance {
  face: string
  inside: string
  edge: string
  fluteStripe: string
  roughness: number
}

export const CARTON_APPEARANCES: Record<string, CartonAppearance> = {
  "cardboard-kraft": {
    face: "#a97c50",
    inside: "#d9c7a8",
    edge: "#8a6844",
    fluteStripe: "#54381e",
    roughness: 0.95,
  },
  "cardboard-white": {
    face: "#f7f7f4",
    inside: "#f1f1ec",
    edge: "#ddd8cc",
    fluteStripe: "#9d927c",
    roughness: 0.6,
  },
  "corrugated-white": {
    face: "#eee0ba",
    inside: "#e7d6ab",
    edge: "#d8c69a",
    fluteStripe: "#a8895a",
    roughness: 0.8,
  },
}

export const CARTON_APPEARANCE_LABEL: BilingualLabel = {
  en: "Prototype appearance — colours and flute texture are illustrative, not a manufacturing specification.",
  ar: "مظهر تجريبي — الألوان وملمس التمويج للتوضيح فقط، وليست مواصفة تصنيع.",
}

// The preview families whose models are cartons
// built from flat stock panels (BoxModels /
// StockPanel). Curved, soft and film products are
// deliberately out of scope.
export const CARTON_APPEARANCE_FAMILIES: ReadonlySet<string> = new Set([
  "carton",
  "snaplock",
  "autobottom",
  "mailer",
  "rigid",
  "rigid-variants",
  "magnetic-rigid",
  "shipping",
])

export interface FlutePattern {
  background: string
  stripe: string
  periodPx: number
  stripePx: number
}

// Batch T35 addendum A (step 44): stripe contrast
// raised under an approved data change — the stripe
// colours deepened and the duty widened (period 7,
// stripe 3) so the flute channels read at close-up
// zoom. The bounds are pinned by tests (contrast
// ratio between 1.8 and 3.2, stripe luminance above a
// near-black floor, ordering face > edge > stripe).
export function flutePatternFor(appearance: CartonAppearance): FlutePattern {
  return { background: appearance.edge, stripe: appearance.fluteStripe, periodPx: 7, stripePx: 3 }
}

// Resolve a model material string to an appearance,
// following the editor's own readings: exact codes
// first, then the DesignCanvas3D conventions
// (corrugated-white and "local"/Egyptian wording
// mean the Egyptian-white look; other white/coated
// strings mean the imported white). Anything else
// resolves to null and the model's stock is left
// exactly as it was.
export function appearanceForMaterial(material: string | undefined | null): CartonAppearance | null {
  if (!material) return null
  const m = material.toLowerCase()
  if (m === "cardboard-kraft" || m === "corrugated-kraft") return CARTON_APPEARANCES["cardboard-kraft"]
  if (m === "corrugated-white") return CARTON_APPEARANCES["corrugated-white"]
  if (m === "cardboard-white") return CARTON_APPEARANCES["cardboard-white"]
  if (m.includes("egyptian") || m.includes("local")) return CARTON_APPEARANCES["corrugated-white"]
  if (m.includes("kraft")) return CARTON_APPEARANCES["cardboard-kraft"]
  if (m.includes("white") || m.includes("coated")) return CARTON_APPEARANCES["cardboard-white"]
  return null
}
