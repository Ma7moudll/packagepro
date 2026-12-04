// Q6 — the dieline workflow: download a blank template, create the
// design in an external tool, upload the ready design (Packhelp's
// Dieline-tab flow, item 26 of the parity inventory). This module is
// the framework-free core; components/editor/canvas/
// DielineWorkflowPanel.tsx renders it inside the editor's Dieline
// mode, above the dieline view itself.
//
// STEP 1 — TEMPLATE. What exists today, measured on this tree:
//   - canonical (blueprint) products: the dieline view's Export SVG
//     already downloads serializeSVG(geometry) — a true-mm vector
//     document (data-face-id groups, cut/fold/score/glue/perf
//     classes) resolved from the CURRENT dimensions. Those bytes are
//     hash-pinned by the certified path, so the template is those
//     exact bytes; the template labelling lives in the filename and
//     the panel caption, never inside the file.
//   - blueprint-absent products: the frozen M7 fallback's own export
//     computation (generateDielineSVG over generateDieline) — the
//     template reuses the identical call with the identical store
//     inputs, so the two downloads can never drift apart, and it is
//     blocked by the same unsupported-sheet-artwork guard as the
//     view's own export.
//   - deferred products: no template, ever — the catalogue's recorded
//     deferral reason is the state, and no other product's geometry
//     is substituted.
//     T226m adds ONE gated exception, off by default: a batch-1
//     prepared product (lib/editor/batch1-prep.ts) resolves its
//     own existing draft library dieline as the template while
//     the preparation gate is on in a review build. The shipped
//     default is unchanged.
//     T227m adds the second exception on the same terms: a
//     batch-2 prepared product (lib/editor/batch2-prep.ts, its
//     own separate default-off gate) resolves its draft library
//     dieline the same way.
//   - a failed resolution (unsupported size / malformed blueprint)
//     blocks the template with the resolution's own reason — the
//     same fail-closed stance as the dieline view.
// There is NO backend template route (the only backend PDF routes
// are the saved-design print paths), and no PDF template is claimed:
// SVG is the most print-usable format this machinery honestly
// produces.
//
// STEP 3 — UPLOAD. Measured finding: NO customer-reachable upload
// endpoint exists. The backend service layer already implements the
// storage contract — designService.uploadFile (backend/src/modules/
// designs/design.service.ts:527) stores the bytes under
// designs/<designId>/ and records a DesignFile, validated by
// backend/src/services/file-upload/upload.service.ts (MIME allowlist,
// 50 MB cap) — but no route in backend/src/modules/designs/
// design.routes.ts calls it, so nothing a customer sends can reach
// it. The admin dieline upload (POST /admin/dielines/:productType/
// upload) is a different thing — an admin supplying a dieline
// drawing for a product type — and is never presented as this step.
// The step therefore ships with its real unavailable state
// (READY_DESIGN_UPLOAD below): no file input, nothing uploaded,
// nothing claimed stored. Routing the existing service method is a
// follow-up decision for the reviewer, not part of this patch.

import { serializeSVG } from "./dieline-service.ts"
import { batch1PreparedProductBySlug } from "../batch1-prep.ts"
import { batch2PreparedProductBySlug } from "../batch2-prep.ts"
import {
  CATALOGUE_ENTRIES,
  generateCatalogueDieline,
} from "../../dieline-gen/library.ts"
import { getCatalogueProductBySlug } from "../../../../shared/catalog/products.ts"
import { renderDielineSvg } from "../../dieline-gen/index.ts"
import { flatBounds } from "../geometry/dieline.ts"
import type { DielineResolution } from "../geometry/resolve-dieline.ts"
import { generateDieline } from "../utils/dieline-generator.ts"
import { generateDielineSVG } from "../utils/dieline-face-render.ts"
import { dielineGenPolygonFacesEnabled } from "../utils/dieline-gen-bridge.ts"
import {
  unsupportedSheetArtwork,
  unsupportedArtworkOutputMessage,
} from "../print-coverage.ts"
import type { ModelDimensions, ProductType } from "../state/types.ts"

export interface TemplateRequest {
  /** The store product's coverage flag — "deferred" never yields a template. */
  support?: "supported" | "deferred"
  /** The catalogue's recorded deferral reason, shown verbatim. */
  supportReason?: string
  /**
   * T226m: the store product's catalogue slug, used ONLY to
   * resolve the batch-1 preparation gate for a deferred product
   * (lib/editor/batch1-prep.ts). Absent or gate-off, the deferred
   * branch below is exactly the pre-T226m behaviour.
   */
  catalogueSlug?: string
  /** The single canonical resolution (PackhelpEditor's), when one was made. */
  resolution?: DielineResolution
  model: {
    type: string
    dimensions: ModelDimensions
    thickness?: number
    faces?: readonly { id: string }[]
  }
  layers?: readonly { faceId: string }[]
  backgroundColor: string
}

export type TemplateDownload =
  | {
      kind: "ready"
      source: "canonical" | "legacy" | "library"
      svg: string
      fileName: string
      /** Canonical only: the sheet's true size in mm (the legacy net is
       *  drawn in the frozen generator's display units, so no mm sheet
       *  size is claimed for it). */
      sheetWidthMm?: number
      sheetHeightMm?: number
    }
  | { kind: "blocked"; message: string }
  | { kind: "unavailable"; reason: string }

const fmtDim = (n: number): string => String(Math.round(n * 1000) / 1000)

/** `template-<product>-<L>x<W>x<H>mm.svg` — the file names what it is a template OF. */
export function templateFileName(boxType: string, dims: ModelDimensions): string {
  const slug = boxType.replace(/_/g, "-").toLowerCase()
  return `template-${slug}-${fmtDim(dims.length)}x${fmtDim(dims.width)}x${fmtDim(dims.height)}mm.svg`
}

/**
 * T227m — the panel caption's dimensions for a LIBRARY template
 * whose entry carries the flat-pattern spec contract (the "bag"
 * and "flat" generator types; see the CatalogueDielineEntry doc
 * in lib/dieline-gen/library.ts): those entries' specs put the
 * two planar dimensions in length/width and the nominal
 * thickness in height — which is the catalogue row's middle
 * field. The workflow panel's generic caption renders the store
 * model's L×W×H triple, so for these products the thickness
 * would read as a middle dimension ("300 × 5 × 400 mm" for a
 * 300 × 400 mm mailer bag whose 5 is its nominal thickness).
 * For a spec-carrying entry this returns the spec's planar pair
 * ({length, width}) and the panel captions the template with
 * those two dimensions only. Returns undefined for every other
 * product — box-type library entries (their catalogue rows are
 * true L×W×H) and every non-library template — leaving their
 * captions exactly as they were. Caption rendering only: no
 * geometry, filename, price or claim text is affected.
 */
export function libraryTemplateCaptionDims(
  catalogueSlug: string | undefined | null,
): { length: number; width: number } | undefined {
  if (!catalogueSlug) return undefined
  const product = getCatalogueProductBySlug(catalogueSlug)
  if (!product) return undefined
  const entry = CATALOGUE_ENTRIES[product.id]
  if (!entry?.spec) return undefined
  return { length: entry.spec.length, width: entry.spec.width }
}

export function resolveTemplateDownload(request: TemplateRequest): TemplateDownload {
  const { model } = request

  if (request.support === "deferred") {
    // T226m: with the batch-1 preparation gate ON (default off),
    // a prepared product's template is its existing draft
    // library dieline — the same SVG the product page's draft
    // panel shows — generated at the library entry's recorded
    // (catalogue default) dimensions. A generation failure falls
    // through to the deferred state: fail-closed, no substitute
    // geometry. With the gate off this branch never resolves and
    // the deferred state below is returned exactly as before.
    // T227m: the batch-2 resolver is consulted on the same terms
    // under its own separate gate (default off); the two sets
    // are disjoint.
    const prepared =
      batch1PreparedProductBySlug(request.catalogueSlug) ??
      batch2PreparedProductBySlug(request.catalogueSlug)
    if (prepared) {
      try {
        const dieline = generateCatalogueDieline(prepared.id)
        return {
          kind: "ready",
          source: "library",
          svg: renderDielineSvg(dieline),
          fileName: templateFileName(model.type, model.dimensions),
        }
      } catch {
        // fall through to the deferred state
      }
    }
    return {
      kind: "unavailable",
      reason:
        request.supportReason ??
        "This product's dieline is deferred — no template is available for it.",
    }
  }

  const resolution = request.resolution
  if (resolution?.ok) {
    const geometry = resolution.geometry
    const { x0, y0, x1, y1 } = flatBounds(geometry)
    return {
      kind: "ready",
      source: "canonical",
      svg: serializeSVG(geometry),
      fileName: templateFileName(geometry.boxType, model.dimensions),
      sheetWidthMm: x1 - x0,
      sheetHeightMm: y1 - y0,
    }
  }
  if (resolution && resolution.reason !== "no-blueprint") {
    return {
      kind: "blocked",
      message: resolution.error
        ? `The dieline cannot be generated at the current dimensions — ${resolution.error}`
        : "The dieline cannot be generated at the current dimensions — no template has been generated.",
    }
  }

  // Blueprint-absent: the frozen fallback's own export computation,
  // with the fallback's own guard.
  const unsupported = unsupportedSheetArtwork(model.faces, request.layers, model.type)
  if (unsupported) {
    return { kind: "blocked", message: unsupportedArtworkOutputMessage(unsupported) }
  }
  const dieline = generateDieline(model.type as ProductType, model.dimensions, model.thickness)
  return {
    kind: "ready",
    source: "legacy",
    svg: generateDielineSVG(dieline, request.backgroundColor, dielineGenPolygonFacesEnabled()),
    fileName: templateFileName(model.type, model.dimensions),
  }
}

/** Browser download of a ready template, under its identifying filename. */
export function downloadTemplateFile(template: Extract<TemplateDownload, { kind: "ready" }>): void {
  const blob = new Blob([template.svg], { type: "image/svg+xml" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = template.fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Step 3's measured state. `available` stays false until a route
 * exposes the backend's already-implemented storage contract; the
 * contract facts are recorded here so the follow-up has its target
 * and the UI can state precisely what is missing.
 */
export const READY_DESIGN_UPLOAD = {
  available: false,
  reason:
    "Ready-design upload is not available: the server has no endpoint that receives a design file for a design, so a file chosen here could not be stored. Nothing is uploaded.",
  serviceContract: {
    /** designService.uploadFile records the file with this DesignFile type. */
    fileType: "print_file",
    /** upload.service.ts cap (50 MB) and allowlist, as implemented today. */
    maxBytes: 50 * 1024 * 1024,
    mimeTypes: [
      "image/jpeg",
      "image/png",
      "image/svg+xml",
      "image/webp",
      "application/pdf",
      "application/postscript",
      "application/illustrator",
    ],
  },
} as const
