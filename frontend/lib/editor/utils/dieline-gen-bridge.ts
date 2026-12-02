// Batch T21 Part 1 — PROTOTYPE bridge from the editor's
// legacy dieline fallback to the dieline-gen library,
// behind a flag that defaults OFF. Unwired by default:
// with the flag off, nothing in this file runs and the
// editor behaves exactly as before.
//
// THE FLAG: dielineGenRoutingEnabled() reads, in order,
// 1. a test override (setDielineGenRoutingForTests),
// 2. the build-time environment variable
//    NEXT_PUBLIC_DIELINE_GEN_ROUTING === "1"
//    (NEXT_PUBLIC_ variables are inlined by Next.js at
//    build time, so in the app this is a build-time
//    switch, not a runtime one),
// 3. otherwise OFF.
// There is no settings UI and no store field for it.
//
// THE CONVERSION IS LOSSY, stated plainly: the editor's
// DielineConfig describes faces as axis-aligned
// rectangles with ids from a fixed FaceId union, while
// the library describes panels as arbitrary polygons
// with free-form ids. dielineConfigFromLibrary maps
// each panel to its bounding rectangle, keeps the
// panel name as the face label, uses one neutral colour
// for every face, and reuses the "front" face id for
// any panel whose id is not a FaceId (face identity is
// therefore not preserved for flaps and lids). Cut
// lines are the panels' polygon edges; fold lines are
// the library's folds; both are scaled by the legacy
// 0.5 display factor so the fallback component's zoom
// maths is unchanged. To consume the library's output
// properly, the component and the DielineConfig shape
// would need polygon faces, free-form face ids, and
// per-kind colours — that is a separate change, not
// this prototype.
//
// INPUT CONVENTION: the bridge feeds the editor's
// dimensions through the catalogue-row spec mapping
// (specForProduct in the render prototype), because
// the editor model's dimensions use the catalogue's
// field convention. For envelope that means the
// stated T21 Part 2 reading applies.
//
// SAFETY: if the library throws for the given
// dimensions, or its own checker reports failures, the
// bridge returns null and the caller falls back to the
// legacy generator. Batch T23: that fallback is no
// longer silent for size problems — dielineSizeIssue
// reports why the size did not fit, and the dispatcher
// attaches it to the returned config as a visible
// warning. The size itself is never changed or clamped
// by this bridge.

import { generateDieline as generateLibraryDieline, checkDieline } from "../../dieline-gen/index.ts"
import { PRODUCT_RENDER_TYPES, specForProduct } from "../../dieline-gen/render-prototype.ts"
import type { DielineConfig, DielineFace } from "./dieline-generator.ts"
import type { FaceId, ModelDimensions, ProductType } from "../state/types.ts"

let testOverride: boolean | null = null

export function dielineGenRoutingEnabled(): boolean {
  if (testOverride !== null) return testOverride
  return typeof process !== "undefined" && process.env?.NEXT_PUBLIC_DIELINE_GEN_ROUTING === "1"
}

export function setDielineGenRoutingForTests(value: boolean | null): void {
  testOverride = value
}

// Batch T28: a second, independent flag for the
// fidelity of the conversion above. With it OFF
// (the default), the conversion is exactly the lossy
// one described in the header. With it ON, each face
// additionally carries the library panel's polygon
// outline (`points`), the library's own panel id
// (`panelId`), and a colour chosen by panel kind
// instead of the one neutral colour. Same flag
// mechanics as the routing flag: test override, then
// the build-time env NEXT_PUBLIC_DIELINE_GEN_POLYGON_FACES
// === "1", otherwise OFF. It only takes effect inside
// the routed conversion, so with routing off nothing
// changes at all.
//
// What is still NOT carried, stated plainly: the
// face `id` field stays FaceId-typed (the editor's
// selection and artwork state is keyed by that
// union), so a panel whose library id is not a
// FaceId still gets id "front" — its real id now
// survives in `panelId`, but widening `id` itself is
// a store change, not this prototype. And the
// fallback component still draws faces as rectangles
// positioned by the bounding box (its SVG export
// draws <rect> the same way); it does not draw
// `points` yet, and for non-flap faces it paints the
// model's background colour rather than face.color.
// The polygon data is therefore in the config for
// consumers that can use it, not yet on the canvas.
let polygonTestOverride: boolean | null = null

export function dielineGenPolygonFacesEnabled(): boolean {
  if (polygonTestOverride !== null) return polygonTestOverride
  return typeof process !== "undefined" && process.env?.NEXT_PUBLIC_DIELINE_GEN_POLYGON_FACES === "1"
}

export function setDielineGenPolygonFacesForTests(value: boolean | null): void {
  polygonTestOverride = value
}

// Batch T30: the thickness flag. With it on, an
// entered board thickness (route A of the batch T28
// Part 2 plan) reaches specForProduct through the
// bridge; with it off, any entered value is ignored
// and the mapping's stated assumptions apply, exactly
// as before. Default off. An entered thickness is
// honoured only together with the routing flag,
// because it travels the routed path.
let thicknessTestOverride: boolean | null = null

export function dielineThicknessEnabled(): boolean {
  if (thicknessTestOverride !== null) return thicknessTestOverride
  return typeof process !== "undefined" && process.env?.NEXT_PUBLIC_DIELINE_THICKNESS === "1"
}

export function setDielineThicknessForTests(value: boolean | null): void {
  thicknessTestOverride = value
}

// Batch T31 addendum: the generator types whose spec
// height IS the nominal thickness by contract. An
// entered thickness is not applied to them in this
// prototype (see specForProduct), so the editor must
// not offer the input for their products — the
// sidebar shows a note instead.
const THICKNESS_CONTRACT_TYPES = new Set(["bag", "flat", "disc", "sewnbag", "strip", "footprint"])

export function thicknessAppliesToProduct(productId: string): boolean {
  const type = PRODUCT_RENDER_TYPES[productId as string]
  return type !== undefined && !THICKNESS_CONTRACT_TYPES.has(type)
}

// One light tint per library panel kind, so the
// converted blank reads by construction role. Kinds
// are the library's PanelKind union; anything else
// falls back to a neutral slate tint.
const KIND_COLORS: Record<string, string> = {
  panel: "#dbeafe",
  wall: "#dcf2e3",
  flap: "#fef3c7",
  glue: "#ede9fe",
  tuck: "#ffedd5",
  dust: "#fce7f3",
  lid: "#cffafe",
  roll: "#e7e5e4",
}
const FALLBACK_KIND_COLOR = "#f1f5f9"

const FACE_IDS = new Set<string>([
  "front", "back", "left", "right", "top", "bottom",
  "inside_front", "inside_back", "inside_left", "inside_right", "inside_top", "inside_bottom",
])
const FLAP_KINDS = new Set(["flap", "glue", "tuck", "dust"])
const SCALE = 0.5

type LibraryAttempt =
  | { config: DielineConfig }
  | { issue: string }
  | null

function sizeIssueText(dimensions: ModelDimensions, detail: string, thickness?: number): string {
  const { length: L, width: W, height: H } = dimensions
  // Batch T30: when an entered thickness is the (or a)
  // failing input, the message names it; without one
  // the text is exactly the batch T23 text.
  const sizePart = thickness !== undefined
    ? `Size ${L} × ${W} × ${H} mm, board thickness ${thickness} mm,`
    : `Size ${L} × ${W} × ${H} mm`
  return `${sizePart} does not fit this product's generated dieline: ${detail}. The dieline shown is the approximate fallback at the size you entered — your size was not changed or clamped.`
}

function attemptLibraryDieline(
  productType: ProductType,
  dimensions: ModelDimensions,
  enteredThickness?: number,
): LibraryAttempt {
  const type = PRODUCT_RENDER_TYPES[productType as string]
  if (!type) return null
  // Batch T30: the entered thickness reaches the spec
  // only when its flag is on.
  const thickness = dielineThicknessEnabled() ? enteredThickness : undefined
  try {
    const { spec, options } = specForProduct(productType as string, dimensions, thickness)
    const d = generateLibraryDieline(type, spec, options)
    const failures = checkDieline(d).failures
    if (failures.length > 0) return { issue: sizeIssueText(dimensions, failures[0], thickness) }
    const polygonFaces = dielineGenPolygonFacesEnabled()
    const faces: DielineFace[] = d.panels.map((p) => {
      const xs = p.polygon.map((pt) => pt.x)
      const ys = p.polygon.map((pt) => pt.y)
      const minX = Math.min(...xs)
      const minY = Math.min(...ys)
      const face: DielineFace = {
        id: (FACE_IDS.has(p.id) ? p.id : "front") as FaceId,
        x: minX * SCALE,
        y: minY * SCALE,
        width: p.width * SCALE,
        height: p.height * SCALE,
        label: p.name,
        color: polygonFaces ? (KIND_COLORS[p.kind] ?? FALLBACK_KIND_COLOR) : "#f8fafc",
        isFlap: FLAP_KINDS.has(p.kind),
      }
      if (polygonFaces) {
        face.points = p.polygon.map((pt) => ({ x: pt.x * SCALE, y: pt.y * SCALE }))
        face.panelId = p.id
      }
      return face
    })
    const cutLines: DielineConfig["cutLines"] = []
    for (const p of d.panels) {
      for (let i = 0; i < p.polygon.length; i++) {
        const a = p.polygon[i]
        const b = p.polygon[(i + 1) % p.polygon.length]
        cutLines.push({ x1: a.x * SCALE, y1: a.y * SCALE, x2: b.x * SCALE, y2: b.y * SCALE })
      }
    }
    const foldLines: DielineConfig["foldLines"] = d.folds.map((f) => ({
      x1: f.from.x * SCALE, y1: f.from.y * SCALE, x2: f.to.x * SCALE, y2: f.to.y * SCALE,
    }))
    return { config: { width: d.blankWidth * SCALE, height: d.blankHeight * SCALE, faces, cutLines, foldLines } }
  } catch (err) {
    return { issue: sizeIssueText(dimensions, err instanceof Error ? err.message : String(err), thickness) }
  }
}

export function dielineConfigFromLibrary(
  productType: ProductType,
  dimensions: ModelDimensions,
  enteredThickness?: number,
): DielineConfig | null {
  const attempt = attemptLibraryDieline(productType, dimensions, enteredThickness)
  return attempt && "config" in attempt ? attempt.config : null
}

// Batch T23: why the routed dieline could not be
// produced for these dimensions, in plain words for
// display, or null when the product has no generator
// or the size fits. Shares the single attempt above
// with dielineConfigFromLibrary so the two can never
// disagree about whether a size fits.
export function dielineSizeIssue(
  productType: ProductType,
  dimensions: ModelDimensions,
  enteredThickness?: number,
): string | null {
  const attempt = attemptLibraryDieline(productType, dimensions, enteredThickness)
  return attempt && "issue" in attempt ? attempt.issue : null
}
