import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  printPdfExportPath,
  buildPrintPdfBody,
  requestPrintPdfExport,
  resolvePrintPdfDesignId,
  pdfBytesFromBase64,
} from "../lib/editor/services/print-pdf-export.ts"
import { API_BASE } from "../lib/api/client.ts"

// T203m — the editor gains a caller for the backend's existing
// print-ready PDF endpoint (POST /designs/:id/export/print-pdf,
// backend/src/modules/designs/design.routes.ts:72). On the base
// tree the frontend has ZERO callers of that route (grep = 0) and
// this module does not exist, so every leg fails first.
//
// The backend contract (design.routes.ts:72-85 +
// design-print-pdf-export.test.ts on the backend):
//   body  strict { bleedMm?: number (0..10), cropMarks?: boolean }
//   200   { success:true, data:{ filename, pdfBase64, report, reportText } }
//   422   { success:false, error:<server sentence>, code:"EXPORT_BLOCKED_DIELINE_PENDING" }
//   other { success:false, error:<server sentence>, code:<CODE> } (400/401/404…)
//
// Leg kinds, labelled honestly: the request/classifier/resolver
// legs are BEHAVIOUR legs exercised through the real service code
// with a stubbed global fetch (the repo's convention — the same
// shape as tests/api-error-messages-t93.test.ts). No real backend
// runs in this sandbox (no backend process, Postgres or Redis),
// so the real round-trip is UNVERIFIED; these legs pin the
// frontend's request shape and its handling of every documented
// response state. The last two legs are SOURCE PINS for the
// dialog wiring (the component's rendered states are evidenced
// by the rig screenshots in the T203m deliverable).

const PDF_B64 = Buffer.from("%PDF-1.4\n% stub print pdf\n").toString("base64")
const NOT_PDF_B64 = Buffer.from("this is not a pdf").toString("base64")

function stubFetch(handler: (url: string, init: RequestInit) => Promise<unknown>) {
  const original = globalThis.fetch
  const calls: { url: string; init: RequestInit }[] = []
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return handler(url, init)
  }) as unknown as typeof fetch
  return {
    calls,
    restore: () => {
      globalThis.fetch = original
    },
  }
}

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }
}

function stubToken(token: string | null) {
  const g = globalThis as Record<string, unknown>
  const had = "localStorage" in g
  const prev = g.localStorage
  g.localStorage = {
    getItem: (k: string) => (k === "accessToken" ? token : null),
  }
  return () => {
    if (had) g.localStorage = prev
    else delete g.localStorage
  }
}

test("path: the request path carries the design's real id", () => {
  assert.equal(printPdfExportPath("design-123"), "/designs/design-123/export/print-pdf")
  assert.equal(printPdfExportPath("a/b c"), "/designs/a%2Fb%20c/export/print-pdf")
})

test("body: default is the strict empty body; only defined contract keys are sent", () => {
  assert.deepEqual(buildPrintPdfBody(), {})
  assert.deepEqual(buildPrintPdfBody({}), {})
  assert.deepEqual(buildPrintPdfBody({ bleedMm: 3 }), { bleedMm: 3 })
  assert.deepEqual(buildPrintPdfBody({ cropMarks: true }), { cropMarks: true })
  assert.deepEqual(buildPrintPdfBody({ bleedMm: 0, cropMarks: false }), { bleedMm: 0, cropMarks: false })
  // Unknown keys never reach the strict backend schema.
  assert.deepEqual(
    buildPrintPdfBody({ bleedMm: 2, evil: true } as Record<string, unknown>),
    { bleedMm: 2 },
  )
})

test("request: POSTs the strict body to the real endpoint with the session token", async () => {
  const restoreToken = stubToken("tok-abc")
  const stub = stubFetch(async () =>
    jsonResponse(200, {
      success: true,
      data: { filename: "design.pdf", pdfBase64: PDF_B64, report: {}, reportText: "PRINT EXPORT REPORT" },
    }),
  )
  try {
    const result = await requestPrintPdfExport("design-123")
    assert.equal(result.kind, "success")
    assert.equal(stub.calls.length, 1)
    const { url, init } = stub.calls[0]
    assert.equal(url, `${API_BASE}/designs/design-123/export/print-pdf`)
    assert.equal(init.method, "POST")
    assert.equal(init.body, "{}")
    const headers = init.headers as Record<string, string>
    assert.equal(headers["Content-Type"], "application/json")
    assert.equal(headers.Authorization, "Bearer tok-abc")
  } finally {
    stub.restore()
    restoreToken()
  }
})

test("success: filename, report and reportText are carried through; bytes decode to a PDF", async () => {
  const stub = stubFetch(async () =>
    jsonResponse(200, {
      success: true,
      data: {
        filename: "mailer-print.pdf",
        pdfBase64: PDF_B64,
        report: { color: { accuracy: "UNKNOWN" } },
        reportText: "PRINT EXPORT REPORT\n…",
      },
    }),
  )
  try {
    const result = await requestPrintPdfExport("d1")
    assert.equal(result.kind, "success")
    if (result.kind !== "success") return
    assert.equal(result.filename, "mailer-print.pdf")
    assert.equal(result.reportText, "PRINT EXPORT REPORT\n…")
    assert.deepEqual(result.report, { color: { accuracy: "UNKNOWN" } })
    assert.equal(Buffer.from(pdfBytesFromBase64(result.pdfBase64)).subarray(0, 5).toString(), "%PDF-")
  } finally {
    stub.restore()
  }
})

test("success-shaped answer whose bytes are not a PDF is a failure, never a download", async () => {
  const stub = stubFetch(async () =>
    jsonResponse(200, {
      success: true,
      data: { filename: "x.pdf", pdfBase64: NOT_PDF_B64, report: {}, reportText: "" },
    }),
  )
  try {
    const result = await requestPrintPdfExport("d1")
    assert.equal(result.kind, "failed")
  } finally {
    stub.restore()
  }
})

test("422: the blocked state surfaces the server's own code and message verbatim", async () => {
  const stub = stubFetch(async () =>
    jsonResponse(422, {
      success: false,
      error: "Export blocked: the dieline for this product is dieline_pending",
      code: "EXPORT_BLOCKED_DIELINE_PENDING",
    }),
  )
  try {
    const result = await requestPrintPdfExport("d1")
    assert.equal(result.kind, "blocked")
    if (result.kind !== "blocked") return
    assert.equal(result.status, 422)
    assert.equal(result.code, "EXPORT_BLOCKED_DIELINE_PENDING")
    assert.match(result.message, /dieline_pending/)
  } finally {
    stub.restore()
  }
})

test("other server errors: failed state carries status, code and the server message", async () => {
  const stub = stubFetch(async () =>
    jsonResponse(400, {
      success: false,
      error: "Cannot export design in SUBMITTED status. Only DRAFT and APPROVED designs can be exported.",
      code: "PRINT_EXPORT_ERROR",
    }),
  )
  try {
    const result = await requestPrintPdfExport("d1")
    assert.equal(result.kind, "failed")
    if (result.kind !== "failed") return
    assert.equal(result.status, 400)
    assert.equal(result.code, "PRINT_EXPORT_ERROR")
    assert.match(result.message, /SUBMITTED/)
  } finally {
    stub.restore()
  }
})

test("network failure (backend not running): unavailable state, not a server error", async () => {
  const stub = stubFetch(async () => {
    throw new TypeError("fetch failed")
  })
  try {
    const result = await requestPrintPdfExport("d1")
    assert.equal(result.kind, "unavailable")
  } finally {
    stub.restore()
  }
})

test("unreadable response (proxy/HTML error page): unavailable state", async () => {
  const stub = stubFetch(async () => ({
    ok: false,
    status: 502,
    json: async () => {
      throw new SyntaxError("Unexpected token < in JSON")
    },
  }))
  try {
    const result = await requestPrintPdfExport("d1")
    assert.equal(result.kind, "unavailable")
  } finally {
    stub.restore()
  }
})

test("resolver: a design id already in the store is used without any session lookup", async () => {
  let lookups = 0
  const resolved = await resolvePrintPdfDesignId(
    { designId: "d-direct", sessionId: "s-1" },
    async () => {
      lookups += 1
      return { data: { designId: "d-other" } }
    },
  )
  assert.deepEqual(resolved, { kind: "ready", designId: "d-direct" })
  assert.equal(lookups, 0)
})

test("resolver: a session id resolves to the saved design's id through the session read", async () => {
  const resolved = await resolvePrintPdfDesignId({ designId: undefined, sessionId: "s-9" }, async (sid) => {
    assert.equal(sid, "s-9")
    return { data: { designId: "d-from-session" } }
  })
  assert.deepEqual(resolved, { kind: "ready", designId: "d-from-session" })
})

test("resolver: no design id and no session id is the honest no-server-id state", async () => {
  let lookups = 0
  const resolved = await resolvePrintPdfDesignId({ designId: undefined, sessionId: null }, async () => {
    lookups += 1
    return { data: { designId: "d-x" } }
  })
  assert.deepEqual(resolved, { kind: "no-server-id" })
  assert.equal(lookups, 0)
})

test("resolver: a session whose record carries no design id is the no-server-id state", async () => {
  const resolved = await resolvePrintPdfDesignId({ designId: undefined, sessionId: "s-2" }, async () => ({
    data: {},
  }))
  assert.deepEqual(resolved, { kind: "no-server-id" })
})

test("resolver: a failed session read (backend down) is the unavailable state", async () => {
  const resolved = await resolvePrintPdfDesignId({ designId: undefined, sessionId: "s-3" }, async () => {
    throw new Error("fetch failed")
  })
  assert.deepEqual(resolved, { kind: "unavailable" })
})

test("wiring (source pin): the export dialog renders the print-PDF section next to the existing exports", () => {
  const dialog = readFileSync(new URL("../components/editor/export/ExportDialog.tsx", import.meta.url), "utf8")
  assert.match(dialog, /PrintPdfExport/)
  assert.match(dialog, /<PrintPdfExport\s*\/>/)
})

test("wiring (source pin): the section calls the real service and ships the distinct state markers", () => {
  const section = readFileSync(
    new URL("../components/editor/export/PrintPdfExport.tsx", import.meta.url),
    "utf8",
  )
  assert.match(section, /requestPrintPdfExport/)
  assert.match(section, /resolvePrintPdfDesignId/)
  assert.match(section, /data-print-pdf-generate/)
  for (const state of ["working", "success", "blocked", "failed", "unavailable", "no-server-id"]) {
    assert.match(section, new RegExp(`data-print-pdf-state|"${state}"`), `state ${state} present`)
  }
})
