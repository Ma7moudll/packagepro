// Batch T32 addendum (e) — generateDielineSVG output
// is inserted into pages with dangerouslySetInnerHTML
// (the simple flow, the template manager) and is
// downloaded as a file from the M7 fallback. Every
// string it interpolates is escaped, so a hostile
// colour or label cannot break out of the markup.

import { test } from "node:test"
import assert from "node:assert/strict"

import { generateDielineSVG } from "../lib/editor/utils/dieline-face-render.ts"
import type { DielineConfig } from "../lib/editor/utils/dieline-generator.ts"

const HOSTILE = 'red"/><script>alert(1)</script>'

function configWith(color: string, label: string): DielineConfig {
  return {
    width: 100,
    height: 80,
    faces: [
      { id: "front", label, x: 0, y: 0, width: 100, height: 80, color, isFlap: false, isGlued: false, rotation: 0 },
      { id: "top-flap", label, x: 0, y: 0, width: 100, height: 20, color, isFlap: true, isGlued: false, rotation: 0 },
    ],
    foldLines: [],
    cutLines: [],
  } as unknown as DielineConfig
}

test("a hostile colour or label cannot break out of the SVG", () => {
  const svg = generateDielineSVG(configWith(HOSTILE, HOSTILE), HOSTILE, false)
  assert.ok(!svg.includes("<script"), "no script element survives")
  assert.ok(!svg.includes('fill="red"/>'), "the attribute is not closed early")
  assert.ok(svg.includes("&lt;script&gt;"), "the payload is present only escaped")
  assert.ok(svg.includes("&quot;"), "quotes are escaped")
})

test("the polygon branch escapes too", () => {
  const config = configWith(HOSTILE, "LID")
  config.faces[0].points = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 80 },
  ]
  const svg = generateDielineSVG(config, "#ffffff", true)
  assert.ok(!svg.includes("<script"))
  assert.ok(svg.includes("&lt;script&gt;"))
})

test("ordinary values pass through unchanged", () => {
  const svg = generateDielineSVG(configWith("#c49a68", "TUCK FLAP"), "#f1f5f9", false)
  assert.ok(svg.includes('fill="#c49a68"'))
  assert.ok(svg.includes('fill="#f1f5f9"'))
  assert.ok(svg.includes("TUCK FLAP"))
})
