/**
 * T202m (a) — catalogue card previews.
 *
 * Leg classes:
 *  - NEW-CONTRACT legs on lib/preview/product-preview.ts (the
 *    module is new in this patch; on the base these legs fail at
 *    import, which is recorded as the failing-first state).
 *  - BEHAVIOUR legs: the resolver's decisions are checked against
 *    the editor's own coverage routing for EVERY catalogue
 *    product, so a decision that disagrees with what the editor
 *    would render fails here, not just a missing module.
 *  - SOURCE-PIN legs (labelled): the catalogue page wiring —
 *    the preview component is used for thumbnail-less cards and
 *    the shared renderer is mounted exactly once.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  CATALOGUE_CANDIDATE_MATERIALS,
  CATALOGUE_PRODUCTS,
} from "../../shared/catalog/products.ts"
import { productPreviewCoverage } from "../lib/editor/product-preview-coverage.ts"
import {
  resolveCardPreview,
  previewStillKey,
  defaultPreviewMaterial,
  previewLabelText,
} from "../lib/preview/product-preview.ts"

test("mailer card resolves to a real render decision (editor mailer model, catalogue defaults, kraft)", () => {
  const d = resolveCardPreview("custom-mailer-box")
  assert.equal(d.kind, "render")
  if (d.kind !== "render") return
  assert.equal(d.family, "mailer")
  assert.equal(d.modelType, "mailer-box")
  assert.deepEqual(d.dimensions, { length: 265, width: 195, height: 60 })
  assert.equal(d.material, "cardboard-kraft")
})

test("shipping / folding carton / rigid cards resolve to renders with their editor families", () => {
  const ship = resolveCardPreview("custom-shipping-box")
  assert.equal(ship.kind, "render")
  if (ship.kind === "render") {
    assert.equal(ship.family, "shipping")
    assert.equal(ship.material, "corrugated-kraft")
    assert.deepEqual(ship.dimensions, { length: 300, width: 200, height: 150 })
  }
  const carton = resolveCardPreview("custom-product-box")
  assert.equal(carton.kind, "render")
  if (carton.kind === "render") assert.equal(carton.family, "carton")
  const rigid = resolveCardPreview("custom-rigid-box")
  assert.equal(rigid.kind, "render")
  if (rigid.kind === "render") assert.equal(rigid.family, "rigid")
})

test("sleeve (no editor 3D model) resolves to the honest placeholder, never a render", () => {
  const d = resolveCardPreview("custom-sleeve")
  assert.equal(d.kind, "placeholder")
  if (d.kind === "placeholder") {
    assert.equal(d.reason, "no-3d-model")
    assert.equal(d.product?.id, "sleeve")
  }
})

test("unknown slug resolves to a placeholder, never a render", () => {
  const d = resolveCardPreview("no-such-product")
  assert.equal(d.kind, "placeholder")
  if (d.kind === "placeholder") assert.equal(d.reason, "no-catalogue-entry")
})

test("BEHAVIOUR: every catalogue product's decision matches the editor's own coverage routing", () => {
  let renders = 0
  let placeholders = 0
  for (const p of CATALOGUE_PRODUCTS) {
    const d = resolveCardPreview(p.slug)
    const family = productPreviewCoverage(p.boxType).family
    if (family) {
      assert.equal(d.kind, "render", `${p.id} has editor family ${family} but resolved ${d.kind}`)
      renders += 1
    } else {
      assert.equal(d.kind, "placeholder", `${p.id} has no editor 3D model but resolved ${d.kind}`)
      placeholders += 1
    }
    // A product the catalogue itself marks preview-unavailable
    // must never be rendered.
    if (p.readiness.preview === "unavailable") {
      assert.equal(d.kind, "placeholder", `${p.id} is preview-unavailable but resolved render`)
    }
  }
  // The matrix as measured on this tree (T202m): 32 renderable,
  // 23 placeholder. A coverage/readiness change must re-pin this
  // count deliberately, with the change named.
  assert.equal(renders, 32)
  assert.equal(placeholders, 23)
})

test("kraft default: the material is one of the product's declared candidates, kraft-first", () => {
  for (const p of CATALOGUE_PRODUCTS) {
    const material = defaultPreviewMaterial(p)
    const candidates = CATALOGUE_CANDIDATE_MATERIALS[p.id] ?? []
    if (candidates.length > 0) {
      assert.ok(
        candidates.includes(material),
        `${p.id}: material ${material} not in declared candidates`,
      )
      const kraftOption = candidates.find(
        (m) => m.toLowerCase().includes("kraft") && !m.toLowerCase().includes("white"),
      )
      if (kraftOption) assert.equal(material, kraftOption, `${p.id}: kraft option not chosen`)
      else assert.equal(material, candidates[0], `${p.id}: no kraft candidate — first declared must be used`)
    }
  }
  // The renderable products that declare NO kraft candidate, as
  // measured on this tree — they render in their first declared
  // candidate, never an invented kraft.
  const renderableNoKraft = CATALOGUE_PRODUCTS.filter((p) => {
    const d = resolveCardPreview(p.slug)
    if (d.kind !== "render") return false
    return !(CATALOGUE_CANDIDATE_MATERIALS[p.id] ?? []).some(
      (m) => m.toLowerCase().includes("kraft") && !m.toLowerCase().includes("white"),
    )
  }).map((p) => p.id)
  assert.deepEqual(renderableNoKraft, [
    "folding_carton",
    "rigid_box",
    "gift_box",
    "poly_mailer_bag",
    "bio_poly_mailer_bag",
    "frosted_ziplock_bag",
    "stand_up_pouch",
    "compostable_doypack",
    "recyclable_doypack",
    "cup",
    "smoothie_cup",
    "tissue_paper",
    "rectangle_label",
    "circle_label",
    "square_label",
    "labels_sheet",
    "loyalty_card",
    "menu_card",
  ])
})

test("still cache key is stable per product and changes with dimensions or material", () => {
  const a = resolveCardPreview("custom-mailer-box")
  const b = resolveCardPreview("custom-shipping-box")
  assert.equal(a.kind, "render")
  assert.equal(b.kind, "render")
  if (a.kind !== "render" || b.kind !== "render") return
  assert.equal(previewStillKey(a), previewStillKey(a))
  assert.notEqual(previewStillKey(a), previewStillKey(b))
  const resized = { ...a, dimensions: { ...a.dimensions, length: a.dimensions.length + 1 } }
  assert.notEqual(previewStillKey(a), previewStillKey(resized))
})

test("preview labels: site wording, and the T107-pinned string table is untouched", () => {
  assert.equal(previewLabelText("preview", "en"), "Preview")
  assert.equal(previewLabelText("preview", "ar"), "معاينة")
  assert.equal(previewLabelText("draftDieline", "en"), "Draft dieline")
  const strings = readFileSync(new URL("../lib/catalog/catalog-strings.ts", import.meta.url), "utf8")
  assert.ok(!strings.includes("previewLabel"), "new labels must not enter the T107-pinned table")
})

test("SOURCE-PIN: the still queue cannot fail a card for waiting its turn", () => {
  // First-rig-run defect (T202m): the request ceiling started at
  // ENQUEUE time, so cards queued behind earlier renders timed
  // out and fell back to placeholders although their stills
  // completed. The pins: an ACTIVE-job watchdog exists, and
  // render timing starts at activation in the pump.
  const renderer = readFileSync(
    new URL("../components/preview/PreviewStillRenderer.tsx", import.meta.url),
    "utf8",
  )
  assert.ok(renderer.includes("ACTIVE_JOB_TIMEOUT_MS"), "active-job watchdog present")
  assert.ok(
    renderer.includes("next.startedAt = performance.now()"),
    "render time measured from activation",
  )
})

test("SOURCE-PIN: catalogue page uses the preview component and mounts the shared renderer once", () => {
  const page = readFileSync(new URL("../app/(shop)/products/page.tsx", import.meta.url), "utf8")
  assert.ok(page.includes('from "@/components/preview/ProductPreviewImage"'))
  assert.ok(page.includes("<ProductPreviewImage"))
  assert.equal(page.split("<PreviewStillRenderer />").length - 1, 1)
  // The thumbnail still wins when one exists (real imagery is
  // never displaced by a render).
  assert.ok(page.includes("p.thumbnail ?"))
})
