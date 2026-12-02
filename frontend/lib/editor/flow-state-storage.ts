// Batch T74 S4 — sign-in-wall state preservation for the simple
// flow (design: T68 §2/S4). When a signed-out customer hits Add
// to Cart, the flow saves its configuration here before the
// redirect to /login, and restores it on return.
//
// Store: sessionStorage — per-tab (two tabs never clobber each
// other), and it dies with the tab, which bounds the lifetime
// even before the TTL below. One key, versioned envelope:
//   { version: 1, savedAt, state: { productId, dimensions,
//     quantity, materialCode, printSide, artworkNote, templateId } }
// Only the configuration is ever written — the FlowState carries
// no price (prices live in the quote machine and are re-quoted
// after restore), and no token or personal data is added.
//
// loadFlowState is ONE-SHOT (it clears as it reads, so a stale
// entry can never resurrect on a later visit) and distrustful:
// unparseable, malformed, expired or foreign-version entries
// are dropped (cleared) and reported as "nothing saved".

import type { FlowState } from "./simple-flow.ts"

export const FLOW_STATE_KEY = "packagepro.simple-flow.v1"
export const FLOW_STATE_VERSION = 1
export const FLOW_STATE_TTL_MS = 30 * 60 * 1000 // 30 minutes

export interface FlowStateStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface SavedFlowState {
  productId: string
  dimensions: { length: number; width: number; height: number }
  quantity: number
  materialCode: string
  printSide: "outside" | "both"
  artworkNote: string
  templateId?: string
}

function defaultStorage(): FlowStateStorage | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null
  } catch {
    return null // storage can throw (private mode quotas); saving is best-effort
  }
}

export function saveFlowState(
  state: FlowState,
  storage: FlowStateStorage | null = defaultStorage(),
  now: number = Date.now(),
): void {
  if (!storage) return
  const saved: SavedFlowState = {
    productId: state.productId,
    dimensions: { ...state.dimensions },
    quantity: state.quantity,
    materialCode: state.materialCode,
    printSide: state.printSide,
    artworkNote: state.artworkNote,
    templateId: state.templateId,
  }
  try {
    storage.setItem(
      FLOW_STATE_KEY,
      JSON.stringify({ version: FLOW_STATE_VERSION, savedAt: now, state: saved }),
    )
  } catch {
    // best-effort: a failed save loses the convenience, never the flow
  }
}

function isSavedFlowState(value: unknown): value is SavedFlowState {
  if (typeof value !== "object" || value === null) return false
  const s = value as Record<string, unknown>
  const d = s.dimensions as Record<string, unknown> | null
  return (
    typeof s.productId === "string" &&
    typeof d === "object" &&
    d !== null &&
    typeof d.length === "number" &&
    typeof d.width === "number" &&
    typeof d.height === "number" &&
    typeof s.quantity === "number" &&
    typeof s.materialCode === "string" &&
    (s.printSide === "outside" || s.printSide === "both") &&
    typeof s.artworkNote === "string" &&
    (s.templateId === undefined || typeof s.templateId === "string")
  )
}

export function loadFlowState(
  storage: FlowStateStorage | null = defaultStorage(),
  now: number = Date.now(),
): SavedFlowState | null {
  if (!storage) return null
  let raw: string | null = null
  try {
    raw = storage.getItem(FLOW_STATE_KEY)
  } catch {
    return null
  }
  if (!raw) return null
  // One-shot + distrustful: whatever happens next, the entry goes.
  try {
    storage.removeItem(FLOW_STATE_KEY)
  } catch {
    // ignore
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof parsed !== "object" || parsed === null) return null
  const envelope = parsed as { version?: unknown; savedAt?: unknown; state?: unknown }
  if (envelope.version !== FLOW_STATE_VERSION) return null
  if (typeof envelope.savedAt !== "number" || now - envelope.savedAt > FLOW_STATE_TTL_MS) return null
  if (!isSavedFlowState(envelope.state)) return null
  return envelope.state
}

export function clearFlowState(storage: FlowStateStorage | null = defaultStorage()): void {
  if (!storage) return
  try {
    storage.removeItem(FLOW_STATE_KEY)
  } catch {
    // ignore
  }
}
