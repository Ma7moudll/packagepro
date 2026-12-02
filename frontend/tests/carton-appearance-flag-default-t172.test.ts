// Batch T172 — the carton material appearance flag's
// DEFAULT resolution. T170 established the flag was
// opt-in (NEXT_PUBLIC_CARTON_MATERIAL_APPEARANCE === "1",
// everything else off); T172 flips the default: the
// appearance is ON unless the variable is explicitly
// "0". These pins exercise the REAL flag function
// through its production path — the test override is
// held at null throughout, and the environment variable
// is set/unset per case, because the function reads
// process.env at call time. The override's precedence
// over the env value is pinned separately so the flip
// cannot silently break the test path.

import { test, afterEach } from "node:test"
import assert from "node:assert/strict"

import {
  cartonMaterialAppearanceEnabled,
  setCartonMaterialAppearanceForTests,
} from "../lib/editor/carton-material-appearance-flags.ts"

const ENV_KEY = "NEXT_PUBLIC_CARTON_MATERIAL_APPEARANCE"
const original = process.env[ENV_KEY]

function setEnv(value: string | null): void {
  if (value === null) delete process.env[ENV_KEY]
  else process.env[ENV_KEY] = value
  setCartonMaterialAppearanceForTests(null)
}

afterEach(() => {
  setCartonMaterialAppearanceForTests(null)
  if (original === undefined) delete process.env[ENV_KEY]
  else process.env[ENV_KEY] = original
})

test("T172: the flag defaults ON when the env var is unset", () => {
  setEnv(null)
  assert.equal(cartonMaterialAppearanceEnabled(), true)
})

test("T172: the explicit off value \"0\" disables the flag", () => {
  setEnv("0")
  assert.equal(cartonMaterialAppearanceEnabled(), false)
})

test("T172: the value \"1\" enables the flag", () => {
  setEnv("1")
  assert.equal(cartonMaterialAppearanceEnabled(), true)
})

test("T172: any value other than \"0\" leaves the flag on (only \"0\" disables)", () => {
  setEnv("true")
  assert.equal(cartonMaterialAppearanceEnabled(), true)
  setEnv("")
  assert.equal(cartonMaterialAppearanceEnabled(), true)
})

test("T172: the test override still takes precedence over the env resolution", () => {
  setEnv(null)
  setCartonMaterialAppearanceForTests(false)
  assert.equal(cartonMaterialAppearanceEnabled(), false)
  setEnv("0")
  setCartonMaterialAppearanceForTests(true)
  assert.equal(cartonMaterialAppearanceEnabled(), true)
  setCartonMaterialAppearanceForTests(null)
  assert.equal(cartonMaterialAppearanceEnabled(), false)
})
