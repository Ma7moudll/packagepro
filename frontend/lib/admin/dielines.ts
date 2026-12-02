/** Admin dieline management: pure helpers (executed by tests). No file is parsed here; the server validates. */
export const DIELINE_PRODUCTS = ["mailer_box", "shipping_box", "pizza_box", "folding_carton", "rigid_box"] as const
export const FACE_IDS = ["top", "bottom", "front", "back", "left", "right"] as const
export const PANEL_KINDS = ["lid", "wall", "side", "bottom", "flap"] as const
export const ROTATIONS = [0, 90, 180, 270] as const
export const MIRRORS = ["none", "horizontal", "vertical"] as const

export interface PanelEntry {
  faceId: (typeof FACE_IDS)[number]
  kind: (typeof PANEL_KINDS)[number]
  rotation: (typeof ROTATIONS)[number]
  mirror: (typeof MIRRORS)[number]
  x: number
  y: number
  w: number
  h: number
}
export interface DielineView {
  productType: string
  hasDieline: boolean
  status: "DIELINE_PENDING" | "READY"
  fileName: string | null
  format: string | null
  byteSize: number | null
  widthMm: number | null
  heightMm: number | null
  validation: { ok: boolean; errors: Array<{ code: string; message: string }>; warnings: string[]; vectorShapes: number; rasterImages: number } | null
  panels: PanelEntry[]
  mapComplete: boolean
  mapConfirmed: boolean
  exportGate: { export: "locked"; reason: string } | { export: "unlocked_for_uploaded_dieline" }
}

/** One editable row per face. Numbers are kept as strings so an empty box stays empty. */
export interface PanelRow { faceId: PanelEntry["faceId"]; used: boolean; kind: string; rotation: string; mirror: string; x: string; y: string; w: string; h: string }

export function emptyRows(): PanelRow[] {
  return FACE_IDS.map((faceId) => ({ faceId, used: false, kind: "", rotation: "0", mirror: "none", x: "", y: "", w: "", h: "" }))
}

export function rowsFromPanels(panels: PanelEntry[]): PanelRow[] {
  return emptyRows().map((r) => {
    const p = panels.find((q) => q.faceId === r.faceId)
    return p ? { faceId: r.faceId, used: true, kind: p.kind, rotation: String(p.rotation), mirror: p.mirror, x: String(p.x), y: String(p.y), w: String(p.w), h: String(p.h) } : r
  })
}

export type PayloadResult = { ok: true; panels: unknown[] } | { ok: false; error: string }

/** Rows that are not switched on are left out. A switched-on row must be filled in; nothing is guessed. */
export function payloadFromRows(rows: PanelRow[]): PayloadResult {
  const panels: unknown[] = []
  for (const r of rows) {
    if (!r.used) continue
    const nums = [r.x, r.y, r.w, r.h]
    if (r.kind === "" || nums.some((v) => v.trim() === "" || !Number.isFinite(Number(v)))) {
      return { ok: false, error: `${r.faceId}: choose the panel type and fill x, y, width and height (mm)` }
    }
    panels.push({ faceId: r.faceId, kind: r.kind, rotation: Number(r.rotation), mirror: r.mirror, x: Number(r.x), y: Number(r.y), w: Number(r.w), h: Number(r.h) })
  }
  return { ok: true, panels }
}

/** Confirm is offered only for a saved, complete map with a valid file (the server re-checks all of it). */
export function canConfirm(view: DielineView | null, dirty: boolean): boolean {
  return !!view && view.hasDieline && !!view.validation?.ok && view.mapComplete && !view.mapConfirmed && !dirty
}

export function statusLabel(view: DielineView, lang: "en" | "ar"): string {
  const t = (en: string, ar: string) => (lang === "ar" ? ar : en)
  if (!view.hasDieline) return t("No dieline", "لا يوجد dieline")
  if (view.status === "READY") return t("Ready (map confirmed)", "جاهز (الخريطة مؤكدة)")
  return t("dieline_pending", "dieline_pending")
}

export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onerror = () => reject(new Error("The file could not be read"))
    fr.onload = () => {
      const s = String(fr.result)
      resolve(s.slice(s.indexOf(",") + 1))
    }
    fr.readAsDataURL(file)
  })
}

/** The shared client turns 400s into generic text; the reason is on serverMessage. Admin pages may show it. */
export function dielineErrorText(err: unknown): string {
  const server = (err as { serverMessage?: unknown } | null)?.serverMessage
  if (typeof server === "string" && server.trim() !== "") return server
  return err instanceof Error ? err.message : String(err)
}
