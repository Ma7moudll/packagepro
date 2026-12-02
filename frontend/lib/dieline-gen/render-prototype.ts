// Batch T20 Part 3 — render prototype, and the
// catalogue-to-spec mapping the editor bridge uses.
//
// This module has two halves.
//
// 1. A render prototype: renderWithCaption turns a
//    dieline request (type, spec, options) into an
//    SVG string plus a plain-text caption that states
//    the parameters used: the type, the spec
//    dimensions, the thickness, the resulting blank
//    size, the panel/fold counts, and every option
//    that differs from the library defaults (recorded
//    fields such as rollLength and bodyHeight appear
//    there when set). renderProduct maps a catalogue
//    product to its request. Only the driver script
//    (scripts/dieline-render-prototype.ts) and tests
//    use this half.
//
// 2. The mapping: PRODUCT_RENDER_TYPES (product to
//    generator type) and specForProduct (catalogue
//    dimensions to library spec). This half IS wired
//    into the app: lib/editor/utils/
//    dieline-gen-bridge.ts imports both, behind the
//    dieline routing flag
//    (NEXT_PUBLIC_DIELINE_GEN_ROUTING, default off).
//    With the flag off the bridge never runs and the
//    editor behaves exactly as before.
//
// Correction (batch T29 addendum): an earlier version
// of this header called the whole module "LOCAL,
// UNWIRED" and said nothing in the app imports it.
// That stopped being true when the batch T21 routing
// prototype started importing the mapping, and the
// header is corrected here instead of moving the
// mapping into a new module, because every consumer
// (the bridge, the driver script, the tests) already
// imports it from here — a move would churn all of
// them for no behavioural gain.
//
// The mapping changes no preview routing and no
// readiness flag, and makes no manufacturing claims:
// the renders are the library's own SVG output for
// the stated parameters.
//
// The spec mapping below hard-codes values that are
// unreviewed assumptions (per-type thickness, the
// envelope flap depth, strip segment lengths, a
// nominal height of 1). Each is labelled where it is
// used, and all of them are listed in
// render-prototype-assumptions.md beside this file.

import { generateDieline, renderDielineSvg, checkDieline, DEFAULT_OPTIONS } from "./index.ts"
import type { BoxSpec, Dieline, DielineOptions, DielineType } from "./index.ts"

export interface RenderResult {
  svg: string
  caption: string
  dieline: Dieline
  failures: string[]
}

const OPTION_KEYS = Object.keys(DEFAULT_OPTIONS) as (keyof DielineOptions)[]

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100)
}

export function captionFor(id: string, d: Dieline): string {
  const s = d.spec
  const changed = OPTION_KEYS.filter((k) => d.options[k] !== DEFAULT_OPTIONS[k]).map(
    (k) => `${k} ${fmt(d.options[k] as number)}`,
  )
  const opts = changed.length > 0 ? changed.join(", ") : "defaults"
  return `${id} — type ${d.type} — spec ${fmt(s.length)}×${fmt(s.width)}×${fmt(s.height)} mm, thickness ${fmt(s.thickness)} mm — blank ${fmt(d.blankWidth)}×${fmt(d.blankHeight)} mm — ${d.panels.length} panels, ${d.folds.length} folds — options: ${opts}`
}

export function renderWithCaption(
  id: string,
  type: DielineType,
  spec: BoxSpec,
  options?: Partial<DielineOptions>,
): RenderResult {
  const dieline = generateDieline(type, spec, options)
  const failures = checkDieline(dieline).failures
  return { svg: renderDielineSvg(dieline), caption: captionFor(id, dieline), dieline, failures }
}

// Product -> generator type. Mirrors the coverage map
// pinned by tests/dieline-t19-coverage.test.ts.
export const PRODUCT_RENDER_TYPES: Record<string, DielineType> = {
  mailer_box: "mailer", ecommerce_mailer_box: "mailer", shipping_box: "rsc",
  snap_lock_box: "snaplock", auto_bottom_box: "autobottom", bottle_box: "snaplock",
  pizza_box: "pizza", pillow_box: "pillow", christmas_gift_box: "mailer",
  sleeve: "sleeve", folding_carton: "tuck", rigid_box: "rigid",
  rigid_magnetic_box: "magnethinge", rigid_jewellery_box: "rigid",
  rigid_cosmetic_box: "rigid", rigid_magnetic_cosmetic_box: "rigid_magnetic",
  rigid_wine_box: "rigid", rigid_magnetic_wine_box: "rigid_magnetic",
  rigid_flower_box: "rigid", rigid_shirt_box: "rigid", gift_box: "rigid",
  paper_bag: "carrier", cotton_bag: "sewnbag", mesh_bag: "sewnbag",
  muslin_bag: "sewnbag", paper_mailer_bag: "bag", poly_mailer_bag: "bag",
  bio_poly_mailer_bag: "bag", frosted_ziplock_bag: "bag",
  stand_up_pouch: "pouch", doypack_pouch: "pouch", compostable_doypack: "pouch",
  recyclable_doypack: "pouch", doypack_valve: "pouch", cup: "cup",
  smoothie_cup: "cup", tube: "tube", tube_metal_lid: "tube",
  envelope: "envelope", corrugated_envelope: "pocket", tissue_paper: "flat",
  packing_paper: "flat", paper_tape: "strip", plastic_tape: "strip",
  water_activated_tape: "strip", rectangle_label: "flat", circle_label: "disc",
  square_label: "flat", labels_sheet: "flat", business_card: "flat",
  loyalty_card: "flat", thank_you_card: "flat", menu_card: "flat",
  ribbon: "strip", stamp_ink_pad: "footprint",
}

// Per-type spec mapping from a catalogue row
// (length L, width W, height H, as written in
// products-data.ts defaultDimensions) to a generator
// spec. Each mapping follows the generator's own
// stated contract; where the catalogue row does not
// fit the contract, the mapping says so.
export function specForProduct(
  id: string,
  dims: { length: number; width: number; height: number },
  enteredThickness?: number,
): { spec: BoxSpec; options?: Partial<DielineOptions> } {
  const { length: L, width: W, height: H } = dims
  // Batch T30 (thickness prototype, route A of the
  // batch T28 Part 2 plan): an entered thickness
  // replaces the stated per-type assumption for the
  // folded and walled types, the envelope, the pocket
  // and cup/tube/pouch. For the contract types (bag,
  // flat, disc, sewnbag, strip, footprint) the spec
  // height IS the nominal thickness by contract, so
  // an entered value is not applied there in this
  // prototype; their cases below are unchanged.
  const t = (assumption: number): number => enteredThickness ?? assumption
  const type = PRODUCT_RENDER_TYPES[id]
  switch (type) {
    case "mailer": case "pizza": case "pillow":
      // UNREVIEWED ASSUMPTION: thickness 1.5 mm.
      return { spec: { length: L, width: W, height: H, thickness: t(1.5) } }
    case "rsc":
      // UNREVIEWED ASSUMPTION: thickness 2 mm.
      return { spec: { length: L, width: W, height: H, thickness: t(2) } }
    case "snaplock": case "autobottom": case "tuck":
      // UNREVIEWED ASSUMPTION: thickness 1.5 mm.
      return { spec: { length: L, width: W, height: H, thickness: t(1.5) } }
    case "sleeve": case "carrier":
      // UNREVIEWED ASSUMPTION: thickness 1 mm.
      return { spec: { length: L, width: W, height: H, thickness: t(1) } }
    case "rigid": case "rigid_magnetic": case "magnethinge":
      // UNREVIEWED ASSUMPTION: thickness 2 mm.
      return { spec: { length: L, width: W, height: H, thickness: t(2) } }
    case "envelope":
      // the catalogue row (350×5×250) has no field for
      // the generator's internal width or flap depth;
      // stated mapping: internal size 350×250, flap
      // depth 40 (the library's stated flapHeight
      // default), board 1 mm. The 5 mm field is unused.
      // UNREVIEWED ASSUMPTIONS: flap depth 40 mm and
      // thickness 1 mm.
      return { spec: { length: L, width: H, height: 40, thickness: t(1) } }
    case "pocket":
      // plan dims from the row's length and height;
      // height = thickness by the pocket contract.
      // UNREVIEWED ASSUMPTION: thickness 2 mm.
      return { spec: { length: L, width: H, height: t(2), thickness: t(2) } }
    case "cup":
      // the catalogue row as written fits the
      // generator's convention directly: length is the
      // bottom diameter, width the top diameter
      // (verified against the generator's own guard:
      // top must exceed bottom)
      // UNREVIEWED ASSUMPTION: thickness 0.5 mm.
      return { spec: { length: L, width: W, height: H, thickness: t(0.5) } }
    case "tube":
      // UNREVIEWED ASSUMPTION: thickness 0.5 mm.
      return { spec: { length: L, width: W, height: H, thickness: t(0.5) } }
    case "pouch":
      // (face width, gusset depth, pouch height)
      return {
        // UNREVIEWED ASSUMPTION: thickness 0.5 mm.
        spec: { length: L, width: W, height: H, thickness: t(0.5) },
        options: id === "doypack_valve" ? { valve: true } : undefined,
      }
    case "bag": case "flat":
      // plan outline: length × the row's height;
      // height = nominal thickness by contract.
      // UNREVIEWED ASSUMPTION: nominal height 1 mm.
      return { spec: { length: L, width: H, height: 1, thickness: 1 } }
    case "disc":
      // UNREVIEWED ASSUMPTION: nominal height 1 mm.
      return { spec: { length: L, width: L, height: 1, thickness: 1 } }
    case "sewnbag":
      // (finished width, finished height) = the row's
      // length and height; the middle field is not a
      // pattern dimension (T18).
      // UNREVIEWED ASSUMPTION: nominal height 1 mm.
      return { spec: { length: L, width: H, height: 1, thickness: 1 } }
    case "strip": {
      // one cut segment; the row's length is the roll
      // length, recorded via rollLength (T19)
      const roll = L
      return {
        // UNREVIEWED ASSUMPTIONS: one cut segment of
        // 500 mm (ribbon) or 1000 mm (tapes); nominal
        // height 1 mm.
        spec: { length: id === "ribbon" ? 500 : 1000, width: W, height: 1, thickness: 1 },
        options: { rollLength: roll },
      }
    }
    case "footprint":
      // plan outline; the row's height is the product
      // height, recorded via bodyHeight (T19)
      // UNREVIEWED ASSUMPTION: nominal height 1 mm.
      return { spec: { length: L, width: W, height: 1, thickness: 1 }, options: { bodyHeight: H } }
    default:
      throw new Error(`no spec mapping for product ${id} (type ${String(type)})`)
  }
}

export function renderProduct(
  id: string,
  dims: { length: number; width: number; height: number },
): RenderResult {
  const type = PRODUCT_RENDER_TYPES[id]
  if (!type) throw new Error(`no generator type mapped for product ${id}`)
  const { spec, options } = specForProduct(id, dims)
  return renderWithCaption(id, type, spec, options)
}
