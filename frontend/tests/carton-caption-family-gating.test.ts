import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// Caption family gating — the "Prototype appearance" caption in
// DesignCanvas3D must appear only on the same families that actually
// receive the carton appearance (CARTON_APPEARANCE_FAMILIES, the gate
// BoxModels' useProductStock uses at line ~930). Before this change the
// caption was gated by the appearance flag alone, so with the flag
// defaulting ON it would also render over bags, pouches, cups and other
// non-carton products whose stock the appearance never touches.
//
// Two pins:
//  1. Source wiring: the caption render AND the position:relative
//     wrapper (which exists only to anchor the caption) are both gated
//     on CARTON_APPEARANCE_FAMILIES via the preview coverage family.
//  2. Family matrix: the real CARTON_APPEARANCE_FAMILIES set covers the
//     carton families (carton, rigid and friends) and excludes the
//     curved/soft/film families (bag, pouch, cup, ...).

import { CARTON_APPEARANCE_FAMILIES } from "../lib/editor/carton-material-appearance.ts"

const canvas = readFileSync(
  new URL("../components/editor/canvas/DesignCanvas3D.tsx", import.meta.url),
  "utf8",
)

test("the caption render is gated on the carton appearance families, not the flag alone", () => {
  // The caption element must be behind a condition that includes the
  // family gate; a flag-only `{appearanceOn && ...}` is the pre-change
  // shape and must not match.
  assert.match(
    canvas,
    /CARTON_APPEARANCE_FAMILIES\.has\(/,
    "DesignCanvas3D must reference the family gate",
  )
  assert.doesNotMatch(
    canvas,
    /\{appearanceOn && <CartonAppearanceCaption \/>/,
    "flag-only caption gating is the pre-change shape",
  )
})

test("the caption-anchoring position:relative follows the same family gate", () => {
  // The wrapper's position:relative exists only for the caption; it must
  // not be applied for non-carton families (pre-T33 rendering otherwise).
  assert.doesNotMatch(
    canvas,
    /position: appearanceOn \? "relative" : undefined/,
    "flag-only position gating is the pre-change shape",
  )
})

test("family matrix: carton families keep the caption", () => {
  for (const family of ["carton", "rigid", "snaplock", "autobottom", "mailer", "shipping"]) {
    assert.ok(CARTON_APPEARANCE_FAMILIES.has(family), `${family} must keep the caption`)
  }
})

test("family matrix: curved, soft and film families get no caption", () => {
  for (const family of ["bag", "pouch", "cup", "pizza", "sleeve", "pillow", "tube", "envelope", "flat", "label", "strip", "sewnbag", "footprint"]) {
    assert.equal(CARTON_APPEARANCE_FAMILIES.has(family), false, `${family} must not get the caption`)
  }
})
