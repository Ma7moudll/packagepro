// T157 Phase 1 — catalogue entry layer over the existing dieline
// generators (frontend/lib/dieline-gen). DRAFT / LOCAL.
//
// This layer adds NO geometry of its own. It dispatches to the
// existing generators (generateDieline) with each Phase-1 product's
// catalogue default dimensions (shared/catalog/products.ts) and a
// recorded set of PROPOSED option values. Every value marked
// PROPOSED is a stated starting point for the printer conversation
// — NOT a production value. Every output is DRAFT / LOCAL until
// the printer confirms dimensions and flute/board thickness.
//
// Phase-1 scope is exactly the five products whose catalogue
// readiness.dieline is "supported": mailer_box, shipping_box,
// pizza_box, folding_carton, rigid_box. Any other product id —
// including real but deferred catalogue products — is rejected
// with a precise error; later phases extend the table, they do
// not change these entries.
//
// Phase 3 (T157) extends the table with the catalogue families
// that are NOT gated by an open question in the Step-1 plan:
// F1 mailer variants, F4 carton variants, F5 rigid variants
// (non-magnetic; the jewellery box's foam insert is excluded —
// it is not a dieline panel, and insert specs are Q9), F6 paper
// carrier bag, F7 mailer bags, F10 tubes and F12 flat sheet
// goods — 25 further products, in PHASE3_CATALOGUE below. The
// Phase-1 entries above are unchanged, byte for byte. Skipped
// as gated: sleeve (Q6), the magnetic rigid variants (Q9),
// sewn fabric bags (Q5), pouches (Q7), cups (Q4), envelopes
// (Q2/Q3), roll goods incl. roll labels (Q11), accessories
// (Q12). Every Phase-3 entry dispatches to an EXISTING
// generator; no generator was written or modified in this
// phase, and every Phase-3 output passed the repo's own
// checkDieline at adoption (see T157-P3-REPORT.md).
//
// Phase 4 (T157) adds ONE further product, in
// PHASE4_CATALOGUE below: labels_sheet. Phase 3 held it out
// because the Step-1 plan assigns it to family F13 (roll
// goods, Q11); Phase 4 adopts it under Part B because the
// flat generator's own contract (flat.ts, header) names
// "label sheets" verbatim among the nine catalogue products
// whose construction it is — the SHEET form is a flat-sheet
// product, distinct from the roll labels that stay gated
// under Q11. See T157-P4-REPORT.md, Part B.
//
// Conventions inherited from the generators (types.ts): inputs
// are the erected box's INTERNAL dimensions in mm (FEFCO
// convention); score (fold) lines sit on the board centreline, so
// a score-to-score span across an internal dimension D is D + t.

import { generateDieline } from "./index.ts"
import type { BoxSpec, Dieline, DielineOptions, DielineType } from "./types.ts"

export interface CatalogueDielineEntry {
  productId: string
  /** Existing generator type this product dispatches to. */
  type: DielineType
  /** Catalogue default INTERNAL dimensions, mm (shared/catalog/products.ts). */
  dimensions: { length: number; width: number; height: number }
  /**
   * PROPOSED board/flute thickness, mm. A stated assumption per
   * product (corrugated vs cartonboard vs rigid board), recorded
   * here so it is never silently invented downstream.
   */
  thickness: number
  /** Generator options this entry passes (PROPOSED values). */
  options: Partial<DielineOptions>
  /**
   * Phase 3: the BoxSpec actually passed to the generator, when
   * it differs from { ...dimensions, thickness }. The flat
   * pattern types (bag, flat) have their own spec contracts
   * (stated in their generator headers): the plan dimensions sit
   * in length/width and the nominal thickness in height, which
   * must equal thickness. `dimensions` above always records the
   * catalogue row as written; when `spec` is present, dimension
   * overrides apply to the SPEC fields.
   */
  spec?: { length: number; width: number; height: number; thickness: number }
  /**
   * Record of the PROPOSED defaults from the T157 Step-1 plan for
   * this product and what the generator actually does with each:
   * applied via an option, produced by a generator formula, or
   * NOT expressible in the generator (a gap, stated plainly).
   */
  proposedNotes: string[]
}

export const PHASE1_CATALOGUE: Record<string, CatalogueDielineEntry> = {
  mailer_box: {
    productId: "mailer_box",
    type: "mailer",
    dimensions: { length: 265, width: 195, height: 60 },
    thickness: 2, // PROPOSED (mailer board/flute assumption)
    options: {},
    proposedNotes: [
      "Plan PROPOSED lid tuck depth = H (60): Phase 2 added it as the optional generator parameter mailerTuckLength (default = the fixed formula H − t − 2 = 56 mm, the clearance so the tuck hangs inside the front wall). This layer does NOT pass it: checkDieline with 60 mm fails the checks' design pins ('mailer tuck flap length 60.00 ≠ H − t − 2' plus the tuck outline pin), and the Phase-2 conflict rule forbids forcing a value through a failing check. The formula value 56 mm is what is drawn. See T157-P2-REPORT.md, Q-P2-1.",
      "Plan PROPOSED dust flap width = W/2 (97.5): Phase 2 added it as the optional parameter mailerDustLength (default = the fixed formula (W + t)/2 − t − 1 = 95.5 mm). This layer does NOT pass it: checkDieline with 97.5 mm fails the checks' dust-length pin for all four dust flaps ('mailer dust flap … length 97.50 ≠ (W + t)/2 − t − 1'). The formula value 95.5 mm is what is drawn. See T157-P2-REPORT.md, Q-P2-2.",
      "Plan PROPOSED lock slit allowance 3 mm: NOT modelled — the mailer generator produces no slot feature (its styleNote documents the simplification). Recorded as a gap.",
    ],
  },
  shipping_box: {
    productId: "shipping_box",
    type: "rsc",
    dimensions: { length: 300, width: 200, height: 150 },
    thickness: 4, // PROPOSED (corrugated flute assumption)
    options: { glueWidth: 35 },
    proposedNotes: [
      "Plan PROPOSED glue flap 35 mm: APPLIED via the glueWidth option; the generator caps it at min(glueWidth, (W + t)/3) = min(35, 68) = 35 mm, so 35 mm is what is drawn.",
      "Plan PROPOSED top/bottom flap length = W/2 (100): the generator's flap length is the centreline formula W/2 + t/2 − meetGap/2 = 100 + 2 − 1 = 101 mm at t = 4 with the default meetGap 2. The internal half-width the flaps close over is 100 mm; the drawn score length is 101 mm.",
      "Plan PROPOSED score allowance = T: inherent in the generators' centreline model (score spans are D + t); no separate option exists or is needed.",
    ],
  },
  pizza_box: {
    productId: "pizza_box",
    type: "pizza",
    dimensions: { length: 300, width: 300, height: 50 },
    thickness: 2, // PROPOSED (pizza board/flute assumption)
    options: {},
    proposedNotes: [
      "Plan PROPOSED lid skirt = H (50): NOT an option — the generator's lid side-flap length is the fixed formula H + t − 2, which at t = 2 is exactly 50 mm. The formula value is what is drawn.",
      "Lid vents: the generator's vents option defaults to on; left on (4 vent features).",
      "The generator has no corner-web panels (the plan's F3 table listed them): it uses dust flaps and single side walls instead. Recorded as a plan-vs-generator difference, not changed.",
    ],
  },
  folding_carton: {
    productId: "folding_carton",
    type: "tuck",
    dimensions: { length: 150, width: 100, height: 200 },
    thickness: 1, // PROPOSED (folding cartonboard assumption)
    options: { glueWidth: 15, tuckStyle: "straight" },
    proposedNotes: [
      "Plan PROPOSED glue flap 15 mm: APPLIED via the glueWidth option (also the generator default); actual glue width = min(15, (W + t)/2) = 15 mm.",
      "Plan PROPOSED tuck depth = W × 0.8 (80): Phase 2 added the optional parameter tuckTongueDepth for the flap's TONGUE beyond the span crease (default = tuckDepthFor(W) = min(25, max(10, W/2)) = 25 mm, so the full flap length from the hinge is 126 mm). The plan formula is NOT passed for either segment: the closure segment's depth is identically the opening span W + t = 101 mm in the generator's construction (the internal crease sits on the span line), and 80 mm would leave the flap 21 mm short of spanning the opening; checkDieline also pins the current tongue rule. The generator's construction is what is drawn. See T157-P2-REPORT.md, Q-P2-3.",
      "Plan PROPOSED dust flaps = W/2 (50): produced by the generator formula (W + t)/2 − 1 = 50 mm at t = 1. No option involved.",
    ],
  },
  rigid_box: {
    productId: "rigid_box",
    type: "rigid",
    dimensions: { length: 200, width: 150, height: 80 },
    thickness: 2, // PROPOSED (rigid chipboard assumption)
    options: { lidClearance: 1 },
    proposedNotes: [
      "Plan PROPOSED lid clearance = 2 × wrap + 1 mm: NOT expressible in that form — the rigid generator's lidClearance is a per-side value (default 1 mm) and the lid inner size is base outer + 2 × lidClearance. The generator default 1 mm per side is used and recorded; lid inner = L + 2t + 2 = 204 mm.",
      "Plan PROPOSED wrap turn-in 15 mm: NOT drawn — the rigid generator's stated scope is board panels only (wrap paper and turn-ins are explicitly out of its scope). Recorded as a gap.",
      "Lid depth is the generator formula min(30, max(12, 0.3 × H)) = 24 mm at H = 80 (the plan's lidShare-style proportion, as a fixed formula, not an option).",
    ],
  },
}

// ---------------------------------------------------------------------------
// T157 Phase 3 — the ungated families. Every entry dispatches to
// an existing generator at the product's catalogue default
// dimensions. Thicknesses marked PROPOSED are stated assumptions
// recorded per product, as in Phase 1. checkDieline passed with
// zero failures on every entry at adoption (probe log in the
// Phase-3 package).
// ---------------------------------------------------------------------------

export const PHASE3_CATALOGUE: Record<string, CatalogueDielineEntry> = {
  // --- F1 mailer variants: the mailer_box construction at the
  // same catalogue dimensions (265x195x60). The Phase-2 state
  // carries over unchanged: neither mailerTuckLength nor
  // mailerDustLength is passed (Q-P2-1 / Q-P2-2 stay open).
  ecommerce_mailer_box: {
    productId: "ecommerce_mailer_box",
    type: "mailer",
    dimensions: { length: 265, width: 195, height: 60 },
    thickness: 2, // PROPOSED (mailer board/flute assumption, as mailer_box)
    options: {},
    proposedNotes: [
      "Same construction and catalogue dimensions as mailer_box: drawn tuck depth = H − t − 2 = 56 mm and dust width = (W + t)/2 − t − 1 = 95.5 mm — the plan PROPOSED values (tuck = H, dust = W/2) are NOT passed, per the Phase-2 conflict rule (Q-P2-1, Q-P2-2).",
      "Plan PROPOSED lock slit allowance 3 mm: NOT modelled — the mailer generator produces no slot feature (same gap as mailer_box).",
    ],
  },
  christmas_gift_box: {
    productId: "christmas_gift_box",
    type: "mailer",
    dimensions: { length: 265, width: 195, height: 60 },
    thickness: 2, // PROPOSED (mailer board/flute assumption, as mailer_box)
    options: {},
    proposedNotes: [
      "A mailer variant (seasonal artwork; the dieline is the mailer_box construction at the same catalogue dimensions). Drawn tuck depth 56 mm and dust width 95.5 mm — plan PROPOSED values NOT passed (Q-P2-1, Q-P2-2, as mailer_box).",
      "Plan PROPOSED lock slit allowance 3 mm: NOT modelled (same gap as mailer_box).",
    ],
  },

  // --- F4 folding-carton variants. Board thickness PROPOSED
  // t = 1 (cartonboard, as folding_carton).
  snap_lock_box: {
    productId: "snap_lock_box",
    type: "snaplock",
    dimensions: { length: 150, width: 100, height: 200 },
    thickness: 1, // PROPOSED (folding cartonboard assumption)
    options: { glueWidth: 15 },
    proposedNotes: [
      "Plan PROPOSED glue flap 15 mm: APPLIED via the glueWidth option; actual = min(15, (W + t)/2 = 50.5) = 15 mm.",
      "Top end is the tuck-end's top construction (shared formulae): tuck total = span (W + t = 101) + tongue min(25, max(10, W/2)) = 126 mm; dust length = (W + t)/2 − 1 = 49.5 mm. The Phase-2 construction point (Q-P2-3) applies to this top too: the closure segment IS the span, not W × 0.8.",
      "Snap-lock bottom (the plan marks the interlock geometry PROPOSED from the existing snaplock generator's shapes — those shapes are used as-is): main flap depth = span − t − 2 = 98 mm; tab flap body = span/2 + 6 = 56.5 mm with a 16 mm tab protruding 10 mm (66.5 mm total); one 20 × 3.5 mm slit per main flap.",
    ],
  },
  bottle_box: {
    productId: "bottle_box",
    type: "snaplock",
    dimensions: { length: 80, width: 80, height: 300 },
    thickness: 1, // PROPOSED (folding cartonboard assumption)
    options: { glueWidth: 15 },
    proposedNotes: [
      "Snap-lock variant at a tall aspect (the plan's F4 bottle variant), same generator and formulae as snap_lock_box: span = W + t = 81; tuck total = 81 + 25 = 106 mm; dust = 81/2 − 1 = 39.5 mm; main flap depth = 81 − 1 − 2 = 78 mm; tab flap = 81/2 + 6 + 10 = 56.5 mm total.",
      "Plan PROPOSED glue flap 15 mm: APPLIED via glueWidth; actual = min(15, 81/2 = 40.5) = 15 mm.",
    ],
  },
  auto_bottom_box: {
    productId: "auto_bottom_box",
    type: "autobottom",
    dimensions: { length: 100, width: 100, height: 350 },
    thickness: 1, // PROPOSED (folding cartonboard assumption)
    options: { glueWidth: 15 },
    proposedNotes: [
      "Plan PROPOSED glue flap 15 mm: APPLIED via glueWidth; actual = min(15, (W + t)/2 = 50.5) = 15 mm.",
      "Top end is the tuck-end's top construction: tuck total = span 101 + tongue 25 = 126 mm; dust = 49.5 mm (Q-P2-3 construction point applies, as snap_lock_box).",
      "Crash-lock bottom (plan: PROPOSED from the existing autobottom generator's shapes, used as-is): side flap depth = span/2 − 1 = 49.5 mm; main flap depth = span/2 + 4 = 54.5 mm, each main flap carrying two diagonal scores whose corner triangles are the glue zones (run = min(flap depth, flap width / 2)).",
    ],
  },
  pillow_box: {
    productId: "pillow_box",
    type: "pillow",
    dimensions: { length: 150, width: 100, height: 40 },
    thickness: 1, // PROPOSED (folding cartonboard assumption)
    options: { glueWidth: 15 },
    proposedNotes: [
      "Input convention (generator header): L = finished length between the end curves, W = wide-face width, H = maximum erected depth. The catalogue row 150x100x40 maps directly onto that convention.",
      "Glue flap = min(glueWidth 15, (H + t)/2 = 20.5) = 15 mm (the plan states no pillow glue value; the folding-carton PROPOSED 15 is carried over and recorded here).",
      "Curved end scores are the generator's stated model: depth H + t = 41 mm at wide-face centres, (H + t)/2 at segment boundaries, 0.75 × (H + t) at side centres. Plan-vs-generator difference: the plan's F4 table describes separate curved end flaps; the generator keeps the wrap panels whole and draws the curves as internal fold segments across them, and the blank outline stays rectangular on purpose (the generator's Batch T5 note). Recorded, not changed.",
      "The wrap perimeter uses the rectangular cross-section approximation 2(W + t) + 2(H + t) — the generator's stated approximation, recorded in its header.",
    ],
  },

  // --- F5 rigid variants (non-magnetic). Board thickness
  // PROPOSED t = 2 (rigid chipboard, as rigid_box); lid
  // clearance per side 1 mm, as rigid_box. The plan PROPOSED
  // wrap turn-in 15 mm is NOT drawn for any of these — the
  // rigid generator's stated scope is board panels only (the
  // Phase-1 rigid_box gap, unchanged).
  rigid_jewellery_box: {
    productId: "rigid_jewellery_box",
    type: "rigid",
    dimensions: { length: 100, width: 100, height: 50 },
    thickness: 2, // PROPOSED (rigid chipboard assumption)
    options: { lidClearance: 1 },
    proposedNotes: [
      "Base rigid construction ONLY: the product's foam insert is excluded — the plan (F5) records the insert as not a dieline panel, and whether insert specs belong in this library at all is open question Q9. Nothing about the insert is modelled or implied.",
      "Lid clearance: per-side 1 mm used (the plan's 2 × wrap + 1 form is not expressible, as rigid_box); lid inner = 100 + 2t + 2 = 106 mm, lid top = 108 mm. Lid depth = min(30, max(12, 0.3 × 50)) = 15 mm (skirt wall 17 mm).",
      "Plan PROPOSED wrap turn-in 15 mm: NOT drawn (board panels only, as rigid_box).",
    ],
  },
  rigid_cosmetic_box: {
    productId: "rigid_cosmetic_box",
    type: "rigid",
    dimensions: { length: 200, width: 150, height: 60 },
    thickness: 2, // PROPOSED (rigid chipboard assumption)
    options: { lidClearance: 1 },
    proposedNotes: [
      "The rigid_box construction at this product's dimensions. Lid depth = min(30, max(12, 0.3 × 60)) = 18 mm (skirt wall 20 mm); lid top = 208 x 158 mm at clearance 1 mm per side.",
      "Plan PROPOSED wrap turn-in 15 mm: NOT drawn (board panels only, as rigid_box).",
    ],
  },
  rigid_wine_box: {
    productId: "rigid_wine_box",
    type: "rigid",
    dimensions: { length: 120, width: 120, height: 350 },
    thickness: 2, // PROPOSED (rigid chipboard assumption)
    options: { lidClearance: 1 },
    proposedNotes: [
      "The rigid_box construction at this product's dimensions (tall wine format). Lid depth = min(30, max(12, 0.3 × 350)) = 30 mm (skirt wall 32 mm); lid top = 128 x 128 mm at clearance 1 mm per side.",
      "Plan PROPOSED wrap turn-in 15 mm: NOT drawn (board panels only, as rigid_box).",
    ],
  },
  rigid_flower_box: {
    productId: "rigid_flower_box",
    type: "rigid",
    dimensions: { length: 250, width: 250, height: 150 },
    thickness: 2, // PROPOSED (rigid chipboard assumption)
    options: { lidClearance: 1 },
    proposedNotes: [
      "The rigid_box construction at this product's dimensions. Lid depth = min(30, max(12, 0.3 × 150)) = 30 mm (skirt wall 32 mm); lid top = 258 x 258 mm at clearance 1 mm per side.",
      "Plan PROPOSED wrap turn-in 15 mm: NOT drawn (board panels only, as rigid_box).",
    ],
  },
  rigid_shirt_box: {
    productId: "rigid_shirt_box",
    type: "rigid",
    dimensions: { length: 400, width: 300, height: 50 },
    thickness: 2, // PROPOSED (rigid chipboard assumption)
    options: { lidClearance: 1 },
    proposedNotes: [
      "The rigid_box construction at this product's dimensions (wide shallow shirt format). Lid depth = min(30, max(12, 0.3 × 50)) = 15 mm (skirt wall 17 mm); lid top = 408 x 308 mm at clearance 1 mm per side.",
      "Plan PROPOSED wrap turn-in 15 mm: NOT drawn (board panels only, as rigid_box).",
    ],
  },
  gift_box: {
    productId: "gift_box",
    type: "rigid",
    dimensions: { length: 250, width: 200, height: 100 },
    thickness: 2, // PROPOSED (rigid chipboard assumption)
    options: { lidClearance: 1 },
    proposedNotes: [
      "The rigid_box construction at this product's dimensions. Lid depth = min(30, max(12, 0.3 × 100)) = 30 mm (skirt wall 32 mm); lid top = 258 x 208 mm at clearance 1 mm per side.",
      "Plan PROPOSED wrap turn-in 15 mm: NOT drawn (board panels only, as rigid_box).",
    ],
  },

  // --- F6 carrier bags: the paper carrier only. The fabric
  // bags (cotton, mesh, muslin) are sewn patterns — whether
  // they belong in a dieline library is Q5, so they are NOT
  // adopted here.
  // THICKNESS NOTE (Phase 4 addendum, item 4): the carrier
  // generator reads length, width and height only — the
  // recorded thickness (0.5 for paper_bag) has NO geometric
  // effect on the output. It is carried as the stated
  // paper-stock assumption, nothing more. (Verified in
  // Phase 4: geometry identical at t = 0.5 and t = 3.)
  paper_bag: {
    productId: "paper_bag",
    type: "carrier",
    dimensions: { length: 250, width: 100, height: 300 },
    thickness: 0.5, // PROPOSED (paper carrier stock; the value the repo's own carrier construction test uses for this product)
    options: {},
    proposedNotes: [
      "Spec fields for this type (generator header): length = bag width 250, width = side gusset depth 100 (the catalogue's W field carries the gusset, as the plan's F6 notes), height = bag height 300. The catalogue row maps directly.",
      "Stated generator parameters, none of them in the catalogue: sealWidth 10 (the bottom closure is drawn as a seal feature across the row), handleWidth 100, handleHeight 25, handleInset 20 (die-cut handle slots on the front and back panels). All are the generator defaults, left as-is.",
      "Plan-vs-generator differences, recorded: the plan's F6 bottom gusset is a PANEL in the plan table; the generator closes the bottom with a seal feature and gives each gusset a centre crease instead. The plan PROPOSED top turn-over 30 mm and bottom gusset fold = G are NOT modelled. Handle TYPE (twisted / rope / ribbon) is a construction choice the generator does not model — it draws die-cut slots.",
      "Mirror: the plan's F6 table records the back panel as mirror vertical with an asterisk to Q10 (the bag mirror convention is unpinned). The panel scheme records mirror none for this family, as for every family, until Q10 is answered — see panel-scheme.ts.",
    ],
  },

  // --- F7 mailer bags. The bag type's spec contract (its
  // generator header): length = catalogue length (bag width),
  // width = catalogue height (bag length), height = thickness
  // = the catalogue middle field (nominal filled thickness —
  // a value from the catalogue row itself, not an assumption).
  paper_mailer_bag: {
    productId: "paper_mailer_bag",
    type: "bag",
    dimensions: { length: 300, width: 10, height: 400 },
    thickness: 10,
    spec: { length: 300, width: 400, height: 10, thickness: 10 },
    options: {},
    proposedNotes: [
      "Peel-flap layout at the generator defaults: flapHeight 40 = the plan PROPOSED peel-strip flap 40 mm (applied by the default); sealWidth 10 = the plan PROPOSED seal width 10 mm (applied by the default).",
      "Panels: peel flap + back + front (one blank, bottom fold, two side seals + the flap adhesive strip as features). The plan's F7 three-panel scheme (front / back / seal flap) is exactly this set.",
    ],
  },
  poly_mailer_bag: {
    productId: "poly_mailer_bag",
    type: "bag",
    dimensions: { length: 300, width: 5, height: 400 },
    thickness: 5,
    spec: { length: 300, width: 400, height: 5, thickness: 5 },
    options: {},
    proposedNotes: [
      "Same construction as paper_mailer_bag (peel-flap layout, flapHeight 40 and sealWidth 10 at the generator defaults = the plan PROPOSED values); only the material and the catalogue nominal thickness (5) differ.",
    ],
  },
  bio_poly_mailer_bag: {
    productId: "bio_poly_mailer_bag",
    type: "bag",
    dimensions: { length: 300, width: 5, height: 400 },
    thickness: 5,
    spec: { length: 300, width: 400, height: 5, thickness: 5 },
    options: {},
    proposedNotes: [
      "Same construction as paper_mailer_bag (peel-flap layout, flapHeight 40 and sealWidth 10 at the generator defaults = the plan PROPOSED values); only the material and the catalogue nominal thickness (5) differ.",
    ],
  },
  frosted_ziplock_bag: {
    productId: "frosted_ziplock_bag",
    type: "bag",
    dimensions: { length: 200, width: 5, height: 300 },
    thickness: 5,
    spec: { length: 200, width: 300, height: 5, thickness: 5 },
    options: { flapHeight: 0, zipHeight: 15 },
    proposedNotes: [
      "Zip layout: no peel flap (flapHeight 0); zipHeight 15 mm is the repo's established stated value for this product (the value its own bag construction test uses). sealWidth 10 = the plan PROPOSED seal width (generator default).",
      "Plan PROPOSED zip profile offset from top = 25 mm: NOT expressible — that is an OFFSET, while the generator's zip parameter is the strip HEIGHT; the strips are placed from the seal (top seal, then the zip strip below it). The 25 mm offset is recorded here as unapplied, not silently converted.",
      "Panels: back + front only (the plan's F7 scheme less the seal flap, which this variant does not have); features: two side seals, two top seals, two zip strips.",
    ],
  },

  // --- F10 tubes. Spec contract (generator header): length
  // and width both carry the diameter (catalogue L = W = 80),
  // height = tube height. Thickness t = 2 is the value the
  // repo's own tube construction test uses for these products
  // (PROPOSED board assumption).
  // THICKNESS NOTE (Phase 4 addendum, item 4): the tube
  // generator reads length (the diameter) and height only —
  // the recorded thickness has NO geometric effect on the
  // output. It is carried as the stated board assumption for
  // the printer conversation, nothing more. (Verified in
  // Phase 4: panel/fold/feature geometry is identical at
  // t = 2 and t = 5.)
  tube: {
    productId: "tube",
    type: "tube",
    dimensions: { length: 80, width: 80, height: 200 },
    thickness: 2, // PROPOSED (repo-established test value for this product)
    options: { seamOverlap: 10 },
    proposedNotes: [
      "Plan PROPOSED wrap overlap 10 mm: APPLIED via the seamOverlap option (the generator default is 15); the seam tab is drawn 10 mm wide and checkDieline passes with the plan value (Phase-3 probe evidence — no check pins the default here).",
      "Wrap width = pi x diameter = 251.33 mm by the generator's stated pi relationship; blank = wrap + tab = 261.33 x 200 mm.",
      "Scope of this entry: the body wrap + seam tab ONLY — the generator's stated scope. The plan's F10 end discs (bottom disc, top disc / lid seat) are separate formed pieces in the generator's model (a bottom disc is the separate disc construction at the tube diameter) and are NOT part of this single-dieline entry. Recorded as a scope note, not silently completed.",
    ],
  },
  tube_metal_lid: {
    productId: "tube_metal_lid",
    type: "tube",
    dimensions: { length: 80, width: 80, height: 200 },
    thickness: 2, // PROPOSED (repo-established test value for this product)
    options: { seamOverlap: 10 },
    proposedNotes: [
      "The body blank is identical to tube (the plan's F10 states the dieline covers the body wrap + bottom disc; the metal lid is a bought-in formed part and is NOT modelled — the plan and the generator header agree on this).",
      "Plan PROPOSED wrap overlap 10 mm: APPLIED via seamOverlap, as tube. End discs are outside this entry's scope, as tube.",
    ],
  },

  // --- F12 flat sheet goods. The flat type's spec contract
  // (its generator header): length = catalogue length, width
  // = catalogue height (the sheet's plan height), height =
  // thickness = the catalogue middle field (1 mm — the
  // catalogue's own value). Construction: a single-panel cut
  // outline, no folds — the plan's F12 states a flat dieline
  // is an outline + print-area spec, not a fold pattern.
  // Square corners only (the catalogue states no corner
  // radius). The optional back face from the plan is NOT
  // generated; its mirror convention is Q10.
  tissue_paper: {
    productId: "tissue_paper",
    type: "flat",
    dimensions: { length: 500, width: 1, height: 750 },
    thickness: 1,
    spec: { length: 500, width: 750, height: 1, thickness: 1 },
    options: {},
    proposedNotes: [
      "Single sheet panel 500 x 750 mm. Bleed: the generator's bleed option (default 3) applies as elsewhere in the library = the plan PROPOSED bleed 3 mm; the plan's safe margin is a print-area spec, not geometry, and is not modelled.",
    ],
  },
  packing_paper: {
    productId: "packing_paper",
    type: "flat",
    dimensions: { length: 500, width: 1, height: 700 },
    thickness: 1,
    spec: { length: 500, width: 700, height: 1, thickness: 1 },
    options: {},
    proposedNotes: [
      "Single sheet panel 500 x 700 mm. Bleed default 3 = the plan PROPOSED bleed 3 mm, as tissue_paper.",
    ],
  },
  business_card: {
    productId: "business_card",
    type: "flat",
    dimensions: { length: 85, width: 1, height: 55 },
    thickness: 1,
    spec: { length: 85, width: 55, height: 1, thickness: 1 },
    options: {},
    proposedNotes: [
      "Single sheet panel 85 x 55 mm. Bleed default 3 = the plan PROPOSED bleed 3 mm, as tissue_paper.",
    ],
  },
  loyalty_card: {
    productId: "loyalty_card",
    type: "flat",
    dimensions: { length: 85, width: 1, height: 55 },
    thickness: 1,
    spec: { length: 85, width: 55, height: 1, thickness: 1 },
    options: {},
    proposedNotes: [
      "Single sheet panel 85 x 55 mm (the business_card construction at the same catalogue dimensions). Bleed default 3 = the plan PROPOSED bleed 3 mm.",
    ],
  },
  thank_you_card: {
    productId: "thank_you_card",
    type: "flat",
    dimensions: { length: 100, width: 1, height: 150 },
    thickness: 1,
    spec: { length: 100, width: 150, height: 1, thickness: 1 },
    options: {},
    proposedNotes: [
      "Single sheet panel 100 x 150 mm. Bleed default 3 = the plan PROPOSED bleed 3 mm, as tissue_paper.",
    ],
  },
  menu_card: {
    productId: "menu_card",
    type: "flat",
    dimensions: { length: 210, width: 1, height: 297 },
    thickness: 1,
    spec: { length: 210, width: 297, height: 1, thickness: 1 },
    options: {},
    proposedNotes: [
      "Single sheet panel 210 x 297 mm. Bleed default 3 = the plan PROPOSED bleed 3 mm, as tissue_paper.",
    ],
  },
}

// ---------------------------------------------------------------------------
// T157 Phase 4, Part B — labels_sheet, adopted under the flat
// generator's own contract. flat.ts (header, verbatim): "This
// is the construction shared by the nine catalogue products
// whose geometry is one flat rectangle (T12 Step 1 coverage):
// tissue paper, packing paper, label sheets, rectangle and
// square labels, business cards, loyalty cards, thank-you
// cards and menu cards." The catalogue row is 297 x 1 x 210;
// the flat spec contract maps it as length = catalogue
// length, width = catalogue height, height = thickness =
// catalogue width (1 mm, the catalogue's own field). As with
// the other F12 entries: a single-panel cut outline, square
// corners (the catalogue states no corner radius), bleed
// default 3 = the plan PROPOSED bleed 3 mm, and NO back face
// is generated (its mirror convention is Q10). The roll
// labels (rectangle/circle/square) stay gated under Q11 —
// only the sheet form is adopted here.
// ---------------------------------------------------------------------------

export const PHASE4_CATALOGUE: Record<string, CatalogueDielineEntry> = {
  labels_sheet: {
    productId: "labels_sheet",
    type: "flat",
    dimensions: { length: 297, width: 1, height: 210 },
    thickness: 1,
    spec: { length: 297, width: 210, height: 1, thickness: 1 },
    options: {},
    proposedNotes: [
      "Single sheet panel 297 x 210 mm (A4 landscape) under the flat generator's contract, which names label sheets verbatim (flat.ts header). Bleed default 3 = the plan PROPOSED bleed 3 mm, as the other F12 entries.",
      "A sheet of labels is drawn as ONE sheet outline: the individual label repeats, their size, grid and gap are roll/sheet production specs (Q11) and are NOT modelled or implied by this entry.",
    ],
  },
}

/**
 * Dimension overrides for generateCatalogueDieline.
 *
 * CONTRACT (Phase 4 addendum, item 3 — documented, NOT changed):
 * these are GENERATOR SPEC fields, not catalogue-row fields.
 * The catalogue writes every product as length x width x
 * height, but for the flat-pattern entries the generator spec
 * contract remaps the row (see the entry `spec` field), so the
 * same field names mean different things per type:
 * - box types: length / width / height are the internal
 *   L / W / H, thickness the board thickness;
 * - flat and bag entries: length and width are the pattern's
 *   PLAN dimensions (flat: sheet length x sheet height; bag:
 *   bag width x bag length — the catalogue row's height
 *   field), and height is the NOMINAL THICKNESS, coupled to
 *   `thickness`: the two must be changed together, to the
 *   same value, or the call is rejected with a precise error;
 * - tube entries: length and width BOTH carry the diameter
 *   and must stay equal (item 2).
 */
export interface CatalogueOverrides {
  length?: number
  width?: number
  height?: number
  thickness?: number
  options?: Partial<DielineOptions>
}

/** Every catalogue product the library covers (Phase 1 + Phase 3 + Phase 4). */
export const CATALOGUE_ENTRIES: Record<string, CatalogueDielineEntry> = { ...PHASE1_CATALOGUE, ...PHASE3_CATALOGUE, ...PHASE4_CATALOGUE }

const COVERED_IDS = Object.keys(CATALOGUE_ENTRIES)

/**
 * Generate the library dieline for a catalogue product at its
 * catalogue default dimensions (or validated overrides).
 * DRAFT / LOCAL output — see the file header.
 *
 * Validation lives in THIS layer (the generators' own validation
 * is unchanged and still runs afterwards): a non-positive or
 * non-finite dimension is rejected here with a precise message,
 * and any product outside the covered set is rejected here.
 * For entries with a `spec` (the flat-pattern types), overrides
 * apply to the spec fields — see the entry interface.
 */
export function generateCatalogueDieline(productId: string, overrides: CatalogueOverrides = {}): Dieline {
  // Own-key check (Phase 4 addendum, item 1): CATALOGUE_ENTRIES
  // is a plain object, so a bare index also finds INHERITED
  // properties — generateCatalogueDieline("constructor") used
  // to pick up the Object constructor as a fake entry and die
  // with a TypeError ("Cannot read properties of undefined")
  // instead of the unsupported-id error below. Same for
  // "__proto__", "toString", "hasOwnProperty", "valueOf".
  const entry = Object.prototype.hasOwnProperty.call(CATALOGUE_ENTRIES, productId)
    ? CATALOGUE_ENTRIES[productId]
    : undefined
  if (!entry) {
    throw new Error(
      `catalogue product "${productId}" is not in the dieline library scope (covered: ${COVERED_IDS.join(", ")})`,
    )
  }
  const base = entry.spec ?? {
    length: entry.dimensions.length,
    width: entry.dimensions.width,
    height: entry.dimensions.height,
    thickness: entry.thickness,
  }
  const spec: BoxSpec = {
    length: overrides.length ?? base.length,
    width: overrides.width ?? base.width,
    height: overrides.height ?? base.height,
    thickness: overrides.thickness ?? base.thickness,
  }
  for (const name of ["length", "width", "height", "thickness"] as const) {
    const v = spec[name]
    if (!Number.isFinite(v) || v <= 0) {
      throw new RangeError(`${name} must be a positive dimension in mm (got ${v})`)
    }
  }
  // Tube diameter consistency (Phase 4 addendum, item 2): the
  // tube type's spec contract (tube.ts header) puts the
  // diameter in BOTH length and width, and the generator reads
  // length only — an override setting one without the other
  // used to return a dieline whose recorded spec contradicts
  // its geometry (or silently ignore the override). Reject it.
  if (entry.type === "tube" && Math.abs(spec.length - spec.width) > 1e-9) {
    throw new RangeError(
      `tube diameter: for "${productId}", the length and width fields both carry the diameter and must be equal (got length ${spec.length}, width ${spec.width}); pass length and width together`,
    )
  }
  // Flat-pattern height/thickness coupling (Phase 4 addendum,
  // item 3): for the flat and bag types, height IS the nominal
  // thickness (their generators' spec contracts), so a
  // thickness-only or height-only override is a contradiction.
  // The generators' validateSpec enforces the same equality;
  // the check lives here too so the error names the override
  // contract (see CatalogueOverrides) at the layer that owns it.
  if ((entry.type === "flat" || entry.type === "bag") && Math.abs(spec.height - spec.thickness) > 1e-9) {
    throw new RangeError(
      `for "${productId}" (${entry.type}), the height field is the nominal thickness and must equal thickness (got height ${spec.height}, thickness ${spec.thickness}); change height and thickness together, to the same value`,
    )
  }
  return generateDieline(entry.type, spec, { ...entry.options, ...(overrides.options ?? {}) })
}
