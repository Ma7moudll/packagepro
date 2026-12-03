import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync, existsSync } from "node:fs"
import { resolve, dirname, isAbsolute } from "node:path"
import { createRequire } from "node:module"
import vm from "node:vm"
import ts from "typescript"

// T218m — whole-box pattern application as an ADDITION (reviewer
// decision on T215m study question Q6). The Patterns panel's tile
// click has always placed the pattern as ONE image layer on the
// currently selected face (opacity 0.15, multiply, scale 10x10).
// The decision: keep that default exactly, and add a second,
// explicit action that applies the same pattern layer to EVERY
// face the product model enumerates, in one store commit.
//
// Leg kinds, labelled honestly:
// - BEHAVIOUR legs run the REAL design store (compiled with the
//   same TS import elision as the app, the face-placement-q4
//   technique) plus the REAL T218m module.
// - GUARD legs (G1/G2) pin the pre-existing default path through
//   the store's addLayer with the panel's exact template — they
//   pass on the base by design, because the default must not move.
// - The SOURCE-PIN leg (W7) asserts the panel wiring the Node
//   runner cannot mount; the behaviour that wiring invokes is
//   covered by W1-W6.
// Failing-first on the base: lib/editor/pattern-whole-box.ts does
// not exist, so W1-W7 fail (module load / missing wiring) while
// the G guards pass — see log 01.
//
// The store's default design: mailer_box, 200 x 150 x 100 mm,
// canvas 600 x 300 px, and a default core whose model enumerates
// all 12 faces. A config-initialised mailer (printSides 1, the
// harness shape) enumerates exactly the 6 outside faces.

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

function loadStore() {
  const load = makeLoader()
  return load(resolve("lib/editor/state/store.ts")).useDesignStore
}

function loadWholeBox() {
  const load = makeLoader()
  return load(resolve("lib/editor/pattern-whole-box.ts"))
}

// The panel's exact single-face template (PatternsPanel.applyPattern),
// minus the faceId addLayer supplies from the selection.
const DOTS_SRC = "data:image/svg+xml,%3Csvg width='20' height='20' viewBox='0 0 20 20' xmlns='http://www.w3.org/2000/svg'%3E%3Ccircle cx='3' cy='3' r='1' fill='%23000'/%3E%3C/svg%3E"
function panelTemplate() {
  return {
    type: "image" as const,
    name: "Dots Pattern",
    visible: true,
    locked: false,
    opacity: 0.15,
    blendMode: "multiply" as const,
    rotation: 0,
    scale: { x: 10, y: 10 },
    imageProperties: { src: DOTS_SRC },
  }
}

function freshStore() {
  const useDesignStore = loadStore()
  useDesignStore.setState(useDesignStore.getInitialState(), true)
  return useDesignStore
}

function initMailer(useDesignStore: any) {
  useDesignStore.getState().initFromEditorConfig({
    product: {
      id: "harness-mailer",
      slug: "custom-mailer-box",
      name: "Mailer Box",
      type: "box",
      editorType: "mailer_box",
      candidateMaterials: ["cardboard-kraft"],
    },
    variant: {
      id: "harness-var",
      sku: "harness",
      sizeCode: null,
      materialCode: "cardboard-kraft",
      printMode: "full-color",
      printSides: 1,
      finish: "none",
      dimensions: { length: 115, width: 70, height: 38 },
    },
    material: { code: "cardboard-kraft", name: "Kraft", hex: "#d2b48c" },
    quantity: 100,
  })
  return useDesignStore.getState()
}

function patternLayers(state: any) {
  return state.layers.filter((l: any) => l.name === "Dots Pattern")
}

function byFace(layers: any[]) {
  const map = new Map<string, any[]>()
  for (const l of layers) {
    const arr = map.get(l.faceId) ?? []
    arr.push(l)
    map.set(l.faceId, arr)
  }
  return map
}

function stripIdFace(layer: any) {
  const { id, faceId, ...rest } = layer
  return rest
}

// ---------------------------------------------------------------- guards

test("G1 (guard): the default single-face placement is one layer on the selected face, panel settings intact", () => {
  const store = freshStore()
  const before = store.getState()
  assert.equal(before.ui.selectedFace, "front")
  const pastBefore = before.history.past.length
  store.getState().addLayer({ ...panelTemplate(), faceId: before.ui.selectedFace })
  const after = store.getState()
  const layers = patternLayers(after)
  assert.equal(layers.length, 1)
  assert.equal(layers[0].faceId, "front")
  assert.equal(layers[0].type, "image")
  assert.equal(layers[0].opacity, 0.15)
  assert.equal(layers[0].blendMode, "multiply")
  assert.deepEqual(layers[0].scale, { x: 10, y: 10 })
  assert.equal(layers[0].imageProperties.src, DOTS_SRC)
  assert.deepEqual(layers[0].position, { x: 300, y: 150 }) // canvas centre default
  assert.deepEqual(after.selectedLayerIds, [layers[0].id])
  assert.equal(after.history.past.length, pastBefore + 1)
})

test("G2 (guard): re-clicking the tile on the base path appends a duplicate layer (the semantics whole-box follows)", () => {
  const store = freshStore()
  store.getState().addLayer({ ...panelTemplate(), faceId: "front" })
  store.getState().addLayer({ ...panelTemplate(), faceId: "front" })
  const layers = patternLayers(store.getState())
  assert.equal(layers.length, 2)
  assert.ok(layers.every((l: any) => l.faceId === "front"))
  assert.notEqual(layers[0].id, layers[1].id)
})

// ---------------------------------------------------------------- whole-box

test("W1: whole-box on the default core covers every face the model enumerates, in one commit", () => {
  const { applyPatternToWholeBox, wholeBoxFaceIds } = loadWholeBox()
  const store = freshStore()
  const core = store.getState().history.present
  const faceIds = wholeBoxFaceIds(core)
  assert.deepEqual(faceIds, core.model.faces.map((f: any) => f.id))
  assert.equal(faceIds.length, 12) // the default core enumerates outside + inside
  const pastBefore = store.getState().history.past.length
  store.getState().applyCoreState((c: any) => applyPatternToWholeBox(c, panelTemplate()))
  const after = store.getState()
  const layers = patternLayers(after)
  assert.equal(layers.length, 12)
  const map = byFace(layers)
  for (const id of faceIds) assert.equal(map.get(id)?.length, 1, `face ${id}`)
  assert.equal(new Set(layers.map((l: any) => l.id)).size, 12) // distinct ids
  // the selected face's new layer is the selection, as addLayer selects its layer
  const front = map.get("front")![0]
  assert.deepEqual(after.selectedLayerIds, [front.id])
  // exactly one history step, and one undo removes the whole application
  assert.equal(after.history.past.length, pastBefore + 1)
  store.getState().undo()
  assert.equal(patternLayers(store.getState()).length, 0)
})

test("W2: whole-box on a config-initialised mailer covers exactly the 6 outside faces", () => {
  const { applyPatternToWholeBox } = loadWholeBox()
  const store = freshStore()
  const state = initMailer(store)
  assert.deepEqual(
    state.model.faces.map((f: any) => f.id),
    ["front", "back", "left", "right", "top", "bottom"],
  )
  store.getState().applyCoreState((c: any) => applyPatternToWholeBox(c, panelTemplate()))
  const layers = patternLayers(store.getState())
  assert.equal(layers.length, 6)
  assert.deepEqual(
    [...byFace(layers).keys()].sort(),
    ["back", "bottom", "front", "left", "right", "top"],
  )
})

test("W3: whole-box layers are shape-identical to the single-face layer (modulo id and faceId)", () => {
  const { applyPatternToWholeBox } = loadWholeBox()
  const single = freshStore()
  single.getState().addLayer({ ...panelTemplate(), faceId: "front" })
  const singleLayer = patternLayers(single.getState())[0]

  const whole = freshStore()
  whole.getState().applyCoreState((c: any) => applyPatternToWholeBox(c, panelTemplate()))
  const layers = patternLayers(whole.getState())
  assert.ok(layers.length > 1)
  for (const l of layers) assert.deepEqual(stripIdFace(l), stripIdFace(singleLayer))
})

test("W4: re-applying whole-box appends a second layer per face (duplicate semantics, no skip, no replace)", () => {
  const { applyPatternToWholeBox } = loadWholeBox()
  const store = freshStore()
  initMailer(store)
  const apply = () =>
    store.getState().applyCoreState((c: any) => applyPatternToWholeBox(c, panelTemplate()))
  apply()
  apply()
  const layers = patternLayers(store.getState())
  assert.equal(layers.length, 12)
  for (const [, arr] of byFace(layers)) assert.equal(arr.length, 2)
})

test("W5: whole-box after a single-face placement adds to it — the earlier layer is preserved", () => {
  const { applyPatternToWholeBox } = loadWholeBox()
  const store = freshStore()
  initMailer(store)
  store.getState().addLayer({ ...panelTemplate(), faceId: "front" })
  const firstId = patternLayers(store.getState())[0].id
  store.getState().applyCoreState((c: any) => applyPatternToWholeBox(c, panelTemplate()))
  const layers = patternLayers(store.getState())
  assert.equal(layers.length, 7) // 1 single-face + 6 whole-box
  const map = byFace(layers)
  assert.equal(map.get("front")?.length, 2)
  assert.ok(map.get("front")!.some((l: any) => l.id === firstId))
  for (const id of ["back", "left", "right", "top", "bottom"]) {
    assert.equal(map.get(id)?.length, 1, `face ${id}`)
  }
})

test("W6: a model with no faces is a no-op — the same core object comes back", () => {
  const { applyPatternToWholeBox } = loadWholeBox()
  const store = freshStore()
  const core = store.getState().history.present
  const empty = { ...core, model: { ...core.model, faces: [] } }
  assert.equal(applyPatternToWholeBox(empty, panelTemplate()), empty)
})

test("W7 (source pin): the panel wires the whole-box action through applyCoreState and keeps the tile default on addLayer", () => {
  const src = readFileSync(resolve("components/editor/panels/PatternsPanel.tsx"), "utf8")
  // the default path is untouched: the tile still places via addLayer on the selected face
  assert.match(src, /addLayer\(\{\s*\.\.\.patternTemplate\(name\),\s*faceId: selectedFace,?\s*\}\)/)
  // the addition: a separate handler committing the whole-box transform in one applyCoreState
  assert.match(src, /applyCoreState\(\(core\) => applyPatternToWholeBox\(core, patternTemplate\(name\)\)\)/)
  assert.match(src, /from "@\/lib\/editor\/pattern-whole-box"/)
  // the explicit control reuses the product's own "all" wording and box glyph — no invented label
  assert.match(src, /language === "ar" \? "الكل" : "All"/)
  assert.match(src, /\bBox\b/)
})
