/**
 * Batch T132 — wishlist card chrome strings.
 *
 * The English column is pinned byte-identical to
 * what the page rendered before (the strings were
 * lifted verbatim from the page). The price pin
 * covers the shape change: the shared formatMoney
 * (amount first, code after, LTR-isolated) replaces
 * the page's own prefix rendering.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { WISHLIST_STRINGS, wishlistText, wishlistStockLabel } from "../lib/wishlist/wishlist-strings.ts"
import { formatMoney } from "../lib/money.ts"

test("the English column is the page's existing wording, byte-identical", () => {
  assert.equal(WISHLIST_STRINGS.addToCart.en, "Add to Cart")
  assert.equal(WISHLIST_STRINGS.inStock.en, "In Stock")
  assert.equal(WISHLIST_STRINGS.outOfStock.en, "Out of Stock")
  assert.equal(WISHLIST_STRINGS.viewDetails.en, "View Details")
  assert.equal(WISHLIST_STRINGS.emptyTitle.en, "Your Wishlist is Empty")
  assert.equal(WISHLIST_STRINGS.emptyText.en, "Start adding products to your wishlist to save them for later.")
  assert.equal(WISHLIST_STRINGS.browseProducts.en, "Browse Products")
})

test("every key has an Arabic rendering distinct from the English", () => {
  for (const [key, row] of Object.entries(WISHLIST_STRINGS)) {
    assert.ok(row.ar.length > 0, key)
    assert.notEqual(row.ar, row.en, key)
  }
})

test("reused wording: addToCart and browseProducts match the attested Arabic on this line", () => {
  // catalog-strings.ts addToCart + the cart/orders empty states.
  assert.equal(WISHLIST_STRINGS.addToCart.ar, "أضف إلى السلة")
  assert.equal(WISHLIST_STRINGS.browseProducts.ar, "تصفح المنتجات")
})

test("the stock label follows the item's stock flag in both languages", () => {
  assert.equal(wishlistStockLabel(true, "en"), "In Stock")
  assert.equal(wishlistStockLabel(false, "en"), "Out of Stock")
  assert.equal(wishlistStockLabel(true, "ar"), "متوفر")
  assert.equal(wishlistStockLabel(false, "ar"), "غير متوفر")
})

test("wishlistText falls back to English for any non-Arabic language value", () => {
  assert.equal(wishlistText("viewDetails", "en"), "View Details")
  assert.equal(wishlistText("viewDetails", "fr"), "View Details")
})

test("the price renders in the shared money shape (amount first, code after)", () => {
  assert.equal(formatMoney(2.5, "EGP"), "⁦2.50 EGP⁩")
})

const page = readFileSync(new URL("../app/(shop)/wishlist/page.tsx", import.meta.url), "utf8")

test("the page renders its chrome from the table and the shared formatter", () => {
  assert.ok(page.includes('from "@/lib/wishlist/wishlist-strings"'))
  assert.ok(page.includes('wishlistStockLabel(item.inStock, language)'))
  assert.ok(page.includes('formatMoney(item.price, "EGP")'))
})

test("the page no longer hard-codes the card chrome or the prefix price", () => {
  assert.ok(!page.includes('"In Stock"'))
  assert.ok(!page.includes('"Add to Cart"'))
  assert.ok(!page.includes('>View Details<'))
  assert.ok(!page.includes("EGP {item.price"))
  assert.ok(!page.includes("Your Wishlist is Empty"))
})
