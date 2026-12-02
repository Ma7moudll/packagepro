import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { unavailableCartLines, UNAVAILABLE_LINE_LABEL } from "../lib/ecommerce/cart-availability.ts"

test("only lines the server marked available:false are unavailable; a missing flag is available", () => {
  assert.deepEqual(unavailableCartLines([{ id: "a" }, { id: "b", available: true }, { id: "c", available: false }]), ["c"])
  assert.deepEqual(unavailableCartLines(undefined), [])
  assert.deepEqual(unavailableCartLines([]), [])
})
test("labels exist in English and Arabic", () => {
  assert.ok(UNAVAILABLE_LINE_LABEL.en.length > 0 && UNAVAILABLE_LINE_LABEL.ar.length > 0)
})
test("the cart page shows the label per line and disables checkout when any line is unavailable (source pin)", () => {
  const src = readFileSync(new URL("../app/(shop)/cart/page.tsx", import.meta.url), "utf8")
  assert.match(src, /item\.available === false/)
  assert.match(src, /UNAVAILABLE_LINE_LABEL/)
  assert.match(src, /unavailableCartLines\(cart\?\.items\)\.length > 0/)
  assert.match(src, /size="lg" disabled/)
})
