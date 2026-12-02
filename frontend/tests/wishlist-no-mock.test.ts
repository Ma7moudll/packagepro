import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// The wishlist has no backend: it starts empty and renders the empty
// state. The previous mock fill (3 invented items with prices shown as
// the logged-in viewer's own wishlist) was removed.

const page = readFileSync("app/(shop)/wishlist/page.tsx", "utf8")

test("no mock wishlist data remains", () => {
  for (const fake of ["mockWishlist", "Premium Corrugated Boxes", "Elegant Gift Boxes", "Wedding Favor Boxes", "setWishlistItems(mockWishlist)"]) {
    assert.equal(page.includes(fake), false, fake)
  }
})

test("the wishlist starts empty and keeps the empty branch", () => {
  assert.match(page, /useState<WishlistItem\[\]>\(\[\]\)/)
  assert.match(page, /wishlistItems\.length === 0/)
})

test("the page still never redirects itself (guard owns the redirect)", () => {
  assert.ok(!page.includes('router.push("/login")'))
  assert.ok(page.includes('guard !== "allow"'))
})
