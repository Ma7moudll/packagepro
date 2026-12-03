import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync, existsSync } from "node:fs"
import { resolve, dirname, isAbsolute } from "node:path"
import { createRequire } from "node:module"
import vm from "node:vm"
import ts from "typescript"

// Q4 — placement from the 3D view + wall-view entry + align-to-face.
//
// The gap (verified Packhelp comparison, items 13/16/18/19): in
// Packhelp, hovering a 3D face highlights it and offers entry into
// that face's flat editor, and adding an element enters a
// click-a-face placement mode. On the base tree, clicking a 3D face
// only SELECTS it (no entry action, no hover highlight), adds from
// the panels create the layer immediately on the currently selected
// face wherever the user is, and the bottom bar's align trio is
// horizontal-only with crude constants (x = 50 / canvasWidth − 50),
// with no vertical align at all.
//
// Leg kinds, labelled honestly:
// - BEHAVIOUR legs run the REAL design store (compiled with the same
//   TS import elision as the app, the editor-live-selection.test.ts
//   technique — no substitute store) plus the REAL Q4 modules.
// - PURE legs exercise the align module's arithmetic directly.
// - SOURCE-PIN legs (marked) assert the component wiring that the
//   Node runner cannot mount (R3F canvas, bottom-bar buttons); the
//   behaviour those wirings invoke is covered by the legs above.
//
// The store's default design: mailer_box, dimensions
// 200 x 150 x 100 mm, canvas = front panel 600 x 300 px
// (PX_PER_MM = 3). Face panels: front/back 600x300, left/right
// 450x300, top/bottom 600x450. Safe-zone inset = SAFE_MM 5mm = 15px.

// Compile the actual client store, the Q4 modules and their local
// dependencies with the same TS import elision as the app.
function makeLoader() {
  const cache = new Map<string, { exports: any }>()
  const load = (file: string): any => {
    if (!existsSync(file) && existsSync(file + ".ts")) file += ".ts"
    const prior = cache.get(file)
    if (prior) return prior.exports
    const module = { exports: {} as any }
    cache.set(file, module)
    const nativeRequire = createRequire(file)
    const localRequire = (id: string) => {
      const target = id.startsWith("@/")
        ? resolve(id.slice(2))
        : id.startsWith(".")
          ? resolve(dirname(file), id)
          : null
      return target && isAbsolute(target) ? load(target) : nativeRequire(id)
    }
    const code = ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
    }).outputText
    const run = vm.runInThisContext(
      "(function(require,module,exports){" + code + "\n})",
      { filename: file },
    )
    run(localRequire, module, module.exports)
    return module.exports
  }
  return load
}

function loadAll() {
  const load = makeLoader()
  const store = load(resolve("lib/editor/state/store.ts")).useDesignStore
  const placement = load(resolve("lib/editor/face-placement.ts"))
  const align = load(resolve("lib/editor/align-to-face.ts"))
  return { store, placement, align }
}

const TEXT_PARTIAL = {
  type: "text" as const,
  name: "Heading",
  textProperties: {
    content: "Heading",
    fontFamily: "Inter",
    fontSize: 36,
    fontWeight: 700,
    align: "center" as const,
    color: "#000000",
    lineHeight: 1.2,
    letterSpacing: 0,
  },
}

// ------------------------------------------------------------------
// Piece 1 — wall-view entry from 3D (module driver over the real store)
// ------------------------------------------------------------------

test("P1 BEHAVIOUR: enterFaceView lands in the 2D face view of the pointed face", () => {
  const { store, placement } = loadAll()
  const s = () => store.getState()
  assert.equal(s().ui.viewMode, "3d")
  const ok = placement.enterFaceView(store, "left")
  assert.equal(ok, true)
  assert.equal(s().ui.selectedFace, "left")
  assert.equal(s().ui.viewMode, "2d")
  // The canvas is the left face's panel (width x height = 150 x 100 mm).
  assert.deepEqual(
    { w: s().canvas.width, h: s().canvas.height },
    { w: 450, h: 300 },
  )
})

test("P1 BEHAVIOUR: enterFaceView refuses a face the model does not carry", () => {
  const { store, placement } = loadAll()
  const s = () => store.getState()
  const ok = placement.enterFaceView(store, "flap")
  assert.equal(ok, false)
  assert.equal(s().ui.selectedFace, "front")
  assert.equal(s().ui.viewMode, "3d")
})

test("P1 BEHAVIOUR: inside faces are offered through their outer sibling rule", () => {
  const { store, placement } = loadAll()
  const s = () => store.getState()
  // The default face list carries inside faces; the validity rule is
  // the 3D canvas's own (face listed, or its outer sibling listed).
  assert.equal(placement.faceIsOffered("inside_left", s().model.faces), true)
  assert.equal(placement.faceIsOffered("inside_flap", s().model.faces), false)
  assert.equal(placement.enterFaceView(store, "inside_top"), true)
  assert.equal(s().ui.selectedFace, "inside_top")
})

// ------------------------------------------------------------------
// Piece 2 — click-a-face placement (store interception + commit)
// ------------------------------------------------------------------

test("P2 BEHAVIOUR: an add in the 3D view creates nothing and arms a pending placement", () => {
  const { store, placement } = loadAll()
  const s = () => store.getState()
  assert.equal(s().ui.viewMode, "3d")
  const ret = placement.requestAdd(store, { ...TEXT_PARTIAL })
  assert.equal(ret, "")
  assert.equal(s().layers.length, 0)
  const pending = placement.getPendingPlacement()
  assert.ok(pending, "a pending placement is armed")
  assert.equal(pending.partial.type, "text")
  assert.equal(pending.originFaceId, "front")
})

test("P2 BEHAVIOUR: clicking a face places the element on that face with the 2D defaults", () => {
  const { store, placement } = loadAll()
  const s = () => store.getState()
  placement.requestAdd(store, { ...TEXT_PARTIAL })
  const id = placement.placePendingOnFace(store, "right")
  assert.ok(id, "placement returns the new layer id")
  assert.equal(placement.getPendingPlacement(), null)
  const layer = s().layers.find((l: any) => l.id === id)
  assert.ok(layer)
  assert.equal(layer.faceId, "right")
  // Default position = centre of the right face's canvas (450 x 300).
  assert.deepEqual(layer.position, { x: 225, y: 150 })
  assert.deepEqual(s().selectedLayerIds, [id])
  // The user lands in the placed face's flat view, on that face.
  assert.equal(s().ui.selectedFace, "right")
  assert.equal(s().ui.viewMode, "2d")
})

test("P2 BEHAVIOUR: cancelling a pending placement creates nothing", () => {
  const { store, placement } = loadAll()
  const s = () => store.getState()
  placement.requestAdd(store, { ...TEXT_PARTIAL })
  assert.ok(placement.getPendingPlacement())
  placement.cancelPlacement()
  assert.equal(placement.getPendingPlacement(), null)
  assert.equal(placement.placePendingOnFace(store, "right"), null)
  assert.equal(s().layers.length, 0)
  assert.equal(s().ui.viewMode, "3d")
})

test("P2 BEHAVIOUR: a second add replaces the pending partial; still nothing is created", () => {
  const { store, placement } = loadAll()
  const s = () => store.getState()
  placement.requestAdd(store, { ...TEXT_PARTIAL })
  placement.requestAdd(store, {
    type: "shape",
    name: "Rectangle",
    shapeProperties: { shape: "rect", fill: "#e2e8f0", stroke: "#94a3b8", strokeWidth: 2 },
  })
  assert.equal(s().layers.length, 0)
  assert.equal(placement.getPendingPlacement()?.partial.type, "shape")
})

test("P2 BEHAVIOUR: adds outside the 3D view are NOT intercepted", () => {
  const { store, placement } = loadAll()
  const s = () => store.getState()
  s().setViewMode("2d")
  const id = placement.requestAdd(store, { ...TEXT_PARTIAL })
  assert.ok(id)
  assert.equal(s().layers.length, 1)
  assert.equal(s().layers[0].faceId, "front")
  assert.equal(placement.getPendingPlacement(), null)
})

test("P2 BEHAVIOUR: an add carrying an explicit faceId is NOT intercepted, even in 3D", () => {
  const { store, placement } = loadAll()
  const s = () => store.getState()
  const id = placement.requestAdd(store, {
    type: "shape",
    name: "Rectangle",
    faceId: "back",
    shapeProperties: { shape: "rect", fill: "#e2e8f0", stroke: "#94a3b8", strokeWidth: 2 },
  })
  assert.ok(id)
  assert.equal(s().layers.length, 1)
  assert.equal(s().layers[0].faceId, "back")
  assert.equal(placement.getPendingPlacement(), null)
})

test("P2 BEHAVIOUR: an authored position survives placement on the origin face only", () => {
  const { store, placement } = loadAll()
  const s = () => store.getState()
  const partial = {
    type: "image" as const,
    name: "upload.png",
    position: { x: 100, y: 100 },
    imageProperties: { src: "data:image/png;base64,x", naturalWidth: 10, naturalHeight: 10 },
  }
  placement.requestAdd(store, { ...partial })
  const idSame = placement.placePendingOnFace(store, "front")
  assert.deepEqual(s().layers.find((l: any) => l.id === idSame)?.position, { x: 100, y: 100 })

  const fresh = loadAll()
  const s2 = () => fresh.store.getState()
  fresh.placement.requestAdd(fresh.store, { ...partial })
  const idOther = fresh.placement.placePendingOnFace(fresh.store, "left")
  // On any other face the target face's centre default applies
  // (left panel 450 x 300 -> centre 225,150), never the origin
  // face's coordinates verbatim.
  assert.deepEqual(s2().layers.find((l: any) => l.id === idOther)?.position, { x: 225, y: 150 })
})

test("P2 BEHAVIOUR: placing on a face the model does not carry keeps the pending placement", () => {
  const { store, placement } = loadAll()
  const s = () => store.getState()
  placement.requestAdd(store, { ...TEXT_PARTIAL })
  assert.equal(placement.placePendingOnFace(store, "flap"), null)
  assert.ok(placement.getPendingPlacement(), "pending survives an un-offered face")
  assert.equal(s().layers.length, 0)
})

// ------------------------------------------------------------------
// Piece 3 — align-to-face (pure module + one store-driven leg)
// ------------------------------------------------------------------

const FRONT_PANEL = { w: 600, h: 300 } // front face at 200 x 100 mm
const RECT_LAYER: any = {
  id: "r1",
  type: "shape",
  name: "Rectangle",
  visible: true,
  locked: false,
  opacity: 1,
  blendMode: "normal",
  position: { x: 10, y: 20 },
  rotation: 0,
  scale: { x: 1, y: 1 },
  faceId: "front",
  shapeProperties: { shape: "rect", fill: "#e2e8f0", stroke: "#94a3b8", strokeWidth: 2 },
}

test("P3 PURE: the six actions align the layer extent against the safe-zone bounds", () => {
  const { align } = loadAll()
  // Rect extent is 100 x 100 (DesignCanvas2D's creation size), inset 15.
  assert.deepEqual(align.layerExtent(RECT_LAYER), { w: 100, h: 100 })
  assert.deepEqual(align.alignedPosition(RECT_LAYER, "left", FRONT_PANEL), { x: 65, y: 20 })
  assert.deepEqual(align.alignedPosition(RECT_LAYER, "center", FRONT_PANEL), { x: 300, y: 20 })
  assert.deepEqual(align.alignedPosition(RECT_LAYER, "right", FRONT_PANEL), { x: 535, y: 20 })
  assert.deepEqual(align.alignedPosition(RECT_LAYER, "top", FRONT_PANEL), { x: 10, y: 65 })
  assert.deepEqual(align.alignedPosition(RECT_LAYER, "middle", FRONT_PANEL), { x: 10, y: 150 })
  assert.deepEqual(align.alignedPosition(RECT_LAYER, "bottom", FRONT_PANEL), { x: 10, y: 235 })
})

test("P3 PURE: scale and rotation change the aligned extent (rotated AABB)", () => {
  const { align } = loadAll()
  const scaled: any = { ...RECT_LAYER, scale: { x: 2, y: 1 } }
  assert.deepEqual(align.layerExtent(scaled), { w: 200, h: 100 })
  assert.deepEqual(align.alignedPosition(scaled, "right", FRONT_PANEL), { x: 485, y: 20 })
  const rotated: any = { ...RECT_LAYER, rotation: Math.PI / 2 }
  assert.deepEqual(align.layerExtent(rotated), { w: 100, h: 100 })
  const wide: any = { ...RECT_LAYER, scale: { x: 2, y: 1 }, rotation: Math.PI / 2 }
  assert.deepEqual(align.layerExtent(wide), { w: 100, h: 200 })
  assert.deepEqual(align.alignedPosition(wide, "bottom", FRONT_PANEL), { x: 10, y: 185 })
})

test("P3 PURE: text extent comes from the measurer; image extent from natural size", () => {
  const { align } = loadAll()
  const text: any = {
    ...RECT_LAYER,
    type: "text",
    shapeProperties: undefined,
    textProperties: {
      content: "HELLO",
      fontFamily: "Inter",
      fontSize: 40,
      fontWeight: 700,
      lineHeight: 1.2,
      letterSpacing: 0,
      align: "left",
      color: "#000000",
    },
  }
  const measure = (t: string) => t.length * 30
  assert.deepEqual(align.layerExtent(text, measure), { w: 150, h: 48 })
  assert.deepEqual(align.alignedPosition(text, "top", FRONT_PANEL, measure), { x: 10, y: 39 })

  const image: any = {
    ...RECT_LAYER,
    type: "image",
    shapeProperties: undefined,
    scale: { x: 0.5, y: 0.5 },
    imageProperties: { src: "x", naturalWidth: 400, naturalHeight: 300 },
  }
  assert.deepEqual(align.layerExtent(image), { w: 200, h: 150 })
})

test("P3 PURE: a layer with no measurable extent aligns its centre point", () => {
  const { align } = loadAll()
  const image: any = {
    ...RECT_LAYER,
    type: "image",
    shapeProperties: undefined,
    imageProperties: { src: "x" }, // no natural size recorded
  }
  assert.equal(align.layerExtent(image), null)
  assert.deepEqual(align.alignedPosition(image, "left", FRONT_PANEL), { x: 15, y: 20 })
  assert.deepEqual(align.alignedPosition(image, "bottom", FRONT_PANEL), { x: 10, y: 285 })
})

test("P3 BEHAVIOUR: the bottom bar's calls move a real store layer to the computed position", () => {
  const { store, align } = loadAll()
  const s = () => store.getState()
  s().setViewMode("2d")
  const id = s().addLayer({
    type: "shape",
    name: "Rectangle",
    shapeProperties: { shape: "rect", fill: "#e2e8f0", stroke: "#94a3b8", strokeWidth: 2 },
  })
  const layer = s().layers.find((l: any) => l.id === id)
  const panel = { w: s().canvas.width, h: s().canvas.height }
  // Exactly the wiring EditorBottomBar performs per action:
  const next = align.alignedPosition(
    { ...layer, position: align.alignedPosition(layer, "right", panel) },
    "bottom",
    panel,
  )
  s().updateLayer(id, (l: any) => ({ ...l, position: next }))
  assert.deepEqual(s().layers.find((l: any) => l.id === id)?.position, { x: 535, y: 235 })
})

// ------------------------------------------------------------------
// Source pins (labelled): component wiring the Node runner cannot mount
// ------------------------------------------------------------------

test("P2 BEHAVIOUR: the store's own addLayer never intercepts (the general contract is unchanged)", () => {
  // Non-panel consumers (template application, keyboard
  // shortcuts, session restore, other store tests) call the store
  // directly; in the 3D view with no faceId the layer must still
  // be created immediately, exactly as on the base. Interception
  // lives only in requestAdd, the add-flow entry the panels call.
  const { store, placement } = loadAll()
  const s = () => store.getState()
  assert.equal(s().ui.viewMode, "3d")
  const id = s().addLayer({ ...TEXT_PARTIAL })
  assert.ok(id, "the store creates the layer immediately")
  assert.equal(s().layers.length, 1)
  assert.equal(placement.getPendingPlacement(), null)
})

test("PIN (source): DesignCanvas3D wires the overlay and the placement commit", () => {
  const src = readFileSync(resolve("components/editor/canvas/DesignCanvas3D.tsx"), "utf8")
  assert.match(src, /FaceActionOverlay/, "the face-action overlay is mounted")
  assert.match(src, /placePendingOnFace/, "a click commits a pending placement")
  assert.match(src, /cancelPlacement/, "leaving the view cancels a pending placement")
  assert.match(src, /onPointerMove/, "hovering the model tracks the pointed face")
  const overlay = readFileSync(resolve("components/editor/canvas/FaceActionOverlay.tsx"), "utf8")
  assert.match(overlay, /data-q4-face-view/, "the entry chip renders")
  assert.match(overlay, /enterFaceView/, "the chip enters the pointed face's view")
  assert.match(overlay, /data-q4-placement/, "the placement banner renders")
  assert.match(overlay, /cancelPlacement/, "the banner cancels the placement")
})

test("PIN (source): the pointed face clears on container leave, never on raycast leave", () => {
  // The face-view chip sits at the top of the canvas container,
  // off the box: a raycast pointer-leave clear would unmount the
  // chip before any real pointer path could reach it (the Q4
  // resumption rig caught exactly that). The lifecycle that keeps
  // the entry reachable: clear on the wrapper's mouse leave only.
  const src = readFileSync(resolve("components/editor/canvas/DesignCanvas3D.tsx"), "utf8")
  assert.match(src, /onMouseLeave=\{\(\) => setPointedFace\(null\)\}/, "the wrapper clears the pointed face")
  assert.doesNotMatch(src, /onPointerLeave=\{\(\) => setPointedFace\(null\)\}/, "no raycast-leave clear remains")
  assert.match(src, /if \(faceId\) setPointedFace/, "hover updates only on a resolved face (null resolutions never clear)")
})

test("PIN (source): DesignCanvas3D keeps its pre-Q4 internal definitions intact", () => {
  // The Q4 wiring must not disturb the components this file already
  // carried (a wiring edit once removed them; the lib-level suite
  // cannot see a missing component definition, so pin them here).
  const src = readFileSync(resolve("components/editor/canvas/DesignCanvas3D.tsx"), "utf8")
  for (const name of ["function LoadingBox", "function useFaceValidity", "function FaceHighlight", "function SpinBox", "function PickBridge"]) {
    assert.match(src, new RegExp(name.replace(" ", "\\s+")), `${name} still defined`)
  }
})

test("PIN (source): the add panels route their adds through requestAdd", () => {
  for (const rel of [
    "components/editor/layout/EditorLeftSidebar.tsx",
    "components/editor/panels/TextTemplatesPanel.tsx",
    "components/editor/panels/ElementsLibraryPanel.tsx",
    "components/editor/panels/UploadPanel.tsx",
    "components/editor/panels/BrandKitPanel.tsx",
  ]) {
    const src = readFileSync(resolve(rel), "utf8")
    assert.match(src, /requestAdd\(useDesignStore,/, `${rel} routes adds through requestAdd`)
  }
})

test("PIN (source): EditorBottomBar wires all six align actions through the align module", () => {
  const src = readFileSync(resolve("components/editor/layout/EditorBottomBar.tsx"), "utf8")
  assert.match(src, /align-to-face/)
  for (const action of ["left", "center", "right", "top", "middle", "bottom"]) {
    assert.match(src, new RegExp(`handleAlign\\("${action}"\\)`))
  }
})
