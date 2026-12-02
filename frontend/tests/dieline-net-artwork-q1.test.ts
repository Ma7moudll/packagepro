// Q1 — artwork rendered on the flat net (M7 fallback path).
//
// The canonical (blueprint) dieline view already paints per-face artwork
// (pinned by tests/dieline-artwork.test.ts). The blueprint-absent path —
// M7DielineFallback, which is what every no-blueprint product shows —
// rendered geometry only: DielineCanvas computed the face textures, but
// DielineView's delegation dropped them and the fallback never painted
// artwork on any panel.
//
// These legs pin the Q1 assignment rule through the REAL legacy
// generator and the REAL canonical face sizing (facePanel, SPEC §7):
// a face's artwork paints on a net rect only where the generator's own
// face id AND the rect's dimensions agree with the face's printed size
// (the generator's documented 0.5 display scale). Where the legacy
// layout's ids contradict its dimensions (mailer: the l×h band panels
// are labelled bottom/top, the l×w hanging panels front/back), no
// artwork is painted and the face is reported withheld — the mapping
// is never re-invented.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { generateDieline, type DielineConfig } from "../lib/editor/utils/dieline-generator.ts"
import { facePanel } from "../lib/editor/geometry/units.ts"
import { assignNetArtwork } from "../lib/editor/utils/dieline-artwork.ts"

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8")

const DIMS = { length: 200, width: 150, height: 100 }
const ALL_FACES = [
  "front", "back", "left", "right", "top", "bottom",
  "inside_front", "inside_back", "inside_left", "inside_right", "inside_top", "inside_bottom",
] as const
const texturesFor = (prefix = "tex") =>
  Object.fromEntries(ALL_FACES.map((id) => [id, `${prefix}:${id}`]))

test("facePanel sizing the assignment relies on (SPEC §7)", () => {
  assert.deepEqual(facePanel(DIMS, "front"), { w: 200, h: 100 })
  assert.deepEqual(facePanel(DIMS, "back"), { w: 200, h: 100 })
  assert.deepEqual(facePanel(DIMS, "left"), { w: 150, h: 100 })
  assert.deepEqual(facePanel(DIMS, "right"), { w: 150, h: 100 })
  assert.deepEqual(facePanel(DIMS, "top"), { w: 200, h: 150 })
  assert.deepEqual(facePanel(DIMS, "bottom"), { w: 200, h: 150 })
  assert.deepEqual(facePanel(DIMS, "inside_front"), { w: 200, h: 100 })
})

test("folding carton: the four band panels paint, flaps and glue tab do not", () => {
  const dieline = generateDieline("folding_carton", DIMS)
  const { byIndex, withheld } = assignNetArtwork(dieline, texturesFor(), DIMS)
  const painted = [...byIndex.entries()].map(([i, src]) => ({ face: dieline.faces[i], src }))
  assert.deepEqual(
    painted.map((p) => p.face.id).sort(),
    ["back", "front", "left", "right"],
  )
  for (const p of painted) assert.equal(p.src, `tex:${p.face.id}`)
  // The top/bottom rects are tuck flaps (l × flapHeight), not the full
  // top/bottom faces — their artwork is withheld, visibly.
  assert.ok(withheld.includes("top"), "top withheld")
  assert.ok(withheld.includes("bottom"), "bottom withheld")
})

test("folding carton: measured placement — front artwork lands on the generator's front rect, undistorted", () => {
  const dieline = generateDieline("folding_carton", DIMS)
  const { byIndex } = assignNetArtwork(dieline, texturesFor(), DIMS)
  const frontIndex = dieline.faces.findIndex((f) => f.id === "front" && !f.isFlap)
  // Generator constants: padding 20, glueTab 15×0.5, flapHeight
  // min(75×0.7, 40×0.5) = 20 → front rect x=27.5+75, y=20+20, 100×50.
  const rect = dieline.faces[frontIndex]
  assert.deepEqual(
    { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    { x: 102.5, y: 40, width: 100, height: 50 },
  )
  assert.equal(byIndex.get(frontIndex), "tex:front")
  // No distortion: every painted rect's aspect equals its face's aspect.
  for (const [i] of byIndex) {
    const f = dieline.faces[i]
    const panel = facePanel(DIMS, f.id)
    assert.ok(Math.abs(f.width / f.height - panel.w / panel.h) < 1e-9, `${f.id} aspect`)
  }
})

test("mailer: id/dimension contradictions are withheld, the agreeing side panels paint", () => {
  const dieline = generateDieline("mailer_box", DIMS)
  const { byIndex, withheld } = assignNetArtwork(dieline, texturesFor(), DIMS)
  const paintedIds = [...byIndex.keys()].map((i) => dieline.faces[i].id)
  assert.deepEqual(paintedIds.sort(), ["left", "right"])
  // The band's l×h panels are labelled bottom/top and the hanging l×w
  // panels front/back: neither agrees with the printed face sizes, so
  // all four are withheld rather than painted under a guessed mapping.
  for (const id of ["front", "back", "top", "bottom"]) {
    assert.ok(withheld.includes(id as never), `${id} withheld`)
  }
})

test("shipping box: band paints; the inside_* RSC flaps are partial panels and stay unpainted", () => {
  const dieline = generateDieline("shipping_box", DIMS)
  const { byIndex, withheld } = assignNetArtwork(dieline, texturesFor(), DIMS)
  const paintedIds = [...byIndex.keys()].map((i) => dieline.faces[i].id)
  assert.deepEqual(paintedIds.sort(), ["back", "front", "left", "right"])
  assert.ok(withheld.includes("inside_front"), "inside_front flap withheld")
})

test("live update: a layer edit changes the painted texture; a dimension change moves it to the new rect", () => {
  const dieline = generateDieline("folding_carton", DIMS)
  const before = assignNetArtwork(dieline, texturesFor("v1"), DIMS)
  const edited = assignNetArtwork(dieline, texturesFor("v2"), DIMS)
  const frontIndex = dieline.faces.findIndex((f) => f.id === "front" && !f.isFlap)
  assert.equal(before.byIndex.get(frontIndex), "v1:front")
  assert.equal(edited.byIndex.get(frontIndex), "v2:front")

  const bigger = { length: 240, width: 150, height: 100 }
  const dieline2 = generateDieline("folding_carton", bigger)
  const moved = assignNetArtwork(dieline2, texturesFor(), bigger)
  const front2 = dieline2.faces.findIndex((f) => f.id === "front" && !f.isFlap)
  assert.equal(dieline2.faces[front2].width, 120)
  assert.equal(moved.byIndex.get(front2), "tex:front")

  // Removing the face's layers removes its artwork from the net.
  const cleared = assignNetArtwork(dieline, { left: "tex:left" }, DIMS)
  assert.equal(cleared.byIndex.has(frontIndex), false)
  assert.equal(cleared.byIndex.size, 1)
})

test("ambiguous correspondence: duplicate full-size rects paint once; a transposed rect never paints upright-by-guess", () => {
  const config: DielineConfig = {
    width: 400,
    height: 200,
    cutLines: [],
    foldLines: [],
    faces: [
      { id: "front", x: 0, y: 0, width: 100, height: 50, label: "Front A", color: "#fff" },
      { id: "front", x: 100, y: 0, width: 100, height: 50, label: "Front B", color: "#fff" },
      // left face is 150×100mm → 75×50 on the net; this rect is the
      // transpose (50×75): orientation is not established by the config.
      { id: "left", x: 200, y: 0, width: 50, height: 75, label: "Left T", color: "#fff" },
    ],
  }
  const { byIndex, withheld } = assignNetArtwork(config, texturesFor(), DIMS)
  assert.equal(byIndex.size, 1)
  assert.equal(byIndex.get(0), "tex:front")
  assert.ok(withheld.includes("left"), "transposed left withheld")
})

test("no textures (or none visible) paints nothing and withholds nothing", () => {
  const dieline = generateDieline("folding_carton", DIMS)
  assert.equal(assignNetArtwork(dieline, undefined, DIMS).byIndex.size, 0)
  assert.equal(assignNetArtwork(dieline, {}, DIMS).byIndex.size, 0)
  assert.deepEqual(assignNetArtwork(dieline, undefined, DIMS).withheld, [])
})

test("component wiring: the fallback paints assigned artwork and the SVG export stays geometry-only", () => {
  const fallback = read("components/editor/canvas/M7DielineFallback.tsx")
  assert.equal(fallback.includes("generateTextureFromLayers"), true, "fallback renders textures from the store layers")
  assert.equal(fallback.includes("assignNetArtwork"), true, "fallback uses the shared assignment rule")
  assert.equal(fallback.includes("data-dieline-artwork"), true, "painted artwork is detectable")
  assert.equal(fallback.includes("data-artwork-withheld"), true, "withheld artwork is visible in the UI")
  const exportBlock = /const handleExport = \(\) => \{([\s\S]*?)\n  \}\n/.exec(fallback)?.[1] ?? ""
  assert.ok(exportBlock.includes("generateDielineSVG(dieline, canvas.backgroundColor, polygonFaces)"), "export inputs unchanged")
  assert.equal(exportBlock.includes("assignNetArtwork"), false, "export does not consume artwork")
  assert.equal(exportBlock.includes("faceArtwork"), false, "export does not consume artwork")

  const view = read("components/editor/canvas/DielineView.tsx")
  assert.ok(view.includes("return <M7DielineFallback />"), "no-blueprint delegation unchanged")
})
