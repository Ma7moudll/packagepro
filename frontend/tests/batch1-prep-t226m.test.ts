import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  CATALOGUE_PRODUCTS,
  DEFERRED_DIELINE_REASON,
  getCatalogueProduct,
} from "../../shared/catalog/products.ts"
import {
  BATCH1_PREPARED_PRODUCT_IDS,
  batch1PrepEnabled,
  isBatch1PreparedProductId,
  batch1PreparedProductBySlug,
  setBatch1PrepForTests,
} from "../lib/editor/batch1-prep.ts"
import { productPreviewCoverage } from "../lib/editor/product-preview-coverage.ts"
import {
  resolveCardPreview,
  resolveDielinePanel,
} from "../lib/preview/product-preview.ts"
import {
  CATALOGUE_ENTRIES,
  generateCatalogueDieline,
} from "../lib/dieline-gen/library.ts"
import { renderDielineSvg } from "../lib/dieline-gen/index.ts"
import { resolveTemplateDownload } from "../lib/editor/services/dieline-workflow.ts"
import { editorRequiresQuote } from "../lib/editor/quote-policy.ts"

// T226m — batch-1 preparation behind a default-OFF gate.
//
// Leg classification (per the behaviour-test rule):
//  - INVENTORY legs pin material that already exists on the base
//    (3D routes, library entries, pricing readiness): they pass
//    on the base by design — they are the study's claims, pinned.
//  - WIRING legs exercise the EXISTING surfaces
//    (resolveDielinePanel, resolveTemplateDownload) with the
//    gate ON: on the base those surfaces ignore the gate and
//    keep the deferred states, so the wiring legs FAIL on the
//    base for the real behavioural reason and pass only once
//    the surfaces consult the gate.
//  - GUARD legs pin the shipped (gate-OFF) behaviour: the whole
//    catalogue digest, the deferred panel/template states, and
//    the non-batch products staying deferred even with the
//    gate ON.

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8")

// The study's 11, hard-coded HERE (not read from the module
// under test): if a product is dropped from the module's set,
// its legs below must fail BY NAME, not silently vanish.
const EXPECTED_IDS = [
  "business_card",
  "loyalty_card",
  "thank_you_card",
  "menu_card",
  "tissue_paper",
  "packing_paper",
  "labels_sheet",
  "paper_mailer_bag",
  "poly_mailer_bag",
  "bio_poly_mailer_bag",
  "frosted_ziplock_bag",
]

const EXPECTED_FAMILY: Record<string, string> = {
  business_card: "flat",
  loyalty_card: "flat",
  thank_you_card: "flat",
  menu_card: "flat",
  tissue_paper: "flat",
  packing_paper: "flat",
  labels_sheet: "label",
  paper_mailer_bag: "mailer-bag",
  poly_mailer_bag: "mailer-bag",
  bio_poly_mailer_bag: "mailer-bag",
  frosted_ziplock_bag: "ziplock-bag",
}

function templateRequestFor(id: string) {
  const p = getCatalogueProduct(id)!
  return {
    support: "deferred" as const,
    supportReason: p.supportReason,
    catalogueSlug: p.slug,
    model: {
      type: p.boxType,
      dimensions: { ...p.defaultDimensions },
      faces: undefined,
    },
    layers: [],
    backgroundColor: "#ffffff",
  }
}

test("T226m-0 the gate defaults OFF and the batch-1 set is exactly the study's 11", () => {
  setBatch1PrepForTests(null)
  assert.equal(batch1PrepEnabled(), false)
  assert.deepEqual(
    [...BATCH1_PREPARED_PRODUCT_IDS].sort(),
    [
      "bio_poly_mailer_bag",
      "business_card",
      "frosted_ziplock_bag",
      "labels_sheet",
      "loyalty_card",
      "menu_card",
      "packing_paper",
      "paper_mailer_bag",
      "poly_mailer_bag",
      "thank_you_card",
      "tissue_paper",
    ],
  )
  for (const id of BATCH1_PREPARED_PRODUCT_IDS) {
    assert.equal(isBatch1PreparedProductId(id), false, `${id} must not be prepared with the gate off`)
  }
})

test("T226m-1 GUARD: the shipped catalogue is byte-identical in effect — 55 products, 50 deferred, digest pinned", () => {
  assert.equal(CATALOGUE_PRODUCTS.length, 55)
  assert.equal(CATALOGUE_PRODUCTS.filter((p) => p.readiness.dieline === "deferred").length, 50)
  const rows = CATALOGUE_PRODUCTS.map((p) => [
    p.id,
    p.readiness,
    p.supportReason ?? null,
    p.defaultDimensions,
  ])
  const digest = createHash("sha256").update(JSON.stringify(rows)).digest("hex")
  assert.equal(digest, "bab0e24ed40e6545aed84f4055882b30263c727a3f2922e6330087fcca13d70e")
  for (const id of BATCH1_PREPARED_PRODUCT_IDS) {
    const p = getCatalogueProduct(id)!
    assert.equal(p.readiness.dieline, "deferred", `${id} stays deferred`)
    assert.equal(p.supportReason, DEFERRED_DIELINE_REASON, `${id} keeps the recorded reason`)
  }
})

for (const id of EXPECTED_IDS) {
  test(`T226m-2 INVENTORY+WIRING [${id}]: preview route, library dieline, panel + template under the gate, pricing`, async (t) => {
    const p = getCatalogueProduct(id)!
    await t.test("3D preview route exists by default (inventory)", () => {
      const coverage = productPreviewCoverage(p.boxType)
      assert.equal(coverage.family, EXPECTED_FAMILY[id])
      const card = resolveCardPreview(p.slug)
      assert.equal(card.kind, "render")
    })
    await t.test("library entry generates a real draft dieline (inventory)", () => {
      assert.ok(CATALOGUE_ENTRIES[id], `${id} has a library entry`)
      const dieline = generateCatalogueDieline(id)
      assert.ok(dieline.panels.length > 0, `${id} dieline has panels`)
      assert.ok(renderDielineSvg(dieline).startsWith("<svg"), `${id} renders to SVG`)
    })
    await t.test("pricing dimension is the catalogue's own (inventory)", () => {
      const expected = id === "poly_mailer_bag" ? "estimated" : "quote_required"
      assert.equal(p.readiness.pricing, expected)
      const requires = editorRequiresQuote({ model: { type: p.boxType }, layers: [] })
      assert.equal(requires, expected === "quote_required", `${id} quote policy`)
    })
    await t.test("gate ON: the product page dieline panel resolves the draft (wiring)", () => {
      setBatch1PrepForTests(true)
      try {
        const panel = resolveDielinePanel(p.slug)
        assert.equal(panel.kind, "draft", `${id} panel must be draft with the gate on`)
        if (panel.kind === "draft") {
          assert.equal(panel.svg, renderDielineSvg(generateCatalogueDieline(id)))
        }
      } finally {
        setBatch1PrepForTests(null)
      }
    })
    await t.test("gate ON: the template download resolves from the library (wiring)", () => {
      setBatch1PrepForTests(true)
      try {
        const tpl = resolveTemplateDownload(templateRequestFor(id))
        assert.equal(tpl.kind, "ready", `${id} template must be ready with the gate on`)
        if (tpl.kind === "ready") {
          assert.equal(tpl.source, "library")
          assert.equal(tpl.svg, renderDielineSvg(generateCatalogueDieline(id)))
        }
      } finally {
        setBatch1PrepForTests(null)
      }
    })
    await t.test("gate OFF: panel + template keep the exact deferred states (guard)", () => {
      setBatch1PrepForTests(false)
      try {
        const panel = resolveDielinePanel(p.slug)
        assert.equal(panel.kind, "placeholder")
        if (panel.kind === "placeholder") {
          assert.equal(panel.reason, "dieline-deferred")
          assert.equal(panel.supportReason, DEFERRED_DIELINE_REASON)
        }
        const tpl = resolveTemplateDownload(templateRequestFor(id))
        assert.equal(tpl.kind, "unavailable")
        if (tpl.kind === "unavailable") assert.equal(tpl.reason, DEFERRED_DIELINE_REASON)
        assert.equal(batch1PreparedProductBySlug(p.slug), undefined)
      } finally {
        setBatch1PrepForTests(null)
      }
    })
  })
}

test("T226m-1b GUARD: the true shipped state (no test override, no env) keeps all 11 deferred on panel + template", () => {
  setBatch1PrepForTests(null)
  assert.equal(batch1PrepEnabled(), false)
  for (const id of EXPECTED_IDS) {
    const p = getCatalogueProduct(id)!
    assert.equal(resolveDielinePanel(p.slug).kind, "placeholder", `${id} panel placeholder in the shipped state`)
    assert.equal(resolveTemplateDownload(templateRequestFor(id)).kind, "unavailable", `${id} template unavailable in the shipped state`)
  }
})

test("T226m-3 GUARD: gate ON does not leak to non-batch products — paper_bag (library entry, not in batch) and stand_up_pouch stay deferred", () => {
  setBatch1PrepForTests(true)
  try {
    for (const id of ["paper_bag", "stand_up_pouch"]) {
      const p = getCatalogueProduct(id)!
      assert.equal(isBatch1PreparedProductId(id), false)
      const panel = resolveDielinePanel(p.slug)
      assert.equal(panel.kind, "placeholder", `${id} panel stays placeholder`)
      const tpl = resolveTemplateDownload(templateRequestFor(id))
      assert.equal(tpl.kind, "unavailable", `${id} template stays unavailable`)
    }
    // A supported product is unaffected by the gate in either state.
    assert.equal(resolveDielinePanel("custom-mailer-box").kind, "draft")
  } finally {
    setBatch1PrepForTests(null)
  }
})

test("T226m-4 WIRING PIN (labelled source pin): the editor canvas consults the gate and keeps the placeholder as its fallback", () => {
  const canvas = read("components/editor/canvas/DielineCanvas.tsx")
  assert.match(canvas, /batch1PreparedProductBySlug/)
  assert.match(canvas, /PreparedDielineView/)
  assert.match(canvas, /DeferredDielinePlaceholder/)
  const view = read("components/editor/canvas/PreparedDielineView.tsx")
  assert.match(view, /generateCatalogueDieline/)
  assert.match(view, /previewLabelText\("draftDieline"/)
})
