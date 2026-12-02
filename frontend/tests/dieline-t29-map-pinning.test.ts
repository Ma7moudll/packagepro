// Batch T29 addendum — pinning test for the third
// product-to-type map.
//
// PRODUCT_RENDER_TYPES (lib/dieline-gen/
// render-prototype.ts) is a hand-written product list
// beside two other catalogues: the editor's
// products-data.ts and shared/catalog/products.ts.
// The T19 coverage test that also pins this map is
// not part of the patch series, so this test pins the
// agreement inside the series itself:
//
// - the map has exactly 55 keys, one per product;
// - the editor catalogue has exactly 55 products;
// - the shared catalogue has exactly 55 products;
// - all three product lists are the same set — no
//   product missing from the map, and no extra key
//   in it.
//
// The two catalogue modules cannot be imported under
// node strip-types (extensionless runtime imports),
// so their product ids are read from source — the
// same approach as the T20/T23 tests. The map itself
// is imported for real.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

import { PRODUCT_RENDER_TYPES } from "../lib/dieline-gen/render-prototype.ts"

function editorProductIds(): string[] {
  const src = readFileSync(new URL("../lib/editor/data/products-data.ts", import.meta.url), "utf8")
  const start = src.indexOf("export const PRODUCTS")
  const body = src.slice(start, src.indexOf("\n]", start))
  const ids: string[] = []
  for (const block of body.split(/\n  \{/).slice(1)) {
    const id = /id: "([a-z0-9_]+)"/.exec(block)?.[1]
    if (id) ids.push(id)
  }
  return ids
}

function sharedCatalogueIds(): string[] {
  const src = readFileSync(new URL("../../shared/catalog/products.ts", import.meta.url), "utf8")
  const start = src.indexOf("export const CATALOGUE_PRODUCTS")
  const body = src.slice(start, src.indexOf("\n]", start))
  const ids: string[] = []
  for (const m of body.matchAll(/\{\s*\n\s+id: "([a-z0-9_]+)"/g)) ids.push(m[1])
  return ids
}

test("PRODUCT_RENDER_TYPES agrees with both catalogues on the 55-product list", () => {
  const mapIds = Object.keys(PRODUCT_RENDER_TYPES)
  const editorIds = editorProductIds()
  const sharedIds = sharedCatalogueIds()

  assert.equal(editorIds.length, 55, "editor catalogue product count")
  assert.equal(new Set(editorIds).size, 55, "editor catalogue ids are unique")
  assert.equal(sharedIds.length, 55, "shared catalogue product count")
  assert.equal(new Set(sharedIds).size, 55, "shared catalogue ids are unique")
  assert.equal(mapIds.length, 55, "map entry count — exactly one entry per product")
  assert.equal(new Set(mapIds).size, 55, "map keys are unique")

  assert.deepEqual(
    [...mapIds].sort(),
    [...editorIds].sort(),
    "map keys == editor catalogue products (none missing, no extras)",
  )
  assert.deepEqual(
    [...mapIds].sort(),
    [...sharedIds].sort(),
    "map keys == shared catalogue products (none missing, no extras)",
  )
  for (const id of mapIds) {
    assert.equal(typeof PRODUCT_RENDER_TYPES[id], "string", `${id} maps to a generator type`)
  }
})
