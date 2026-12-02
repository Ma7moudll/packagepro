// Batch T194m — the simple editor "Change product"
// flag. Default OFF: the simple flow's product step
// renders exactly as before (the native product
// select) unless NEXT_PUBLIC_CHANGE_PRODUCT is
// exactly "1". When on, the product step shows one
// "Change product" button opening a product chooser,
// and product switches go through the guarded switch
// rule in lib/editor/change-product.ts.
//
// The idiom follows lib/editor/simple-flow-flags.ts:
// a test override consulted first, then the env var
// read at call time.

let testOverride: boolean | null = null

export function changeProductEnabled(): boolean {
  if (testOverride !== null) return testOverride
  return typeof process !== "undefined" && process.env?.NEXT_PUBLIC_CHANGE_PRODUCT === "1"
}

export function setChangeProductForTests(value: boolean | null): void {
  testOverride = value
}
