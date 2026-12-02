// Batch T194m — the simple editor "Change product"
// chooser: flag resolution and the guarded switch rule.
//
// Pins:
// - the flag is OFF by default: unset, "0" and any
//   other value are off; only exactly "1" is on; the
//   test override takes precedence (the production
//   path is exercised with the override held at null
//   and the env var set per case, the T172 pattern);
// - the switch rule (lib/editor/change-product.ts):
//   dimensions carry only when they pass the flow's
//   product-independent size validation, otherwise
//   they reset to the new product's catalogue
//   defaults; material carries only when the new
//   product offers its editor code, otherwise it
//   resets to the first flow material the product
//   offers; a non-empty artwork note is cleared and
//   an unsupported print side resets, both reported
//   under "artwork"; choosing the current product is
//   a no-op; the resets list names exactly what was
//   reset, in dimensions/material/artwork order.
// - the component wiring (source pins, labelled as
//   such): the chooser button exists only inside the
//   flag-on branch and the legacy native select with
//   selectProduct remains the flag-off path.
//
// Product records are parsed from products-data.ts as
// text (the established pattern — that module cannot
// be imported under strip-types), so the legs run
// against the catalogue's real values.

import { test, afterEach } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

import { createFlowState, selectMaterial, type FlowState } from "../lib/editor/simple-flow.ts"
import { switchFlowProduct, type ProductSwitchTarget } from "../lib/editor/change-product.ts"
import { changeProductEnabled, setChangeProductForTests } from "../lib/editor/change-product-flags.ts"

function product(id: string): ProductSwitchTarget & { id: string } {
  const src = readFileSync(new URL("../lib/editor/data/products-data.ts", import.meta.url), "utf8")
  const start = src.indexOf(`id: "${id}"`)
  assert.ok(start >= 0, `product ${id} exists in products-data`)
  const block = src.slice(start, src.indexOf("\n  },", start))
  const dims = /defaultDimensions: \{ length: (\d+), width: (\d+), height: (\d+) \}/.exec(block)!
  const list = (re: RegExp) => re.exec(block)![1].split(",").map((x) => x.trim().replace(/"/g, "")).filter(Boolean)
  return {
    id,
    defaultDimensions: { length: +dims[1], width: +dims[2], height: +dims[3] },
    availableMaterials: list(/availableMaterials: \[([^\]]*)\]/),
    supportsPrintCoverage: list(/supportsPrintCoverage: \[([^\]]*)\]/),
  }
}

const mailer = product("mailer_box")
const folding = product("folding_carton")
const snapLock = product("snap_lock_box")
const ecomMailer = product("ecommerce_mailer_box")

function mailerState(patch: Partial<FlowState> = {}): FlowState {
  return { ...createFlowState(mailer), ...patch }
}

// --- flag resolution -------------------------------------------------

const ENV_KEY = "NEXT_PUBLIC_CHANGE_PRODUCT"
const originalEnv = process.env[ENV_KEY]

function setEnv(value: string | null): void {
  if (value === null) delete process.env[ENV_KEY]
  else process.env[ENV_KEY] = value
  setChangeProductForTests(null)
}

afterEach(() => {
  setChangeProductForTests(null)
  if (originalEnv === undefined) delete process.env[ENV_KEY]
  else process.env[ENV_KEY] = originalEnv
})

test("T194m flag: unset env is OFF (the shipped default)", () => {
  setEnv(null)
  assert.equal(changeProductEnabled(), false)
})

test("T194m flag: exactly \"1\" is ON", () => {
  setEnv("1")
  assert.equal(changeProductEnabled(), true)
})

test("T194m flag: \"0\" and other values are OFF", () => {
  setEnv("0")
  assert.equal(changeProductEnabled(), false)
  setEnv("true")
  assert.equal(changeProductEnabled(), false)
  setEnv("")
  assert.equal(changeProductEnabled(), false)
})

test("T194m flag: the test override takes precedence over the env var", () => {
  setEnv(null)
  setChangeProductForTests(true)
  assert.equal(changeProductEnabled(), true)
  setEnv("1")
  setChangeProductForTests(false)
  assert.equal(changeProductEnabled(), false)
})

// --- the switch rule ---------------------------------------------------

test("T194m switch: invalid dimensions reset to the new product's catalogue defaults", () => {
  const s = mailerState({ dimensions: { length: 2000, width: 195, height: 60 } })
  const { state, resets } = switchFlowProduct(s, snapLock)
  assert.deepEqual(resets, ["dimensions"])
  assert.deepEqual(state.dimensions, snapLock.defaultDimensions)
  assert.equal(state.productId, "snap_lock_box")
})

test("T194m switch: valid dimensions and a compatible material carry, nothing is reset", () => {
  const s = mailerState()
  const { state, resets } = switchFlowProduct(s, snapLock)
  assert.deepEqual(resets, [])
  assert.deepEqual(state.dimensions, mailer.defaultDimensions)
  assert.equal(state.materialCode, "cardboard-kraft")
  assert.equal(state.productId, "snap_lock_box")
})

test("T194m switch: a material the new product does not offer resets to the first offered flow material", () => {
  const s = selectMaterial(mailerState(), "egyptian-white")
  const { state, resets } = switchFlowProduct(s, folding)
  assert.deepEqual(resets, ["material"])
  assert.equal(state.materialCode, "cardboard-white")
})

test("T194m switch: a non-empty artwork note is cleared and reported under artwork", () => {
  const s = mailerState({ artworkNote: "Front logo, centred" })
  const { state, resets } = switchFlowProduct(s, snapLock)
  assert.deepEqual(resets, ["artwork"])
  assert.equal(state.artworkNote, "")
})

test("T194m switch: an unsupported print side resets, and the resets list is exact and ordered", () => {
  const s = mailerState({ printSide: "both" })
  const { state, resets } = switchFlowProduct(s, ecomMailer)
  // ecommerce_mailer_box offers neither cardboard-kraft nor "both":
  // material and artwork reset, dimensions (valid) carry.
  assert.deepEqual(resets, ["material", "artwork"])
  assert.equal(state.printSide, "outside")
  assert.equal(state.materialCode, "egyptian-white")
  assert.deepEqual(state.dimensions, mailer.defaultDimensions)
})

test("T194m switch: when everything is incompatible the list is exactly dimensions, material, artwork", () => {
  const s = selectMaterial(
    mailerState({ dimensions: { length: 10, width: 195, height: 60 }, artworkNote: "note" }),
    "egyptian-white",
  )
  const { state, resets } = switchFlowProduct(s, folding)
  assert.deepEqual(resets, ["dimensions", "material", "artwork"])
  assert.deepEqual(state.dimensions, folding.defaultDimensions)
  assert.equal(state.artworkNote, "")
})

test("T194m switch: choosing the current product again is a no-op", () => {
  const s = mailerState({ artworkNote: "keep me" })
  const { state, resets } = switchFlowProduct(s, mailer)
  assert.equal(state, s)
  assert.deepEqual(resets, [])
})

// --- component wiring (source pins) ------------------------------------

test("T194m wiring: the chooser button is flag-gated and the legacy select path remains", () => {
  const src = readFileSync(new URL("../components/editor/simple/SimpleEditorFlow.tsx", import.meta.url), "utf8")
  assert.ok(src.includes("changeProductEnabled()"), "the component consults the flag")
  assert.ok(src.includes('data-change-product-button="true"'), "the button exists in the flag-on branch")
  assert.ok(src.includes('data-product-chooser="true"'), "the chooser exists in the flag-on branch")
  assert.ok(src.includes("selectProduct(s, next)"), "the flag-off native select still uses selectProduct")
  assert.ok(src.includes("switchFlowProduct(state, next)"), "chooser picks run the guarded switch")
  assert.ok(src.includes('data-product-switch-notice="true"'), "the reset notice is rendered from the resets list")
})
