// Batch T18 — roll-good strip: a PLAN OUTLINE of one
// cut segment of a roll, not a production dieline.
// This pattern serves the paper, plastic and
// water-activated adhesive tapes and the ribbon of the
// catalogue (T15 coverage: classed "not representable"
// there because a roll has no fold, score or glue-flap
// construction to generate).
//
// Spec contract for this type (the flat-pattern
// contract, stated here): length is the CUT SEGMENT
// length, entered directly — the library's spec range
// (25-1200 mm) applies to it. The catalogue's roll
// length (50000 mm for the tapes, 10000 mm for the
// ribbon) is not a spec dimension and is never drawn;
// since batch T19 it is representable as a RECORDED
// field, the rollLength option, carried on the
// dieline's options — the pattern remains one segment
// of the roll, and how many segments a roll yields is
// arithmetic on the two recorded numbers, not drawn.
// Width is the strip's width; height is the nominal
// thickness, which must equal thickness (validateSpec
// enforces it for this type). The catalogue writes the
// tapes as roll length x width x 1; a catalogue row
// maps as width = catalogue width, height = thickness
// = catalogue height (1), length = the segment length
// being cut.
//
// Geometry: one rectangular panel, no folds, no
// features. No stated parameters beyond the library's
// generic options. No manufacturing claims: the core,
// the winding and any adhesive or print repeat are not
// modelled.

import type { BoxSpec, Dieline, DielineOptions } from "./types.ts"
import { finalize, rectPanel } from "./build.ts"

export function generateStrip(spec: BoxSpec, options: DielineOptions): Dieline {
  const { length: L, width: W } = spec
  const roll = options.rollLength
  if (roll > 0 && roll < L) {
    throw new RangeError(`rollLength ${roll} mm is shorter than the cut segment length ${L} mm (a roll must hold at least one segment)`)
  }
  return finalize({
    type: "strip",
    spec,
    options,
    panels: [rectPanel("strip", "STRIP", "panel", 0, 0, L, W)],
    folds: [],
    features: [],
    styleNote:
      roll > 0
        ? `Roll-good strip prototype: a plan outline of one cut segment of a roll — a single rectangular panel, no folds. Length is the cut segment length entered directly; the roll length ${roll} mm is recorded in the options, not drawn, and is not a spec dimension. Width is the strip width; height is the nominal thickness and equals thickness by this type's stated spec contract. No manufacturing claims.`
        : "Roll-good strip prototype: a plan outline of one cut segment of a roll — a single rectangular panel, no folds. Length is the cut segment length entered directly; no roll length is recorded. Width is the strip width; height is the nominal thickness and equals thickness by this type's stated spec contract. No manufacturing claims.",
  })
}
