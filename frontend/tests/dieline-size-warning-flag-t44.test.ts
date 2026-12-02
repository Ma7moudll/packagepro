// Series step 44 — the M7 size-warning banner is behind a flag, default off.
import { test, beforeEach, afterEach } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  dielineSizeWarningBannerEnabled,
  dielineSizeWarningBannerText,
  setDielineSizeWarningBannerForTests,
} from "../lib/editor/dieline-size-warning-flags.ts"

const saved = process.env.NEXT_PUBLIC_DIELINE_SIZE_WARNING
beforeEach(() => { setDielineSizeWarningBannerForTests(null); delete process.env.NEXT_PUBLIC_DIELINE_SIZE_WARNING })
afterEach(() => { setDielineSizeWarningBannerForTests(null); if (saved === undefined) delete process.env.NEXT_PUBLIC_DIELINE_SIZE_WARNING; else process.env.NEXT_PUBLIC_DIELINE_SIZE_WARNING = saved })

test("a missing setting is off, the same as an explicit off", () => {
  assert.equal(dielineSizeWarningBannerEnabled(), false)
  setDielineSizeWarningBannerForTests(false)
  assert.equal(dielineSizeWarningBannerEnabled(), false)
})

test("anything other than 1 is off", () => {
  for (const v of ["", "0", "true", "yes", "on"]) { process.env.NEXT_PUBLIC_DIELINE_SIZE_WARNING = v; assert.equal(dielineSizeWarningBannerEnabled(), false, v) }
  process.env.NEXT_PUBLIC_DIELINE_SIZE_WARNING = "1"
  assert.equal(dielineSizeWarningBannerEnabled(), true)
})

test("flag off: no banner text even when the generator returns a warning", () => {
  assert.equal(dielineSizeWarningBannerText("Size rejected"), null)
  assert.equal(dielineSizeWarningBannerText(undefined), null)
})

test("flag on: banner text only when the generator returns a sizeWarning", () => {
  setDielineSizeWarningBannerForTests(true)
  assert.equal(dielineSizeWarningBannerText("Size rejected"), "Size rejected")
  assert.equal(dielineSizeWarningBannerText(undefined), null)
  assert.equal(dielineSizeWarningBannerText(null), null)
  assert.equal(dielineSizeWarningBannerText(""), null)
})

test("M7DielineFallback renders the banner only through the flagged helper and lists the three exceptions", () => {
  const src = readFileSync(new URL("../components/editor/canvas/M7DielineFallback.tsx", import.meta.url), "utf8")
  assert.ok(!/\{dieline\.sizeWarning &&/.test(src), "no unflagged banner line remains")
  assert.match(src, /dielineSizeWarningBannerText\(dieline\.sizeWarning\)/)
  assert.match(src, /M7 exceptions/)
  for (const t of ["T29", "step 25", "step 19", "NEXT_PUBLIC_DIELINE_SIZE_WARNING"]) assert.ok(src.includes(t), t)
})
