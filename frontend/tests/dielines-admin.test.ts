/** Admin dieline page: pure helpers (executed) plus wiring pins. Fixtures only. */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { canConfirm, dielineErrorText, emptyRows, payloadFromRows, rowsFromPanels, statusLabel, type DielineView } from "../lib/admin/dielines.ts"

const view = (o: Partial<DielineView> = {}): DielineView => ({
  productType: "mailer_box", hasDieline: true, status: "DIELINE_PENDING", fileName: "a.svg", format: "svg", byteSize: 10, widthMm: 420, heightMm: 300,
  validation: { ok: true, errors: [], warnings: [], vectorShapes: 1, rasterImages: 0 }, panels: [], mapComplete: false, mapConfirmed: false,
  exportGate: { export: "locked", reason: "dieline_pending" }, ...o,
})
const panel = (faceId: any, x: number) => ({ faceId, kind: "wall" as const, rotation: 90 as const, mirror: "horizontal" as const, x, y: 0, w: 50, h: 50 })

test("rows start empty and switched off: nothing is sent", () => {
  assert.equal(emptyRows().length, 6)
  assert.deepEqual(payloadFromRows(emptyRows()), { ok: true, panels: [] })
})
test("a switched-on row must be fully filled, no guessing", () => {
  const rows = emptyRows(); rows[0].used = true
  assert.equal(payloadFromRows(rows).ok, false)
  rows[0].kind = "lid"; rows[0].x = "0"; rows[0].y = "0"; rows[0].w = "50"; rows[0].h = ""
  assert.equal(payloadFromRows(rows).ok, false)
  rows[0].h = "abc"; assert.equal(payloadFromRows(rows).ok, false)
  rows[0].h = "50"
  assert.deepEqual(payloadFromRows(rows), { ok: true, panels: [{ faceId: "top", kind: "lid", rotation: 0, mirror: "none", x: 0, y: 0, w: 50, h: 50 }] })
})
test("saved panels round trip through the rows", () => {
  const panels = [panel("front", 60), panel("top", 0)]
  const out = payloadFromRows(rowsFromPanels(panels))
  assert.ok(out.ok)
  if (out.ok) assert.deepEqual(out.panels, [panel("top", 0), panel("front", 60)])
})
test("confirm is offered only for a valid file, a saved complete map, not yet confirmed, no unsaved edits", () => {
  const ok = view({ mapComplete: true })
  assert.equal(canConfirm(ok, false), true)
  assert.equal(canConfirm(ok, true), false)
  assert.equal(canConfirm(view({ mapComplete: false }), false), false)
  assert.equal(canConfirm(view({ mapComplete: true, mapConfirmed: true }), false), false)
  assert.equal(canConfirm(view({ mapComplete: true, validation: { ok: false, errors: [], warnings: [], vectorShapes: 0, rasterImages: 1 } }), false), false)
  assert.equal(canConfirm(view({ mapComplete: true, hasDieline: false }), false), false)
  assert.equal(canConfirm(null, false), false)
})
test("status labels and server error text", () => {
  assert.equal(statusLabel(view({ hasDieline: false }), "en"), "No dieline")
  assert.equal(statusLabel(view(), "en"), "dieline_pending")
  assert.equal(statusLabel(view({ status: "READY" }), "en"), "Ready (map confirmed)")
  assert.equal(dielineErrorText({ serverMessage: "Dieline rejected", message: "generic" }), "Dieline rejected")
  assert.equal(dielineErrorText(new Error("x")), "x")
})
test("page wiring: admin-only, uses the dielines API, confirm disabled by canConfirm, linked from the admin page", () => {
  const page = readFileSync(new URL("../app/admin/dielines/page.tsx", import.meta.url), "utf8")
  assert.match(page, /user\.role !== "ADMIN"/)
  assert.match(page, /disabled=\{busy \|\| !canConfirm\(current, dirty\)\}/)
  assert.match(page, /dielinesApi\.upload/)
  assert.match(readFileSync(new URL("../app/admin/page.tsx", import.meta.url), "utf8"), /href="\/admin\/dielines"/)
  assert.match(readFileSync(new URL("../lib/api/dielines.ts", import.meta.url), "utf8"), /method: "PUT"/)
})
