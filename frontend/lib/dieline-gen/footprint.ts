// Batch T18 — footprint plan outline: a PLAN OUTLINE
// of a finished product's footprint, not a production
// dieline. This pattern serves the stamp with ink pad
// and bottle of the catalogue (T15 coverage: classed
// "not representable" there because the product is a
// finished good with no blank to generate). The
// outline is the only flat representation the product
// has; what it would be used for (a tray insert, a
// shelf plan, a case layout) is outside this library.
//
// Spec contract for this type (the flat-pattern
// contract, stated here): length x width are the plan
// dimensions; height is the nominal thickness, which
// must equal thickness (validateSpec enforces it for
// this type). The catalogue writes the product as
// 50 x 50 x 30; the 30 mm is the product's third
// dimension, not a plan dimension, and does not enter
// the outline — since batch T19 it is representable as
// a RECORDED field, the bodyHeight option, carried on
// the dieline's options. A catalogue row maps as
// length = catalogue length, width = catalogue width,
// height = thickness = a nominal thickness, and the
// catalogue height may be recorded as bodyHeight.
//
// Geometry: one polygon panel, a rounded rectangle.
// Each corner is a segmented arc of arcSegments / 4
// segments (the disc convention — the library
// represents curves as segmented polygons, never true
// arcs); with the stated default of 48 segments the
// chord deviation (sagitta) on a 5 mm radius is under
// 0.01 mm. cornerRadius 0 gives a plain rectangle of
// four vertices. Stated parameters: cornerRadius
// (default 5), arcSegments (default 48, divisible by
// 4). No folds, no features. No manufacturing claims.

import type { BoxSpec, Dieline, DielineOptions, Pt } from "./types.ts"
import { finalize, makePanel } from "./build.ts"

export function generateFootprint(spec: BoxSpec, options: DielineOptions): Dieline {
  const { length: L, width: W } = spec
  const r = options.cornerRadius
  if (r > Math.min(L, W) / 2) {
    throw new RangeError(`cornerRadius ${r} mm is larger than half the smaller plan side (${Math.min(L, W)} mm) — the corner arcs would overlap`)
  }
  let poly: Pt[]
  if (r === 0) {
    poly = [
      { x: 0, y: 0 },
      { x: L, y: 0 },
      { x: L, y: W },
      { x: 0, y: W },
    ]
  } else {
    const n = options.arcSegments / 4
    const corners: { cx: number; cy: number; start: number }[] = [
      { cx: L - r, cy: r, start: -Math.PI / 2 },
      { cx: L - r, cy: W - r, start: 0 },
      { cx: r, cy: W - r, start: Math.PI / 2 },
      { cx: r, cy: r, start: Math.PI },
    ]
    poly = []
    for (const corner of corners) {
      for (let i = 0; i < n; i++) {
        const a = corner.start + (i / n) * (Math.PI / 2)
        poly.push({ x: corner.cx + r * Math.cos(a), y: corner.cy + r * Math.sin(a) })
      }
    }
  }
  const panels = [makePanel("footprint", "FOOTPRINT", "panel", poly)]
  return finalize({
    type: "footprint",
    spec,
    options,
    panels,
    folds: [],
    features: [],
    styleNote:
      options.bodyHeight > 0
        ? `Footprint prototype: a plan outline of a finished product's footprint — one rounded-rectangle panel (segmented corner arcs, not true arcs), no folds, not a production dieline. Length x width are the plan dimensions; height is the nominal thickness and equals thickness by this type's stated spec contract. The body height ${options.bodyHeight} mm is recorded in the options as the product's stated height; it is not a plan dimension, does not enter the outline, and does not make this a box dieline. Corner radius and segment count are stated parameters. No manufacturing claims.`
        : "Footprint prototype: a plan outline of a finished product's footprint — one rounded-rectangle panel (segmented corner arcs, not true arcs), no folds, not a production dieline. Length x width are the plan dimensions; height is the nominal thickness and equals thickness by this type's stated spec contract. No body height is recorded. Corner radius and segment count are stated parameters. No manufacturing claims.",
  })
}
