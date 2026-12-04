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
  setBatch1PrepForTests,
} from "../lib/editor/batch1-prep.ts"
import {
  BATCH2_PREPARED_PRODUCT_IDS,
  batch2PrepEnabled,
  batch2PreviewFamily,
  isBatch2PreparedProductId,
  batch2PreparedProductBySlug,
  setBatch2PrepForTests,
} from "../lib/editor/batch2-prep.ts"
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
import {
  libraryTemplateCaptionDims,
  resolveTemplateDownload,
} from "../lib/editor/services/dieline-workflow.ts"
import { editorRequiresQuote } from "../lib/editor/quote-policy.ts"

// T227m — batch-2 preparation behind its OWN default-OFF gate
// (NEXT_PUBLIC_BATCH2_PREP), independent of batch 1's gate.
//
// Leg classification (per the behaviour-test rule):
//  - INVENTORY legs pin material that already exists on the base
//    (library entries, pricing readiness, the four batch-2
//    products that already route a 3D family by default): they
//    pass on the base by design — they are the study's claims,
//    pinned.
//  - WIRING legs exercise the EXISTING surfaces
//    (productPreviewCoverage, resolveDielinePanel,
//    resolveTemplateDownload) with the batch-2 gate ON: on the
//    base those surfaces ignore this gate, so the wiring legs
//    FAIL on the base for the real behavioural reason and pass
//    only once the surfaces consult the gate.
//  - GUARD legs pin the shipped (both-gates-OFF) behaviour: the
//    whole catalogue digest, the deferred panel/template
//    states, gate independence in both directions, and
//    non-batch products staying deferred even with the gate ON.

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8")

// The study's batch 2 (14) + paper_bag, hard-coded HERE (not
// read from the module under test): if a product is dropped
// from the module's set, its legs below must fail BY NAME, not
// silently vanish.
const EXPECTED_IDS = [
  "snap_lock_box",
  "auto_bottom_box",
  "bottle_box",
  "pillow_box",
  "rigid_jewellery_box",
  "rigid_cosmetic_box",
  "rigid_wine_box",
  "rigid_flower_box",
  "rigid_shirt_box",
  "gift_box",
  "ecommerce_mailer_box",
  "christmas_gift_box",
  "tube",
  "tube_metal_lid",
  "paper_bag",
]

// MEASURED on this tree (lib/editor/product-preview-coverage.ts
// + the T225m study): 11 of the 15 sit behind a per-family
// preview flag at default flags; gift_box (rigid), paper_bag
// (bag) and the two tubes already route by default. The brief's
// "13 flipped / 2 tubes" shorthand does not match the tree —
// gift_box and paper_bag route by default too — so the legs pin
// the measured per-product route in both gate states.
const EXPECTED_ROUTE_OFF: Record<string, string | undefined> = {
  snap_lock_box: undefined,
  auto_bottom_box: undefined,
  bottle_box: undefined,
  pillow_box: undefined,
  rigid_jewellery_box: undefined,
  rigid_cosmetic_box: undefined,
  rigid_wine_box: undefined,
  rigid_flower_box: undefined,
  rigid_shirt_box: undefined,
  gift_box: "rigid",
  ecommerce_mailer_box: undefined,
  christmas_gift_box: undefined,
  tube: "tube",
  tube_metal_lid: "tube",
  paper_bag: "bag",
}

const EXPECTED_ROUTE_ON: Record<string, string> = {
  snap_lock_box: "snaplock",
  auto_bottom_box: "autobottom",
  bottle_box: "snaplock",
  pillow_box: "pillow",
  rigid_jewellery_box: "rigid",
  rigid_cosmetic_box: "rigid",
  rigid_wine_box: "rigid",
  rigid_flower_box: "rigid",
  rigid_shirt_box: "rigid",
  gift_box: "rigid",
  ecommerce_mailer_box: "mailer",
  christmas_gift_box: "mailer",
  tube: "tube",
  tube_metal_lid: "tube",
  paper_bag: "bag",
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

test("T227m-0 the batch-2 gate defaults OFF, its set is exactly the 15, and batch 1's set is untouched", () => {
  setBatch2PrepForTests(null)
  setBatch1PrepForTests(null)
  assert.equal(batch2PrepEnabled(), false)
  assert.deepEqual(
    [...BATCH2_PREPARED_PRODUCT_IDS].sort(),
    [...EXPECTED_IDS].sort(),
  )
  // Independence: batch 1's prepared set is exactly the study's
  // 11, unchanged by this batch (the batch-1 file pins it too).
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
  for (const id of BATCH2_PREPARED_PRODUCT_IDS) {
    assert.equal(isBatch2PreparedProductId(id), false, `${id} must not be prepared with the gate off`)
  }
  // The flip helper is inert with the gate off, for every type.
  for (const id of EXPECTED_IDS) {
    const p = getCatalogueProduct(id)!
    assert.equal(batch2PreviewFamily(p.boxType), undefined, `${id} flip inert with the gate off`)
  }
})

test("T227m-1 GUARD: the shipped catalogue is byte-identical in effect — 55 products, 50 deferred, digest pinned", () => {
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
  for (const id of EXPECTED_IDS) {
    const p = getCatalogueProduct(id)!
    assert.equal(p.readiness.dieline, "deferred", `${id} stays deferred`)
    assert.equal(p.supportReason, DEFERRED_DIELINE_REASON, `${id} keeps the recorded reason`)
  }
})

for (const id of EXPECTED_IDS) {
  test(`T227m-2 INVENTORY+WIRING [${id}]: preview route, library dieline, panel + template under the gate, pricing`, async (t) => {
    const p = getCatalogueProduct(id)!
    await t.test("preview route at default flags is the base behaviour (inventory/guard)", () => {
      setBatch2PrepForTests(false)
      try {
        const coverage = productPreviewCoverage(p.boxType)
        assert.equal(coverage.family, EXPECTED_ROUTE_OFF[id], `${id} route with the gate off`)
        const card = resolveCardPreview(p.slug)
        assert.equal(card.kind, EXPECTED_ROUTE_OFF[id] ? "render" : "placeholder", `${id} card with the gate off`)
      } finally {
        setBatch2PrepForTests(null)
      }
    })
    await t.test("gate ON: the preview route resolves for this product (wiring for the 11 flag-gated; inventory for the 4 routed)", () => {
      setBatch2PrepForTests(true)
      try {
        const coverage = productPreviewCoverage(p.boxType)
        assert.equal(coverage.family, EXPECTED_ROUTE_ON[id], `${id} route with the gate on`)
        assert.equal(coverage.geometry, "preview", `${id} geometry with the gate on`)
        const card = resolveCardPreview(p.slug)
        assert.equal(card.kind, "render", `${id} card renders with the gate on`)
        if (card.kind === "render") assert.equal(card.family, EXPECTED_ROUTE_ON[id])
      } finally {
        setBatch2PrepForTests(null)
      }
    })
    await t.test("library entry generates a real draft dieline (inventory)", () => {
      assert.ok(CATALOGUE_ENTRIES[id], `${id} has a library entry`)
      const dieline = generateCatalogueDieline(id)
      assert.ok(dieline.panels.length > 0, `${id} dieline has panels`)
      assert.ok(renderDielineSvg(dieline).startsWith("<svg"), `${id} renders to SVG`)
    })
    await t.test("pricing dimension is the catalogue's own (inventory)", () => {
      const expected = id === "paper_bag" ? "estimated" : "quote_required"
      assert.equal(p.readiness.pricing, expected, `${id} pricing readiness`)
      const requires = editorRequiresQuote({ model: { type: p.boxType }, layers: [] })
      assert.equal(requires, expected === "quote_required", `${id} quote policy`)
    })
    await t.test("gate ON: the product page dieline panel resolves the draft (wiring)", () => {
      setBatch2PrepForTests(true)
      try {
        const panel = resolveDielinePanel(p.slug)
        assert.equal(panel.kind, "draft", `${id} panel must be draft with the gate on`)
        if (panel.kind === "draft") {
          assert.equal(panel.svg, renderDielineSvg(generateCatalogueDieline(id)))
        }
      } finally {
        setBatch2PrepForTests(null)
      }
    })
    await t.test("gate ON: the template download resolves from the library (wiring)", () => {
      setBatch2PrepForTests(true)
      try {
        const tpl = resolveTemplateDownload(templateRequestFor(id))
        assert.equal(tpl.kind, "ready", `${id} template must be ready with the gate on`)
        if (tpl.kind === "ready") {
          assert.equal(tpl.source, "library")
          assert.equal(tpl.svg, renderDielineSvg(generateCatalogueDieline(id)))
        }
      } finally {
        setBatch2PrepForTests(null)
      }
    })
    await t.test("batch-2 gate OFF: panel + template keep the exact deferred states (guard)", () => {
      setBatch2PrepForTests(false)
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
        assert.equal(batch2PreparedProductBySlug(p.slug), undefined)
      } finally {
        setBatch2PrepForTests(null)
      }
    })
    await t.test("batch-1 gate ON alone does not prepare this product (independence guard)", () => {
      setBatch1PrepForTests(true)
      setBatch2PrepForTests(false)
      try {
        assert.equal(resolveDielinePanel(p.slug).kind, "placeholder", `${id} panel stays placeholder under batch 1's gate alone`)
        assert.equal(resolveTemplateDownload(templateRequestFor(id)).kind, "unavailable", `${id} template stays unavailable under batch 1's gate alone`)
        const coverage = productPreviewCoverage(p.boxType)
        assert.equal(coverage.family, EXPECTED_ROUTE_OFF[id], `${id} route unchanged under batch 1's gate alone`)
      } finally {
        setBatch1PrepForTests(null)
        setBatch2PrepForTests(null)
      }
    })
  })
}

test("T227m-1b GUARD: the true shipped state (no test overrides, no env) keeps all 15 deferred on panel + template and unflipped on coverage", () => {
  setBatch1PrepForTests(null)
  setBatch2PrepForTests(null)
  assert.equal(batch2PrepEnabled(), false)
  for (const id of EXPECTED_IDS) {
    const p = getCatalogueProduct(id)!
    assert.equal(resolveDielinePanel(p.slug).kind, "placeholder", `${id} panel placeholder in the shipped state`)
    assert.equal(resolveTemplateDownload(templateRequestFor(id)).kind, "unavailable", `${id} template unavailable in the shipped state`)
    assert.equal(productPreviewCoverage(p.boxType).family, EXPECTED_ROUTE_OFF[id], `${id} route in the shipped state`)
  }
})

test("T227m-3 GUARD: batch-2 gate ON does not leak — blocked/non-batch products and batch-1 products stay as they were", () => {
  setBatch2PrepForTests(true)
  try {
    // Not in any batch: stand_up_pouch (no library entry),
    // sleeve (held at T157, Q6), rigid_magnetic_box (blocked
    // family, Q9) stay deferred on panel + template.
    for (const id of ["stand_up_pouch", "sleeve", "rigid_magnetic_box"]) {
      const p = getCatalogueProduct(id)!
      assert.equal(isBatch2PreparedProductId(id), false)
      assert.equal(resolveDielinePanel(p.slug).kind, "placeholder", `${id} panel stays placeholder`)
      assert.equal(resolveTemplateDownload(templateRequestFor(id)).kind, "unavailable", `${id} template stays unavailable`)
    }
    // A batch-1 product is NOT prepared by batch 2's gate alone.
    const bc = getCatalogueProduct("business_card")!
    assert.equal(resolveDielinePanel(bc.slug).kind, "placeholder", "business_card panel stays placeholder under batch 2's gate alone")
    assert.equal(resolveTemplateDownload(templateRequestFor("business_card")).kind, "unavailable", "business_card template stays unavailable under batch 2's gate alone")
    // A supported product is unaffected by the gate in either state.
    assert.equal(resolveDielinePanel("custom-mailer-box").kind, "draft")
  } finally {
    setBatch2PrepForTests(null)
  }
})

test("T227m-4 WIRING PIN (labelled source pin): the shared surfaces consult the batch-2 gate and keep their fallbacks", () => {
  const coverage = read("lib/editor/product-preview-coverage.ts")
  assert.match(coverage, /batch2PreviewFamily/)
  const preview = read("lib/preview/product-preview.ts")
  assert.match(preview, /isBatch2PreparedProductId/)
  assert.match(preview, /isBatch1PreparedProductId/)
  const canvas = read("components/editor/canvas/DielineCanvas.tsx")
  assert.match(canvas, /batch2PreparedProductBySlug/)
  assert.match(canvas, /batch1PreparedProductBySlug/)
  assert.match(canvas, /PreparedDielineView/)
  assert.match(canvas, /DeferredDielinePlaceholder/)
  const workflow = read("lib/editor/services/dieline-workflow.ts")
  assert.match(workflow, /batch2PreparedProductBySlug/)
  assert.match(workflow, /batch1PreparedProductBySlug/)
})

test("T227m-5 CAPTION (poly_mailer_bag item): the flat-pattern caption pair replaces the thickness-as-dimension triple", async (t) => {
  await t.test("helper: spec-carrying (bag/flat) entries resolve their planar pair", () => {
    // poly_mailer_bag: catalogue row 300 × 5 × 400, where the
    // middle field (5) is the nominal thickness; the entry's
    // spec puts the planar pair at 300 × 400.
    assert.deepEqual(libraryTemplateCaptionDims("custom-poly-mailer"), { length: 300, width: 400 })
    assert.deepEqual(libraryTemplateCaptionDims("custom-paper-mailer-bag"), { length: 300, width: 400 })
    assert.deepEqual(libraryTemplateCaptionDims("custom-business-card"), { length: 85, width: 55 })
    assert.deepEqual(libraryTemplateCaptionDims("custom-labels-sheet"), { length: 297, width: 210 })
    assert.deepEqual(libraryTemplateCaptionDims("custom-frosted-ziplock-bag"), { length: 200, width: 300 })
  })
  await t.test("helper: box-type entries and non-library products get no caption pair (guard — their captions are unchanged)", () => {
    // Batch-2 box-type entries: true L×W×H catalogue rows.
    assert.equal(libraryTemplateCaptionDims("custom-snap-lock-box"), undefined)
    assert.equal(libraryTemplateCaptionDims("custom-gift-box"), undefined)
    assert.equal(libraryTemplateCaptionDims("custom-tube"), undefined)
    // paper_bag's carrier entry carries no spec: its row is
    // bag width × gusset × bag height — three true dimensions.
    assert.equal(libraryTemplateCaptionDims("custom-paper-bag"), undefined)
    // A supported box product and unknown/absent slugs.
    assert.equal(libraryTemplateCaptionDims("custom-mailer-box"), undefined)
    assert.equal(libraryTemplateCaptionDims("no-such-product"), undefined)
    assert.equal(libraryTemplateCaptionDims(undefined), undefined)
    assert.equal(libraryTemplateCaptionDims(null), undefined)
  })
  await t.test("the rendered caption for poly_mailer_bag is the planar pair, not the triple", () => {
    const dims = libraryTemplateCaptionDims("custom-poly-mailer")!
    const label = `${dims.length} × ${dims.width} mm`
    assert.equal(label, "300 × 400 mm")
    assert.ok(!label.includes("× 5 ×"), "the thickness must not read as a middle dimension")
  })
  await t.test("source pin: the workflow panel uses the caption pair for library templates and keeps the triple as its fallback", () => {
    const panel = read("components/editor/canvas/DielineWorkflowPanel.tsx")
    assert.match(panel, /libraryTemplateCaptionDims/)
    assert.ok(
      panel.includes("${dims.length} × ${dims.width} × ${dims.height} mm"),
      "the generic L×W×H caption remains for every non-spec case",
    )
  })
})
