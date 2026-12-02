/**
 * T202m (b) — product page 3D/2D toggle: the dieline decision.
 *
 * Leg classes:
 *  - NEW-CONTRACT legs on resolveDielinePanel in
 *    lib/preview/product-preview.ts (added by patch a, extended
 *    here; on the pre-(a) base these fail at import — recorded).
 *  - BEHAVIOUR legs: across all 55 catalogue products, a real
 *    dieline is produced ONLY where readiness.dieline is
 *    "supported", and the SVG is the generator's own output at
 *    the catalogue default dimensions (its <title> carries the
 *    type and the internal dimensions).
 *  - SOURCE-PIN legs (labelled): the product page wiring — the
 *    toggle panel replaces the bare icon in the no-thumbnail
 *    branch; a real thumbnail still wins.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { CATALOGUE_PRODUCTS } from "../../shared/catalog/products.ts"
import { resolveDielinePanel } from "../lib/preview/product-preview.ts"

test("the five dieline-supported products produce a real draft dieline at catalogue defaults", () => {
  const cases: Array<[string, string]> = [
    ["custom-mailer-box", "265 × 195 × 60"],
    ["custom-shipping-box", "300 × 200 × 150"],
    ["custom-pizza-box", "300 × 300 × 50"],
    ["custom-product-box", "150 × 100 × 200"],
    ["custom-rigid-box", "200 × 150 × 80"],
  ]
  for (const [slug, dims] of cases) {
    const d = resolveDielinePanel(slug)
    assert.equal(d.kind, "draft", `${slug} should produce a draft dieline`)
    if (d.kind !== "draft") continue
    assert.ok(d.svg.startsWith("<svg"), `${slug}: svg output`)
    assert.ok(d.svg.includes(dims), `${slug}: svg title carries catalogue dims ${dims}`)
    assert.ok(d.svg.includes('id="cut"') || d.svg.includes("cut"), `${slug}: svg has a cut layer`)
  }
})

test("a library-covered but readiness-deferred product gets the placeholder, not the draft (gating decision)", () => {
  // gift_box HAS a dieline-library entry (T157 Phase 3) but its
  // catalogue readiness.dieline is deferred; the brief's rule —
  // placeholder for deferred products — is what this pins. The
  // alternative (show library drafts labelled as drafts) is a
  // reviewer decision recorded in the T202m report.
  const d = resolveDielinePanel("custom-gift-box")
  assert.equal(d.kind, "placeholder")
  if (d.kind === "placeholder") assert.equal(d.reason, "dieline-deferred")
})

test("sleeve (deferred, no library entry) gets the placeholder with its recorded reason", () => {
  const d = resolveDielinePanel("custom-sleeve")
  assert.equal(d.kind, "placeholder")
  if (d.kind === "placeholder") {
    assert.equal(d.reason, "dieline-deferred")
    assert.equal(typeof d.supportReason, "string")
  }
})

test("unknown slug gets the placeholder, never geometry", () => {
  const d = resolveDielinePanel("no-such-product")
  assert.equal(d.kind, "placeholder")
  if (d.kind === "placeholder") assert.equal(d.reason, "no-catalogue-entry")
})

test("BEHAVIOUR: across all 55 products, drafts are produced exactly for the dieline-supported set", () => {
  let drafts = 0
  for (const p of CATALOGUE_PRODUCTS) {
    const d = resolveDielinePanel(p.slug)
    if (p.readiness.dieline === "supported") {
      assert.equal(d.kind, "draft", `${p.id} is dieline-supported but resolved ${d.kind}`)
      drafts += 1
    } else {
      assert.equal(d.kind, "placeholder", `${p.id} is dieline-deferred but produced geometry`)
    }
  }
  assert.equal(drafts, 5)
})

test("SOURCE-PIN: product page renders the toggle panel in the no-thumbnail branch only", () => {
  const page = readFileSync(
    new URL("../app/(shop)/products/[id]/page.tsx", import.meta.url),
    "utf8",
  )
  assert.ok(page.includes('from "@/components/preview/ProductPreviewPanel"'))
  assert.ok(page.includes("<ProductPreviewPanel"))
  assert.ok(page.includes("product.thumbnail ?"), "a real thumbnail still wins")
  const panel = readFileSync(
    new URL("../components/preview/ProductPreviewPanel.tsx", import.meta.url),
    "utf8",
  )
  assert.ok(panel.includes('data-preview-tab={t}'), "the 3D/2D toggle exists")
  assert.ok(panel.includes("resolveDielinePanel"), "the 2D side is decision-driven")
})
