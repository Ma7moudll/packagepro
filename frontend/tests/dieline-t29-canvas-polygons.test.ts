// Batch T29 — the fallback component draws the T28
// polygon data: canvas clip-path + per-kind colour,
// and the SVG export emits <polygon>, all under the
// T28 polygon flag. The rendering helpers live in
// lib/editor/utils/dieline-face-render.ts (the
// component file is .tsx and cannot be imported by
// the node test runner); M7DielineFallback wires them
// to dielineGenPolygonFacesEnabled().
//
// Pinned here:
// 1. Flag-off SVG export is byte-identical to the
//    pre-T29 component: a golden sha256 computed from
//    the original generateSVG in M7DielineFallback
//    (git HEAD before this batch) for a fixed config.
// 2. Flag on + points: the export emits <polygon>
//    with the face's points and its own colour; a
//    face without points still emits the <rect>.
// 3. Flag on without points anywhere: export equals
//    the flag-off export exactly.
// 4. faceFillColor: pre-T29 rule with the flag off;
//    a polygon face uses its own colour with the
//    flag on, flap or not; flag on without points
//    keeps the old rule.
// 5. faceClipPath: exact bounding-box percentages
//    for a known face; undefined with the flag off,
//    without points, or for a degenerate box.
// 6. End to end: a routed cup config converted with
//    the T28 flag on exports a <polygon> for its
//    wrap; converted with it off, it does not.

import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"

import { faceClipPath, faceFillColor, generateDielineSVG } from "../lib/editor/utils/dieline-face-render.ts"
import {
  dielineConfigFromLibrary,
  setDielineGenPolygonFacesForTests,
} from "../lib/editor/utils/dieline-gen-bridge.ts"
import type { DielineConfig, DielineFace } from "../lib/editor/utils/dieline-generator.ts"
import type { ProductType } from "../lib/editor/state/types.ts"

const FIXED: DielineConfig = {
  width: 200,
  height: 120,
  faces: [
    { id: "front", x: 10, y: 10, width: 80, height: 50, label: "Front", color: "#dbeafe" },
    { id: "top", x: 10, y: 60, width: 80, height: 20, label: "Lid flap", color: "#fef3c7", isFlap: true },
  ],
  foldLines: [{ x1: 10, y1: 60, x2: 90, y2: 60 }],
  cutLines: [{ x1: 10, y1: 10, x2: 90, y2: 10 }],
}
// Computed from the pre-T29 generateSVG inside
// M7DielineFallback (git HEAD d4667b1e) run on FIXED
// with background "#f1f5f9".
const GOLDEN_SHA256 = "bc56e35722efe3b2179951a83b52fe746789099171fdcf3ee2fce38a638ab3dd"

test("flag-off SVG export is byte-identical to the pre-T29 component (golden hash)", () => {
  const svg = generateDielineSVG(FIXED, "#f1f5f9", false)
  assert.equal(createHash("sha256").update(svg).digest("hex"), GOLDEN_SHA256)
})

test("flag on: faces with points export as polygons in their own colour; faces without stay rects", () => {
  const withPoints: DielineConfig = {
    ...FIXED,
    faces: [
      { ...FIXED.faces[0], points: [{ x: 10, y: 10 }, { x: 90, y: 20 }, { x: 90, y: 60 }, { x: 10, y: 60 }] },
      FIXED.faces[1],
    ],
  }
  const svg = generateDielineSVG(withPoints, "#f1f5f9", true)
  assert.ok(svg.includes("<polygon"), "a polygon is emitted")
  assert.ok(svg.includes('points="10,10 90,20 90,60 10,60"'), "the face's own points are emitted")
  assert.ok(svg.includes('fill="#dbeafe"'), "the polygon uses the face colour, not the background")
  assert.ok(svg.includes("<rect"), "the points-less flap still exports as a rect")
  // The label text elements are unchanged.
  assert.ok(svg.includes(">Front<") || svg.includes("Front"), "labels still emitted")
})

test("flag on with no points anywhere equals the flag-off export exactly", () => {
  assert.equal(generateDielineSVG(FIXED, "#f1f5f9", true), generateDielineSVG(FIXED, "#f1f5f9", false))
})

test("faceFillColor follows the pre-T29 rule unless the face is a polygon face", () => {
  const plain: DielineFace = { id: "front", x: 0, y: 0, width: 10, height: 10, label: "F", color: "#dbeafe" }
  const flap: DielineFace = { ...plain, isFlap: true, color: "#fef3c7" }
  const poly: DielineFace = { ...plain, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }] }
  assert.equal(faceFillColor(plain, "#f1f5f9", false), "#f1f5f9")
  assert.equal(faceFillColor(flap, "#f1f5f9", false), "#fef3c7")
  assert.equal(faceFillColor(poly, "#f1f5f9", false), "#f1f5f9", "flag off: polygon data is ignored")
  assert.equal(faceFillColor(poly, "#f1f5f9", true), "#dbeafe", "flag on: the polygon face uses its own colour")
  assert.equal(faceFillColor(plain, "#f1f5f9", true), "#f1f5f9", "flag on without points keeps the old rule")
})

test("faceClipPath expresses the polygon in bounding-box percentages, and only for polygon faces", () => {
  const face: DielineFace = {
    id: "front", x: 10, y: 10, width: 80, height: 50, label: "F", color: "#dbeafe",
    points: [{ x: 10, y: 10 }, { x: 90, y: 35 }, { x: 10, y: 60 }],
  }
  assert.equal(faceClipPath(face, true), "polygon(0% 0%, 100% 50%, 0% 100%)")
  assert.equal(faceClipPath(face, false), undefined, "flag off: no clip-path")
  assert.equal(faceClipPath({ ...face, points: undefined }, true), undefined, "no points: no clip-path")
  assert.equal(faceClipPath({ ...face, width: 0 }, true), undefined, "degenerate box: no clip-path")
})

test("end to end: the routed cup exports its wrap as a polygon only when converted with the flag on", () => {
  const dims = { length: 80, width: 90, height: 100 }
  setDielineGenPolygonFacesForTests(true)
  try {
    const on = dielineConfigFromLibrary("cup" as ProductType, dims)
    assert.ok(on)
    const svgOn = generateDielineSVG(on, "#ffffff", true)
    assert.ok(svgOn.includes("<polygon"), "wrap polygon in the export")
    assert.ok(svgOn.includes('fill="#dbeafe"'), "wrap in the panel colour")
  } finally {
    setDielineGenPolygonFacesForTests(null)
  }
  setDielineGenPolygonFacesForTests(false)
  try {
    const off = dielineConfigFromLibrary("cup" as ProductType, dims)
    assert.ok(off)
    assert.ok(!generateDielineSVG(off, "#ffffff", true).includes("<polygon"), "no points, no polygon")
    assert.ok(!generateDielineSVG(off, "#ffffff", false).includes("<polygon"))
  } finally {
    setDielineGenPolygonFacesForTests(null)
  }
})
