// T203m — the editor's caller for the backend's print-ready PDF
// endpoint: POST /designs/:id/export/print-pdf
// (backend/src/modules/designs/design.routes.ts:72).
//
// The endpoint has existed with a real contract and zero frontend
// callers. This module is that caller. The contract, as the
// backend implements it (design.routes.ts:72-85 and the backend's
// design-print-pdf-export.test.ts):
//
//   request   strict JSON body { bleedMm?: number (0..10),
//             cropMarks?: boolean } — unknown keys are rejected,
//             so the body builder below sends only defined keys.
//   200       { success:true, data:{ filename, pdfBase64, report,
//             reportText } }
//   422       { success:false, error:<server sentence>,
//             code:"EXPORT_BLOCKED_DIELINE_PENDING" }
//   other     { success:false, error:<server sentence>,
//             code:<CODE>, details? } — 400 for lifecycle/artwork
//             blocks, 401 unauthenticated, 404 unknown design.
//
// Why this module does not go through lib/api/client's apiPost:
// that client's error mapping (T93) reads the envelope's `error`
// field as the machine code, but THIS route (like the
// artwork-review routes) puts the human sentence in `error` and
// the machine code in `code`. Routing through apiPost would drop
// EXPORT_BLOCKED_DIELINE_PENDING before the UI could show it. The
// module therefore reads this endpoint's envelope directly, while
// reusing the client's API_BASE and the same localStorage token
// the client uses. Every outcome is a discriminated result — the
// caller never has to guess, and no state is ever faked: a 200
// whose bytes do not start with %PDF- is a failure, not a
// download, and a transport failure is "unavailable", never a
// server error and never a success.

import { API_BASE } from "../../api/client.ts"

export interface PrintPdfOptions {
  bleedMm?: number
  cropMarks?: boolean
}

export interface PrintPdfSuccess {
  kind: "success"
  filename: string
  pdfBase64: string
  report: unknown
  reportText: string
}

export type PrintPdfResult =
  | PrintPdfSuccess
  | { kind: "blocked"; status: number; code: string; message: string }
  | { kind: "failed"; status: number; code: string | null; message: string }
  | { kind: "unavailable"; message: string }

export type PrintPdfTarget =
  | { kind: "ready"; designId: string }
  | { kind: "no-server-id" }
  | { kind: "unavailable" }

export function printPdfExportPath(designId: string): string {
  return `/designs/${encodeURIComponent(designId)}/export/print-pdf`
}

/** The strict request body: only the contract's keys, only when defined. */
export function buildPrintPdfBody(options?: PrintPdfOptions | Record<string, unknown>): Record<string, unknown> {
  const body: Record<string, unknown> = {}
  if (options && typeof options.bleedMm === "number") body.bleedMm = options.bleedMm
  if (options && typeof options.cropMarks === "boolean") body.cropMarks = options.cropMarks
  return body
}

export function pdfBytesFromBase64(pdfBase64: string): Uint8Array {
  const binary = atob(pdfBase64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function accessToken(): string | null {
  try {
    if (typeof localStorage !== "undefined") return localStorage.getItem("accessToken")
  } catch {
    /* no storage — the request goes out unauthenticated and the
       server's 401 is surfaced as the failed state. */
  }
  return null
}

function classify(status: number, json: unknown): PrintPdfResult {
  const envelope = (json ?? {}) as {
    success?: unknown
    data?: { filename?: unknown; pdfBase64?: unknown; report?: unknown; reportText?: unknown }
    error?: unknown
    code?: unknown
  }
  if (status >= 200 && status < 300 && envelope.success === true && envelope.data) {
    const { filename, pdfBase64, report, reportText } = envelope.data
    if (typeof filename === "string" && typeof pdfBase64 === "string") {
      try {
        const bytes = pdfBytesFromBase64(pdfBase64)
        const magic = Buffer.from(bytes.subarray(0, 5)).toString("latin1")
        if (magic === "%PDF-") {
          return {
            kind: "success",
            filename,
            pdfBase64,
            report: report ?? null,
            reportText: typeof reportText === "string" ? reportText : "",
          }
        }
      } catch {
        /* fall through to the failure below */
      }
      return {
        kind: "failed",
        status,
        code: null,
        message: "The server answered success but the returned file is not a PDF, so nothing was downloaded.",
      }
    }
    return {
      kind: "failed",
      status,
      code: null,
      message: "The server answered success without a file, so nothing was downloaded.",
    }
  }
  const code = typeof envelope.code === "string" ? envelope.code : null
  const message =
    typeof envelope.error === "string"
      ? envelope.error
      : `The server refused the request (HTTP ${status}).`
  if (status === 422) {
    return { kind: "blocked", status, code: code ?? "EXPORT_BLOCKED", message }
  }
  return { kind: "failed", status, code, message }
}

export async function requestPrintPdfExport(
  designId: string,
  options?: PrintPdfOptions,
): Promise<PrintPdfResult> {
  let response: Response
  try {
    const headers: Record<string, string> = { "Content-Type": "application/json" }
    const token = accessToken()
    if (token) headers.Authorization = `Bearer ${token}`
    response = await fetch(`${API_BASE}${printPdfExportPath(designId)}`, {
      method: "POST",
      headers,
      body: JSON.stringify(buildPrintPdfBody(options)),
    })
  } catch {
    return {
      kind: "unavailable",
      message: "The print service could not be reached (the server is not responding).",
    }
  }
  let json: unknown
  try {
    json = await response.json()
  } catch {
    return {
      kind: "unavailable",
      message: "The print service did not return a readable answer.",
    }
  }
  return classify(response.status, json)
}

/**
 * Which saved design would the export run against? The endpoint
 * addresses a Design row by id; the editor's identity is its
 * cloud session, whose record carries the design id (backend
 * getSession returns { designId, designData, … }). Resolution is
 * read-only: it never creates a session and never saves — when
 * the design has no server identity the honest answer is
 * "no-server-id" and the UI says to save first.
 */
export async function resolvePrintPdfDesignId(
  identity: { designId?: string | null; sessionId?: string | null },
  getSession: (sessionId: string) => Promise<unknown>,
): Promise<PrintPdfTarget> {
  if (identity.designId) return { kind: "ready", designId: identity.designId }
  if (!identity.sessionId) return { kind: "no-server-id" }
  let session: unknown
  try {
    session = await getSession(identity.sessionId)
  } catch {
    return { kind: "unavailable" }
  }
  const data = (session as { data?: { designId?: unknown } | null })?.data ?? (session as { designId?: unknown })
  const designId = (data as { designId?: unknown })?.designId
  if (typeof designId === "string" && designId) return { kind: "ready", designId }
  return { kind: "no-server-id" }
}

/** Browser download of a successful result, under the server's own filename. */
export function downloadPrintPdf(result: PrintPdfSuccess): void {
  const bytes = pdfBytesFromBase64(result.pdfBase64)
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "application/pdf" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = result.filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
