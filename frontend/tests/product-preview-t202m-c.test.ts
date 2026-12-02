/**
 * T202m (c) — sticky "Design in the editor" CTA on the product
 * page (the site's existing wording for the action Packhelp
 * calls "Customise design").
 *
 * Leg classes:
 *  - NEW-CONTRACT legs on editorHrefForProduct (added by this
 *    patch; on the patch-(b) tip the import fails — recorded).
 *  - SOURCE-PIN legs (labelled): the bar exists, is fixed to the
 *    bottom, is small-screens only (the desktop configuration
 *    card is already sticky with the same action), carries the
 *    page's bottom clearance so it cannot cover content, and
 *    navigates through the shared href helper with the page's
 *    effective quantity.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { editorHrefForProduct } from "../lib/preview/product-preview.ts"

test("editor href: exact shape of the page's long-standing editor entry", () => {
  assert.equal(
    editorHrefForProduct("custom-mailer-box", 30),
    "/editor?product=custom-mailer-box&qty=30",
  )
  assert.equal(
    editorHrefForProduct("custom-sleeve", 100),
    "/editor?product=custom-sleeve&qty=100",
  )
  assert.equal(editorHrefForProduct("custom-mailer-box"), "/editor?product=custom-mailer-box")
})

test("SOURCE-PIN: the sticky CTA bar is present, fixed, small-screens only, with content clearance", () => {
  const page = readFileSync(
    new URL("../app/(shop)/products/[id]/page.tsx", import.meta.url),
    "utf8",
  )
  const ctaStart = page.indexOf("data-sticky-editor-cta")
  assert.ok(ctaStart > 0, "sticky CTA marker present")
  const ctaBlock = page.slice(Math.max(0, ctaStart - 400), ctaStart + 900)
  assert.ok(ctaBlock.includes("fixed inset-x-0 bottom-0"), "bar is fixed to the viewport bottom")
  assert.ok(ctaBlock.includes("lg:hidden"), "bar is small-screens only (desktop card is already sticky)")
  assert.ok(
    ctaBlock.includes("editorHrefForProduct(product.slug, effectiveQty)"),
    "CTA navigates to the editor with the product preselected and the effective quantity",
  )
  assert.ok(ctaBlock.includes('s("designInEditor")'), "CTA uses the site's existing wording")
  assert.ok(
    page.includes("pb-28 pt-8 lg:pb-8"),
    "page carries bottom clearance below lg so the bar never covers the last content",
  )
})
