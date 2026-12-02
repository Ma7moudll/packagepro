// Batch T61 (PROPOSED, LOCAL, not approved) — the SVG cut layer and
// bleed layer must carry one outline per separate piece of the blank.
// Before this batch, svg.ts used only the largest silhouette loop for
// every type except rigid and rigid_magnetic, so the two-piece types
// pocket (two webs) and sewnbag (two pieces) lost the second piece's
// cut outline and bleed outline. The panels still rendered as light
// face fills, so the SVG looked complete.
// Controls: rigid already draws both pieces (2 paths) and rsc is one
// connected blank (1 path); both counts must not change.
import { test } from "node:test"
import assert from "node:assert/strict"
import { generateDieline, renderDielineSvg } from "../lib/dieline-gen/index.ts"

const group = (svg: string, id: string) => (svg.match(new RegExp(`<g id="${id}"[^>]*>([\\s\\S]*?)</g>`)) ?? [, ""])[1]
const pathCount = (svg: string, id: string) => (group(svg, id).match(/<path /g) ?? []).length

const CASES: [string, Parameters<typeof generateDieline>[0], Parameters<typeof generateDieline>[1], number][] = [
  // [name, type, spec, expected outline paths in cut and in bleed]
  ["pocket", "pocket", { length: 250, width: 300, height: 0.5, thickness: 0.5 }, 2],
  ["sewnbag", "sewnbag", { length: 300, width: 400, height: 1, thickness: 1 }, 2],
  ["rigid (control, two pieces)", "rigid", { length: 120, width: 90, height: 60, thickness: 2 }, 2],
  ["rsc (control, one connected blank)", "rsc", { length: 120, width: 90, height: 100, thickness: 2 }, 1],
]

for (const [name, type, spec, expected] of CASES) {
  test(`${name}: cut layer and bleed layer each carry ${expected} outline path(s), one per piece`, () => {
    const svg = renderDielineSvg(generateDieline(type, spec, { bleed: 3 }))
    assert.equal(pathCount(svg, "cut"), expected, `${name}: cut layer outline paths`)
    assert.equal(pathCount(svg, "bleed"), expected, `${name}: bleed layer outline paths`)
  })
}
