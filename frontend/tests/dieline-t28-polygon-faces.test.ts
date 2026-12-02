// Batch T28 — polygon-face fidelity for the routed
// dieline conversion, behind its own flag
// (NEXT_PUBLIC_DIELINE_GEN_POLYGON_FACES, default
// OFF). With the flag on, each converted face also
// carries the library panel's polygon outline
// (points), the library's own panel id (panelId), and
// a colour chosen by panel kind. With it off, the
// conversion is exactly the pre-T28 lossy one.
//
// Pinned here:
// 1. The flag defaults off and the env switches it.
// 2. Flag off: no points/panelId anywhere, every
//    colour is the old neutral — for the products
//    checked, the conversion is unchanged.
// 3. Flag on, all 55 products: every face has points
//    and panelId; panelIds equal the library's panel
//    ids in order; each face's points bound exactly
//    the face's x/y/width/height; point counts equal
//    the library polygon lengths.
// 4. Colours are per kind: same kind, same colour;
//    different kinds present in one blank get
//    different colours; the old neutral never appears.
// 5. Non-rectangular panels survive: cup, envelope,
//    pillow_box and mailer_box each have a face whose
//    points are not just its bounding-box corners.
// 6. Library ids that are not FaceIds are preserved
//    in panelId (their `id` field still collapses —
//    the stated leftover).
// 7. The polygon flag alone (routing off) changes
//    nothing in the dispatcher's output.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

import {
  dielineConfigFromLibrary,
  dielineGenPolygonFacesEnabled,
  setDielineGenPolygonFacesForTests,
  setDielineGenRoutingForTests,
} from "../lib/editor/utils/dieline-gen-bridge.ts"
import { generateDieline as generateEditorDieline } from "../lib/editor/utils/dieline-generator.ts"
import { generateDieline as generateLibraryDieline } from "../lib/dieline-gen/index.ts"
import { PRODUCT_RENDER_TYPES, specForProduct } from "../lib/dieline-gen/render-prototype.ts"
import type { ModelDimensions, ProductType } from "../lib/editor/state/types.ts"

function catalogue(): { id: string; dims: ModelDimensions }[] {
  const src = readFileSync(new URL("../lib/editor/data/products-data.ts", import.meta.url), "utf8")
  const start = src.indexOf("export const PRODUCTS")
  const body = src.slice(start, src.indexOf("\n]", start))
  const out: { id: string; dims: ModelDimensions }[] = []
  for (const block of body.split(/\n  \{/).slice(1)) {
    const id = /id: "([a-z0-9_]+)"/.exec(block)?.[1]
    const d = /defaultDimensions: \{ length: ([\d.]+), width: ([\d.]+), height: ([\d.]+) \}/.exec(block)
    if (id && d) out.push({ id, dims: { length: +d[1], width: +d[2], height: +d[3] } })
  }
  return out
}

function libraryPanels(product: string, dims: ModelDimensions) {
  const { spec, options } = specForProduct(product, dims)
  return generateLibraryDieline(PRODUCT_RENDER_TYPES[product], spec, options).panels
}

test("the polygon-faces flag defaults off, and the env switches it", () => {
  const saved = process.env.NEXT_PUBLIC_DIELINE_GEN_POLYGON_FACES
  delete process.env.NEXT_PUBLIC_DIELINE_GEN_POLYGON_FACES
  setDielineGenPolygonFacesForTests(null)
  try {
    assert.equal(dielineGenPolygonFacesEnabled(), false)
    process.env.NEXT_PUBLIC_DIELINE_GEN_POLYGON_FACES = "1"
    assert.equal(dielineGenPolygonFacesEnabled(), true)
    setDielineGenPolygonFacesForTests(false)
    assert.equal(dielineGenPolygonFacesEnabled(), false)
  } finally {
    setDielineGenPolygonFacesForTests(null)
    if (saved === undefined) delete process.env.NEXT_PUBLIC_DIELINE_GEN_POLYGON_FACES
    else process.env.NEXT_PUBLIC_DIELINE_GEN_POLYGON_FACES = saved
  }
})

test("flag off: the conversion is exactly the pre-T28 lossy one", () => {
  setDielineGenPolygonFacesForTests(false)
  try {
    for (const { id, dims } of catalogue()) {
      const config = dielineConfigFromLibrary(id as ProductType, dims)
      assert.ok(config, `${id} should route`)
      for (const face of config.faces) {
        assert.equal("points" in face, false, `${id}: no points with the flag off`)
        assert.equal("panelId" in face, false, `${id}: no panelId with the flag off`)
        assert.equal(face.color, "#f8fafc", `${id}: neutral colour with the flag off`)
      }
    }
  } finally {
    setDielineGenPolygonFacesForTests(null)
  }
})

test("flag on: all 55 products carry points, panelIds and exact bounding boxes", () => {
  setDielineGenPolygonFacesForTests(true)
  try {
    for (const { id, dims } of catalogue()) {
      const config = dielineConfigFromLibrary(id as ProductType, dims)
      assert.ok(config, `${id} should route`)
      const panels = libraryPanels(id, dims)
      assert.equal(config.faces.length, panels.length, `${id}: face count`)
      assert.deepEqual(
        config.faces.map((f) => f.panelId),
        panels.map((p) => p.id),
        `${id}: panelIds equal the library panel ids in order`,
      )
      config.faces.forEach((face, i) => {
        const pts = face.points
        assert.ok(pts && pts.length >= 3, `${id}/${face.panelId}: points present`)
        assert.equal(pts.length, panels[i].polygon.length, `${id}/${face.panelId}: point count`)
        const xs = pts.map((pt) => pt.x)
        const ys = pts.map((pt) => pt.y)
        const eps = 1e-6
        assert.ok(Math.abs(Math.min(...xs) - face.x) < eps, `${id}/${face.panelId}: min x`)
        assert.ok(Math.abs(Math.min(...ys) - face.y) < eps, `${id}/${face.panelId}: min y`)
        assert.ok(Math.abs(Math.max(...xs) - (face.x + face.width)) < eps, `${id}/${face.panelId}: max x`)
        assert.ok(Math.abs(Math.max(...ys) - (face.y + face.height)) < eps, `${id}/${face.panelId}: max y`)
      })
    }
  } finally {
    setDielineGenPolygonFacesForTests(null)
  }
})

test("flag on: colours are per panel kind, and the old neutral never appears", () => {
  setDielineGenPolygonFacesForTests(true)
  try {
    for (const { id, dims } of catalogue()) {
      const config = dielineConfigFromLibrary(id as ProductType, dims)
      assert.ok(config, `${id} should route`)
      const panels = libraryPanels(id, dims)
      const byKind = new Map<string, string>()
      config.faces.forEach((face, i) => {
        assert.notEqual(face.color, "#f8fafc", `${id}: old neutral must not appear`)
        const kind = panels[i].kind
        if (byKind.has(kind)) assert.equal(face.color, byKind.get(kind), `${id}: kind ${kind} keeps one colour`)
        else byKind.set(kind, face.color)
      })
      const kinds = new Set(panels.map((p) => p.kind))
      if (kinds.size > 1) {
        assert.equal(byKind.size, kinds.size, `${id}: distinct kinds get distinct colours`)
      }
    }
  } finally {
    setDielineGenPolygonFacesForTests(null)
  }
})

test("flag on: non-rectangular panels survive the conversion", () => {
  setDielineGenPolygonFacesForTests(true)
  try {
    for (const { id, dims } of catalogue().filter((c) => ["cup", "envelope", "pillow_box", "mailer_box"].includes(c.id))) {
      const config = dielineConfigFromLibrary(id as ProductType, dims)
      assert.ok(config, `${id} should route`)
      const nonRect = config.faces.filter((face) => {
        const pts = face.points ?? []
        if (pts.length !== 4) return pts.length > 0
        return pts.some(
          (pt) =>
            ![face.x, face.x + face.width].includes(pt.x) || ![face.y, face.y + face.height].includes(pt.y),
        )
      })
      assert.ok(nonRect.length >= 1, `${id}: at least one non-rectangular face (got ${nonRect.length})`)
    }
    const cup = dielineConfigFromLibrary("cup" as ProductType, { length: 80, width: 90, height: 100 })
    const wrap = cup?.faces.find((f) => f.panelId === "wrap")
    assert.ok(wrap && (wrap.points?.length ?? 0) > 8, "the cup wrap keeps its many-point arc outline")
  } finally {
    setDielineGenPolygonFacesForTests(null)
  }
})

test("flag on: library panel ids are preserved in panelId, including non-FaceId ids", () => {
  setDielineGenPolygonFacesForTests(true)
  try {
    const config = dielineConfigFromLibrary("mailer_box" as ProductType, { length: 265, width: 195, height: 60 })
    assert.ok(config)
    const panelIds = config.faces.map((f) => f.panelId)
    for (const expected of ["back-wall", "dust-back-l", "roll-l", "tuck"]) {
      assert.ok(panelIds.includes(expected), `panelId ${expected} preserved`)
    }
    // The stated leftover: the FaceId-typed `id` field
    // still collapses those panels to "front".
    const dust = config.faces.find((f) => f.panelId === "dust-back-l")
    assert.equal(dust?.id, "front")
  } finally {
    setDielineGenPolygonFacesForTests(null)
  }
})

test("the polygon flag alone (routing off) changes nothing", () => {
  setDielineGenRoutingForTests(false)
  setDielineGenPolygonFacesForTests(true)
  try {
    const config = generateEditorDieline("mailer_box" as ProductType, { length: 265, width: 195, height: 60 })
    for (const face of config.faces) {
      assert.equal("points" in face, false)
      assert.equal("panelId" in face, false)
    }
  } finally {
    setDielineGenRoutingForTests(null)
    setDielineGenPolygonFacesForTests(null)
  }
})
