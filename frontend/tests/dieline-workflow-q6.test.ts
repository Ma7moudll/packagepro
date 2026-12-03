import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { DielineBlueprint } from "../../shared/types/index.ts"
import { resolveDieline } from "../lib/editor/geometry/resolve-dieline.ts"
import { flatBounds } from "../lib/editor/geometry/dieline.ts"
import { serializeSVG } from "../lib/editor/services/dieline-service.ts"
import { generateDieline } from "../lib/editor/utils/dieline-generator.ts"
import { generateDielineSVG } from "../lib/editor/utils/dieline-face-render.ts"
import { dielineGenPolygonFacesEnabled } from "../lib/editor/utils/dieline-gen-bridge.ts"
import {
  resolveTemplateDownload,
  templateFileName,
  READY_DESIGN_UPLOAD,
} from "../lib/editor/services/dieline-workflow.ts"

// Q6 — dieline template download + upload-ready-design flow.
//
// The template legs are behaviour legs over the REAL machinery: the
// canonical leg resolves the F42 mailer blueprint through the single
// resolution point and requires the template payload to be the exact
// serializeSVG bytes the existing Export SVG produces (identifying
// geometry: data-face-id groups, mm width/height of the sheet); the
// legacy leg requires byte-identity with the frozen M7 fallback's own
// export computation. The upload legs pin the measured truth: no
// customer-reachable upload endpoint exists on the base, so the flow's
// third step is an unavailable state — never a file input, never a
// success claim. The last leg is a labelled source-pin for the panel
// wiring in DielineCanvas.

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8")

const MAILER_DIMS = { length: 115, width: 70, height: 38 }

// The seed F42 mailer blueprint fixture, exactly as in the M8-G suite.
const mailerBlueprint: DielineBlueprint = {
  schemaVersion: 1,
  boxType: "mailer-box",
  faceOrder: ["left", "front", "right", "back", "top", "bottom"],
  panels: {
    left: { faceId: "left", x: 0, y: 70, w: 70, h: 38, rotation: 0, edges: { top: { class: "glue", to: "glue_flap" }, right: { class: "fold", to: "front" }, bottom: { class: "glue", to: "glue_flap" }, left: { class: "cut" } } },
    front: { faceId: "front", x: 70, y: 70, w: 115, h: 38, rotation: 0, edges: { top: { class: "fold", to: "top" }, right: { class: "fold", to: "right" }, bottom: { class: "fold", to: "bottom" }, left: { class: "fold", to: "left" } } },
    right: { faceId: "right", x: 185, y: 70, w: 70, h: 38, rotation: 0, edges: { top: { class: "glue", to: "glue_flap" }, right: { class: "fold", to: "back" }, bottom: { class: "glue", to: "glue_flap" }, left: { class: "fold", to: "front" } } },
    back: { faceId: "back", x: 255, y: 70, w: 115, h: 38, rotation: 0, edges: { top: { class: "cut" }, right: { class: "glue", to: "left" }, bottom: { class: "cut" }, left: { class: "fold", to: "right" } } },
    top: { faceId: "top", x: 70, y: 0, w: 115, h: 70, rotation: 0, edges: { top: { class: "cut" }, right: { class: "cut" }, bottom: { class: "fold", to: "front" }, left: { class: "cut" } } },
    bottom: { faceId: "bottom", x: 70, y: 108, w: 115, h: 70, rotation: 0, edges: { top: { class: "fold", to: "front" }, right: { class: "cut" }, bottom: { class: "cut" }, left: { class: "cut" } } },
    inside_front: { faceId: "inside_front", x: 70, y: 70, w: 115, h: 38, rotation: 0, edges: {} },
    inside_back: { faceId: "inside_back", x: 255, y: 70, w: 115, h: 38, rotation: 0, edges: {} },
    inside_left: { faceId: "inside_left", x: 0, y: 70, w: 70, h: 38, rotation: 0, edges: {} },
    inside_right: { faceId: "inside_right", x: 185, y: 70, w: 70, h: 38, rotation: 0, edges: {} },
    inside_top: { faceId: "inside_top", x: 70, y: 0, w: 115, h: 70, rotation: 0, edges: {} },
    inside_bottom: { faceId: "inside_bottom", x: 70, y: 108, w: 115, h: 70, rotation: 0, edges: {} },
  },
  outline: { w: 370, h: 178 },
}

const baseModel = { type: "mailer_box", dimensions: MAILER_DIMS, thickness: undefined, faces: undefined }

test("Q6-1 filename identifies the product and the dimensions it was generated for", () => {
  assert.equal(templateFileName("mailer-box", MAILER_DIMS), "template-mailer-box-115x70x38mm.svg")
  assert.equal(templateFileName("mailer_box", { length: 300, width: 200, height: 100 }), "template-mailer-box-300x200x100mm.svg")
})

test("Q6-2 canonical template is the existing export's exact bytes, with the sheet's identifying geometry", () => {
  const resolution = resolveDieline(mailerBlueprint, MAILER_DIMS)
  assert.equal(resolution.ok, true)
  if (!resolution.ok) return
  const result = resolveTemplateDownload({
    resolution,
    model: baseModel,
    backgroundColor: "#ffffff",
  })
  assert.equal(result.kind, "ready")
  if (result.kind !== "ready") return
  assert.equal(result.source, "canonical")
  // Byte-identity with the surface that already exists (Export SVG).
  assert.equal(result.svg, serializeSVG(resolution.geometry))
  // Identifying geometry in the payload: face groups + mm sheet size.
  assert.ok(result.svg.includes('<g data-face-id="front">'), "front panel group present")
  assert.ok(result.svg.includes('<g data-face-id="bottom">'), "bottom panel group present")
  assert.ok(result.svg.includes('width="370"'), "sheet width in mm")
  assert.ok(result.svg.includes('height="178"'), "sheet height in mm")
  assert.equal(result.sheetWidthMm, 370)
  assert.equal(result.sheetHeightMm, 178)
  assert.equal(result.fileName, "template-mailer-box-115x70x38mm.svg")
})

test("Q6-3 canonical template follows the CURRENT dimensions, not a stored size", () => {
  const dims = { length: 200, width: 100, height: 50 }
  const resolution = resolveDieline(mailerBlueprint, dims)
  assert.equal(resolution.ok, true)
  if (!resolution.ok) return
  const result = resolveTemplateDownload({
    resolution,
    model: { ...baseModel, dimensions: dims },
    backgroundColor: "#ffffff",
  })
  assert.equal(result.kind, "ready")
  if (result.kind !== "ready") return
  assert.equal(result.svg, serializeSVG(resolution.geometry))
  const bounds = flatBounds(resolution.geometry)
  assert.equal(result.sheetWidthMm, bounds.x1 - bounds.x0)
  assert.equal(result.sheetHeightMm, bounds.y1 - bounds.y0)
  assert.notEqual(result.sheetWidthMm, 370, "sheet must grow with the entered dimensions")
  assert.equal(result.fileName, "template-mailer-box-200x100x50mm.svg")
})

test("Q6-4 deferred product: template unavailable with the catalogue's recorded reason, no payload", () => {
  const reason = "Dieline deferred: no blueprint has been authored for this product."
  const result = resolveTemplateDownload({
    support: "deferred",
    supportReason: reason,
    resolution: { ok: false, reason: "no-blueprint" },
    model: baseModel,
    backgroundColor: "#ffffff",
  })
  assert.equal(result.kind, "unavailable")
  if (result.kind !== "unavailable") return
  assert.equal(result.reason, reason)
  assert.equal("svg" in result, false, "a deferred product must never yield another product's template")
})

test("Q6-5 failed resolution: template blocked with the resolution's reason, no substitute payload", () => {
  const result = resolveTemplateDownload({
    resolution: { ok: false, reason: "unsupported-size", error: "size outside the blueprint's supported range" },
    model: baseModel,
    backgroundColor: "#ffffff",
  })
  assert.equal(result.kind, "blocked")
  if (result.kind !== "blocked") return
  assert.ok(result.message.includes("size outside the blueprint's supported range"))
  assert.equal("svg" in result, false)
})

test("Q6-6 legacy (no-blueprint) template is byte-identical to the M7 fallback's own export computation", () => {
  const dims = { length: 300, width: 200, height: 100 }
  const result = resolveTemplateDownload({
    resolution: { ok: false, reason: "no-blueprint" },
    model: { type: "mailer_box", dimensions: dims, thickness: undefined, faces: undefined },
    layers: [],
    backgroundColor: "#f3e9d2",
  })
  assert.equal(result.kind, "ready")
  if (result.kind !== "ready") return
  assert.equal(result.source, "legacy")
  const expected = generateDielineSVG(
    generateDieline("mailer_box", dims, undefined),
    "#f3e9d2",
    dielineGenPolygonFacesEnabled(),
  )
  assert.equal(result.svg, expected)
  assert.ok(result.svg.includes("Front"), "legacy net carries its panel labels")
  assert.equal(result.fileName, "template-mailer-box-300x200x100mm.svg")
})

test("Q6-7 legacy template is blocked by the same unsupported-sheet-artwork guard as the view's export", () => {
  const result = resolveTemplateDownload({
    resolution: { ok: false, reason: "no-blueprint" },
    model: {
      type: "business_card",
      dimensions: { length: 90, width: 50, height: 0 },
      thickness: undefined,
      faces: [{ id: "front" }, { id: "back" }],
    },
    layers: [{ faceId: "inside_front" }],
    backgroundColor: "#ffffff",
  })
  assert.equal(result.kind, "blocked")
  if (result.kind !== "blocked") return
  assert.ok(result.message.length > 0)
  assert.equal("svg" in result, false)
})

test("Q6-8 ready-design upload is honestly unavailable: no endpoint exists to receive it", () => {
  assert.equal(READY_DESIGN_UPLOAD.available, false)
  assert.ok(READY_DESIGN_UPLOAD.reason.includes("no endpoint"), "the reason names the missing piece")
  // The stored contract the backend service layer already implements
  // (designService.uploadFile) — recorded so the follow-up route has a
  // target; nothing in the flow may claim these are reachable today.
  assert.equal(READY_DESIGN_UPLOAD.serviceContract.fileType, "print_file")
  assert.equal(READY_DESIGN_UPLOAD.serviceContract.maxBytes, 50 * 1024 * 1024)
  assert.ok(READY_DESIGN_UPLOAD.serviceContract.mimeTypes.includes("application/pdf"))
})

test("Q6-9 source-pin: the panel offers no file input and no enabled upload control; DielineCanvas renders it", () => {
  const panel = read("components/editor/canvas/DielineWorkflowPanel.tsx")
  assert.equal(panel.includes('type="file"'), false, "no file input may pretend to upload")
  assert.ok(panel.includes('data-upload-state="unavailable"'), "upload step renders its unavailable state")
  assert.ok(panel.includes("data-dieline-workflow"), "workflow surface is identifiable")
  const canvas = read("components/editor/canvas/DielineCanvas.tsx")
  assert.ok(canvas.includes("DielineWorkflowPanel"), "DielineCanvas renders the workflow panel")
  assert.ok(canvas.includes('product?.support === "deferred"'), "the deferred route is unchanged")
})
