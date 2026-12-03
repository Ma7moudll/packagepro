import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync, existsSync } from "node:fs"
import { resolve, dirname, isAbsolute } from "node:path"
import { createRequire } from "node:module"
import vm from "node:vm"
import ts from "typescript"

// T219m — immediate text placement in 3D (reviewer decision on
// T215m study question Q7: YES). On the base, the Add panel's text
// buttons (Heading / Subheading / Body text) route through Q4's
// requestAdd, so in the 3D view a click creates NOTHING: it arms
// a click-a-face placement and shows the banner, and the text only
// exists after a second click on a face. The decision: in 3D the
// three text buttons place the text IMMEDIATELY on the currently
// selected face — the same immediate placement the 2D flow already
// produces — because a face is always selected. Q4's armed flow
// remains for choosing a different face with the other add kinds.
//
// The mechanism mirrors the module's own architecture: interception
// lives at the add-flow ENTRY, not in the store. The text buttons
// get their own entry (requestAddImmediate) that delegates to the
// store's addLayer in every view — exactly the delegation
// requestAdd performs whenever its interception rule does not
// apply (2D, or an explicit faceId). requestAdd itself is
// untouched, so every other add kind keeps Q4's behaviour.
//
// Leg kinds, labelled honestly:
// - BEHAVIOUR legs run the REAL design store (compiled with the
//   same TS import elision as the app, the face-placement-q4
//   technique) plus the REAL face-placement module.
// - GUARD legs (N6/N7) pin behaviour the decision does not change;
//   they pass on the base by design.
// - The SOURCE-PIN leg (N8) asserts the button wiring the Node
//   runner cannot mount; the behaviour that wiring invokes is
//   covered by N1-N5.
// Failing-first on the base: requestAddImmediate does not exist,
// so N1-N5 and N8 fail while the N6/N7 guards pass — see log 01.
//
// The store's default design: mailer_box, dimensions
// 200 x 150 x 100 mm, canvas = front panel 600 x 300 px.
// Face panels: front/back 600x300, left/right 450x300.

// Compile the actual client store, the placement module and their
// local dependencies with the same TS import elision as the app.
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
  return { store, placement }
}

// The three text buttons' exact partials (EditorLeftSidebar's
// renderTextPanel, EN strings).
const HEADING_PARTIAL = {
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
    letterSpacing: -1,
  },
}
const SUBHEADING_PARTIAL = {
  type: "text" as const,
  name: "Subheading",
  textProperties: {
    content: "Subheading",
    fontFamily: "Inter",
    fontSize: 20,
    fontWeight: 500,
    align: "center" as const,
    color: "#374151",
    lineHeight: 1.3,
    letterSpacing: 0,
  },
}
const BODY_PARTIAL = {
  type: "text" as const,
  name: "Body",
  textProperties: {
    content: "Body text",
    fontFamily: "Inter",
    fontSize: 14,
    fontWeight: 400,
    align: "left" as const,
    color: "#6b7280",
    lineHeight: 1.5,
    letterSpacing: 0,
  },
}
const SHAPE_PARTIAL = {
  type: "shape" as const,
  name: "Rectangle",
  shapeProperties: {
    shape: "rect",
    fill: "#e2e8f0",
    stroke: "#94a3b8",
    strokeWidth: 2,
    cornerRadius: 8,
  },
}

// ------------------------------------------------------------------
// The new default path (the Q7 pin, mirroring T218m's W7 pattern:
// the default asserted directly, plus source wiring)
// ------------------------------------------------------------------

test("N1 BEHAVIOUR (new default pin): one click on Heading in 3D places the text on the selected face at once, nothing armed", () => {
  const { store, placement } = loadAll()
  const s = () => store.getState()
  assert.equal(s().ui.viewMode, "3d")
  assert.equal(s().ui.selectedFace, "front")
  assert.equal(typeof placement.requestAddImmediate, "function", "the immediate entry exists")
  const id = placement.requestAddImmediate(store, { ...HEADING_PARTIAL })
  assert.ok(id, "a layer id comes back immediately — no second click")
  assert.equal(s().layers.length, 1)
  const layer = s().layers[0]
  assert.equal(layer.id, id)
  assert.equal(layer.type, "text")
  assert.equal(layer.faceId, "front")
  // The 2D flow's defaults for this face: centre of the front
  // canvas (600 x 300) and the button's own text properties.
  assert.deepEqual(layer.position, { x: 300, y: 150 })
  assert.deepEqual(layer.textProperties, HEADING_PARTIAL.textProperties)
  assert.deepEqual(s().selectedLayerIds, [id])
  // No armed placement, no banner state, and the user stays in 3D.
  assert.equal(placement.getPendingPlacement(), null)
  assert.equal(s().ui.viewMode, "3d")
})

test("N2 BEHAVIOUR: all three text buttons place immediately in 3D, each with its own defaults", () => {
  for (const partial of [HEADING_PARTIAL, SUBHEADING_PARTIAL, BODY_PARTIAL]) {
    const { store, placement } = loadAll()
    const s = () => store.getState()
    const id = placement.requestAddImmediate(store, { ...partial })
    assert.ok(id, `${partial.name} returns a layer id`)
    assert.equal(s().layers.length, 1)
    assert.equal(s().layers[0].name, partial.name)
    assert.equal(s().layers[0].faceId, "front")
    assert.deepEqual(s().layers[0].textProperties, partial.textProperties)
    assert.equal(placement.getPendingPlacement(), null)
  }
})

test("N3 BEHAVIOUR: switching the selected face first lands the text on the newly selected face", () => {
  const { store, placement } = loadAll()
  const s = () => store.getState()
  // The Q4 coexistence path: a plain face click in 3D (nothing
  // armed) selects the face; the next text click lands there.
  s().setSelectedFace("right")
  const id = placement.requestAddImmediate(store, { ...HEADING_PARTIAL })
  assert.ok(id)
  const layer = s().layers.find((l: any) => l.id === id)
  assert.equal(layer.faceId, "right")
  // Centre of the right face's canvas (450 x 300).
  assert.deepEqual(layer.position, { x: 225, y: 150 })
  assert.equal(placement.getPendingPlacement(), null)
  assert.equal(s().ui.viewMode, "3d")
})

test("N4 BEHAVIOUR: the 3D immediate result is the element the 2D flow produces for the same face", () => {
  const a = loadAll()
  a.store.getState().setViewMode("2d")
  const idA = a.placement.requestAdd(a.store, { ...HEADING_PARTIAL })
  const layerA = a.store.getState().layers.find((l: any) => l.id === idA)
  const b = loadAll()
  assert.equal(b.store.getState().ui.viewMode, "3d")
  const idB = b.placement.requestAddImmediate(b.store, { ...HEADING_PARTIAL })
  const layerB = b.store.getState().layers.find((l: any) => l.id === idB)
  const { id: _a, ...restA } = layerA
  const { id: _b, ...restB } = layerB
  assert.deepEqual(restB, restA)
})

test("N5 BEHAVIOUR: Q4's armed face-click placement still functions for the kinds that arm", () => {
  const { store, placement } = loadAll()
  const s = () => store.getState()
  const ret = placement.requestAdd(store, { ...SHAPE_PARTIAL })
  assert.equal(ret, "")
  assert.equal(s().layers.length, 0)
  assert.ok(placement.getPendingPlacement(), "the shape add still arms")
  const id = placement.placePendingOnFace(store, "left")
  assert.ok(id, "clicking a face still commits the pending placement")
  const layer = s().layers.find((l: any) => l.id === id)
  assert.equal(layer.faceId, "left")
  assert.deepEqual(layer.position, { x: 225, y: 150 })
  // Q4's commit still lands in the placed face's flat view.
  assert.equal(s().ui.selectedFace, "left")
  assert.equal(s().ui.viewMode, "2d")
  assert.equal(placement.getPendingPlacement(), null)
})

// ------------------------------------------------------------------
// Guards: behaviour the decision does not change
// ------------------------------------------------------------------

test("N6 GUARD: requestAdd with a text partial still arms in 3D (the text-templates path is outside the decision's scope)", () => {
  const { store, placement } = loadAll()
  const s = () => store.getState()
  const ret = placement.requestAdd(store, { ...HEADING_PARTIAL })
  assert.equal(ret, "")
  assert.equal(s().layers.length, 0)
  assert.ok(placement.getPendingPlacement(), "requestAdd's contract is unchanged")
})

test("N7 GUARD: the 2D text add is unchanged — immediate, on the selected face", () => {
  const { store, placement } = loadAll()
  const s = () => store.getState()
  s().setViewMode("2d")
  const id = placement.requestAdd(store, { ...HEADING_PARTIAL })
  assert.ok(id)
  assert.equal(s().layers.length, 1)
  assert.equal(s().layers[0].faceId, "front")
  assert.deepEqual(s().layers[0].position, { x: 300, y: 150 })
  assert.equal(placement.getPendingPlacement(), null)
})

// ------------------------------------------------------------------
// Source pin: the button wiring the Node runner cannot mount
// ------------------------------------------------------------------

test("N8 PIN (source): the three text buttons call the immediate entry; the shapes keep requestAdd", () => {
  const placementSrc = readFileSync(resolve("lib/editor/face-placement.ts"), "utf8")
  assert.match(placementSrc, /export function requestAddImmediate/, "the module exports the immediate entry")
  const src = readFileSync(resolve("components/editor/layout/EditorLeftSidebar.tsx"), "utf8")
  assert.match(src, /requestAddImmediate/, "the sidebar imports/uses the immediate entry")
  const immediateCalls = src.match(/requestAddImmediate\(useDesignStore, \{/g) ?? []
  assert.equal(immediateCalls.length, 3, "Heading, Subheading and Body route through the immediate entry")
  const armedCalls = src.match(/(?<!Immediate)requestAdd\(useDesignStore, \{/g) ?? []
  assert.equal(armedCalls.length, 1, "only the shapes grid keeps the armed entry")
})
