import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync, existsSync } from "node:fs"
import { resolve, dirname, isAbsolute } from "node:path"
import { createRequire } from "node:module"
import vm from "node:vm"
import ts from "typescript"

// Q5 — in-editor preset sizes + instant background fill + project
// rename (pattern gallery and project duplicate are findings, not
// builds — see the Q5 report; nothing here pins them).
//
// Measured gaps on the base (q4-3d-placement), log 02:
// - Presets: the full editor has free mm inputs only. The product
//   page's presets are the backend product's baseSizes (seed:
//   backend/prisma/seed.ts CATALOG_PRODUCTS[].sizes), fetched via
//   catalogApi.detail(slug); the editor never fetches them and
//   EditorConfig carries none. The legacy SIZE_PRESETS in
//   lib/editor/data/products-data.ts is unconsumed and disagrees
//   with the seed — not a usable source.
// - Background: canvas.backgroundColor (one design-wide colour) has
//   NO user control on the base; it is written only by product init,
//   material stock-follow and restore.
// - Rename: the design has no name field; the header title is
//   computed from type + dimensions and every save writes it.
//
// Leg kinds, labelled honestly:
// - BEHAVIOUR legs run the REAL design store (compiled with the same
//   TS import elision as the app, the face-placement-q4 technique)
//   plus the REAL Q5 modules.
// - PURE legs exercise the modules' arithmetic directly.
// - SOURCE-PIN legs (marked) assert component wiring the Node runner
//   cannot mount; the behaviour those wirings invoke is covered by
//   the legs above.
// Failing-first on the base: the three Q5 modules do not exist, so
// every leg fails at load — the features are absent, per log 02.
//
// The store's default design: mailer_box, dimensions 200 x 150 x 100
// mm, canvas = front panel 600 x 300 px (PX_PER_MM = 3).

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
  const presets = load(resolve("lib/editor/preset-sizes.ts"))
  const fill = load(resolve("lib/editor/background-fill.ts"))
  const names = load(resolve("lib/editor/design-name.ts"))
  const config = load(resolve("lib/editor/product-configuration.ts"))
  const manifest = load(resolve("lib/editor/services/dieline-manifest.ts"))
  return { store, presets, fill, names, config, manifest }
}

// The mailer detail exactly as the backend returns it for the seeded
// Custom Mailer Box (backend/prisma/seed.ts: sizeUnit 'cm', sizes
// f42/f52/f62/f72) — the same payload the product page consumes.
const MAILER_DETAIL = {
  sizeUnit: "cm",
  baseSizes: [
    { code: "f42", name: "Size F42 (115x70)", length: 11.5, width: 7, height: 3.8 },
    { code: "f52", name: "Size F52 (153x102)", length: 15.3, width: 10.2, height: 5.1 },
    { code: "f62", name: "Size F62 (196x127)", length: 19.6, width: 12.7, height: 6.4 },
    { code: "f72", name: "Size F72 (235x140)", length: 23.5, width: 14, height: 7.6 },
  ],
}

// ------------------------------------------------------------------
// Piece A — preset sizes
// ------------------------------------------------------------------

test("A1 PURE: presetSizesMm converts the product page's baseSizes from sizeUnit to mm", () => {
  const { presets } = loadAll()
  const list = presets.presetSizesMm(MAILER_DETAIL as never)
  assert.equal(list.length, 4)
  assert.deepEqual(list[1], {
    code: "f52",
    name: "Size F52 (153x102)",
    dimensions: { length: 153, width: 102, height: 51 },
  })
  assert.deepEqual(list[2].dimensions, { length: 196, width: 127, height: 64 })
})

test("A1 PURE: mm passes through, inch converts, unknown unit and bad rows yield nothing", () => {
  const { presets } = loadAll()
  assert.deepEqual(
    presets.presetSizesMm({ sizeUnit: "mm", baseSizes: [{ code: "a", name: "A", length: 90, width: 60, height: 30 }] } as never)[0].dimensions,
    { length: 90, width: 60, height: 30 },
  )
  assert.deepEqual(
    presets.presetSizesMm({ sizeUnit: "inch", baseSizes: [{ code: "a", name: "A", length: 2, width: 1, height: 0.5 }] } as never)[0].dimensions,
    { length: 50.8, width: 25.4, height: 12.7 },
  )
  assert.deepEqual(presets.presetSizesMm({ sizeUnit: "furlong", baseSizes: MAILER_DETAIL.baseSizes } as never), [])
  assert.deepEqual(presets.presetSizesMm(null), [])
  assert.deepEqual(
    presets.presetSizesMm({ sizeUnit: "mm", baseSizes: [{ code: "x", name: "X", length: 0, width: 10, height: 10 }] } as never),
    [],
  )
})

test("A1 PURE: the preset row shows only for a real list (>= 2), never for the single synthetic default", () => {
  const { presets } = loadAll()
  const real = presets.presetSizesMm(MAILER_DETAIL as never)
  assert.equal(presets.presetSizesVisible(real), true)
  const synthetic = presets.presetSizesMm({
    sizeUnit: "mm",
    baseSizes: [{ code: "default", name: "Custom Mailer Box", length: 265, width: 195, height: 60 }],
  } as never)
  assert.equal(synthetic.length, 1)
  assert.equal(presets.presetSizesVisible(synthetic), false)
  assert.equal(presets.presetSizesVisible([]), false)
})

test("A2 BEHAVIOUR: a preset pick lands the store on the preset dims with the canvas resynced, exactly as typing does", () => {
  const { store, presets, config } = loadAll()
  const s = () => store.getState()
  const list = presets.presetSizesMm(MAILER_DETAIL as never)
  const f62 = list.find((p: any) => p.code === "f62")
  assert.deepEqual(
    { ...s().model.dimensions },
    { length: 200, width: 150, height: 100 },
  )
  s().applyCoreState((core: any) =>
    presets.applyPresetSize(core, f62, ["length", "width", "height"]),
  )
  assert.deepEqual(
    { ...s().model.dimensions },
    { length: 196, width: 127, height: 64 },
  )
  // Front panel at the new dims: 196 x 64 mm at PX_PER_MM = 3.
  assert.deepEqual(
    { w: s().canvas.width, h: s().canvas.height },
    { w: 588, h: 192 },
  )

  // The typed path (three dimension-input commits of the same
  // values, each composing productDimensionEdit) lands identically.
  const typed = loadAll().store
  const t = () => typed.getState()
  t().applyCoreState((core: any) => config.productDimensionEdit(core, "length", 196))
  t().applyCoreState((core: any) => config.productDimensionEdit(core, "width", 127))
  t().applyCoreState((core: any) => config.productDimensionEdit(core, "height", 64))
  assert.deepEqual({ ...t().model.dimensions }, { ...s().model.dimensions })
  assert.deepEqual(
    { w: t().canvas.width, h: t().canvas.height },
    { w: s().canvas.width, h: s().canvas.height },
  )
})

test("A3 BEHAVIOUR: a preset applies only the axes the product configuration exposes", () => {
  const { presets } = loadAll()
  const core = {
    model: { type: "mailer_box", dimensions: { length: 200, width: 150, height: 100 } },
    canvas: { width: 600, height: 300 },
    ui: { selectedFace: "front" },
  }
  const f62 = presets.presetSizesMm(MAILER_DETAIL as never)[2]
  const next = presets.applyPresetSize(core as never, f62, ["length", "height"])
  assert.deepEqual(next.model.dimensions, { length: 196, width: 150, height: 64 })
})

test("A4 SOURCE-PIN: the sidebar fetches the product-page detail and wires chips through applyPresetSize; typed inputs keep composing productDimensionEdit", () => {
  const src = readFileSync(resolve("components/editor/layout/EditorRightSidebar.tsx"), "utf8")
  assert.match(src, /catalogApi\.detail\(/)
  assert.match(src, /presetSizesMm\(/)
  assert.match(src, /applyPresetSize\(/)
  assert.match(src, /data-preset-size/)
  assert.match(src, /productDimensionEdit\(s, dim, parseFloat/)
})

// ------------------------------------------------------------------
// Piece B — instant background fill
// ------------------------------------------------------------------

test("B1 PURE: applyBackgroundFill validates, normalizes and no-ops honestly", () => {
  const { fill } = loadAll()
  const core = { canvas: { width: 600, height: 300, backgroundColor: "#d2b48c" } }
  const next = fill.applyBackgroundFill(core as never, "#2563EB")
  assert.equal(next.canvas.backgroundColor, "#2563eb")
  assert.equal(next.canvas.width, 600)
  assert.equal(fill.applyBackgroundFill(core as never, "blue"), core)
  assert.equal(fill.applyBackgroundFill(core as never, "#12345"), core)
  assert.equal(fill.applyBackgroundFill(core as never, "#d2b48c"), core)
  assert.equal(fill.normalizeFillColour("#ABCDEF"), "#abcdef")
  assert.equal(fill.normalizeFillColour("red"), null)
})

test("B2 BEHAVIOUR: a swatch pick recolours the whole design background through the store, touching nothing else", () => {
  const { store, fill } = loadAll()
  const s = () => store.getState()
  const before = s().history.present
  s().applyCoreState((core: any) => fill.applyBackgroundFill(core, "#2563eb"))
  assert.equal(s().canvas.backgroundColor, "#2563eb")
  assert.deepEqual(
    { w: s().canvas.width, h: s().canvas.height },
    { w: before.canvas.width, h: before.canvas.height },
  )
  assert.equal(s().layers.length, before.layers.length)
  assert.deepEqual({ ...s().model.dimensions }, { ...before.model.dimensions })
})

test("B3 SOURCE-PIN: the sidebar's swatch grid is the ColorPicker preset palette and writes through applyBackgroundFill", () => {
  const sidebar = readFileSync(resolve("components/editor/layout/EditorRightSidebar.tsx"), "utf8")
  assert.match(sidebar, /applyBackgroundFill\(/)
  assert.match(sidebar, /data-bg-swatch/)
  assert.match(sidebar, /PRESET_COLORS/)
  const picker = readFileSync(resolve("components/editor/panels/ColorPicker.tsx"), "utf8")
  assert.match(picker, /export const PRESET_COLORS/)
})

// ------------------------------------------------------------------
// Piece C — project rename
// ------------------------------------------------------------------

test("C1 PURE: renameDesign trims, sets and clears; resolveDesignName prefers the name and falls back to the computed title", () => {
  const { names } = loadAll()
  const core = { model: { type: "mailer_box" } }
  const renamed = names.renameDesign(core as never, "  My Box  ")
  assert.equal(renamed.designName, "My Box")
  assert.equal(names.renameDesign(core as never, "   ").designName, undefined)
  assert.equal(names.renameDesign(renamed as never, "My Box"), renamed)
  assert.equal(names.resolveDesignName("My Box", "mailer box 200×150×100mm"), "My Box")
  assert.equal(names.resolveDesignName(undefined, "mailer box 200×150×100mm"), "mailer box 200×150×100mm")
  assert.equal(names.resolveDesignName("   ", "mailer box 200×150×100mm"), "mailer box 200×150×100mm")
})

test("C2 BEHAVIOUR: a rename committed through the store survives the real save/restore serialization round trip", () => {
  const { store, names, manifest } = loadAll()
  const s = () => store.getState()
  s().applyCoreState((core: any) => names.renameDesign(core, "Client Box"))
  assert.equal(s().designName, "Client Box")
  const saved = manifest.serializeDesignData(s().history.present)
  const { state } = manifest.deserializeDesignData(saved)
  assert.equal(state.designName, "Client Box")
  const restored = manifest.normalizeFromManifest(state, undefined)
  assert.equal(restored.designName, "Client Box")
})

test("C3 SOURCE-PIN: the header title resolves through the design name and the rename control commits through renameDesign; the core type carries the field", () => {
  const header = readFileSync(resolve("components/editor/layout/EditorHeader.tsx"), "utf8")
  assert.match(header, /resolveDesignName\(/)
  assert.match(header, /renameDesign\(/)
  assert.match(header, /data-rename-design/)
  const types = readFileSync(resolve("lib/editor/state/types.ts"), "utf8")
  assert.match(types, /designName\?: string/)
})
