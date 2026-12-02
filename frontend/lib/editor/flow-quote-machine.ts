// Batch T71 S2 — the simple-flow summary's live-price machine
// (design: T68 §2/S2). Framework-free on purpose: the React hook
// (hooks/useFlowQuote.ts) is a thin wrapper, and this module is
// unit-testable as-is. The request is built by the S0 mapper
// (simple-flow-quote.ts); the quote function is injected (the
// component passes catalogApi.quote).
//
// States: idle → loading → priced | quote | error(kind).
//  - quote-required products never reach the network: the mapper
//    refuses them (FlowQuoteRequired) and the machine lands in
//    `quote`; a server QUOTE_REQUIRED answer maps to `quote` too.
//  - Server validation errors map to named kinds so the summary
//    can say what is wrong: belowMoq / outOfRange; anything else
//    is `unavailable` (never a guessed or stale number).
//  - A non-EGP quote is treated as unavailable, never displayed
//    (the preset bridge's rule, preset-catalog-quote.ts).
//  - Stale guard: every request takes a sequence number; only the
//    newest request may publish its result.
//  - A disabled machine (the summary is not the active step)
//    never calls and stays idle.

import type { CatalogQuote, CatalogQuoteRequest } from "../../../shared/types/index.ts"
import { buildFlowQuoteRequest, FlowQuoteRequired } from "./simple-flow-quote.ts"
import type { FlowState } from "./simple-flow.ts"

export type FlowQuoteErrorKind = "belowMoq" | "outOfRange" | "unavailable"

export type FlowQuoteStatus =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "priced"; quote: CatalogQuote }
  | { status: "quote" }
  | { status: "error"; kind: FlowQuoteErrorKind }

export interface FlowQuoteMachine {
  state(): FlowQuoteStatus
  request(state: FlowState, quantity: number): Promise<void>
  subscribe(listener: () => void): () => void
}

export function createFlowQuoteMachine(deps: {
  quote: (slug: string, body: CatalogQuoteRequest) => Promise<CatalogQuote>
  enabled?: boolean
}): FlowQuoteMachine {
  const enabled = deps.enabled ?? true
  let current: FlowQuoteStatus = { status: "idle" }
  let sequence = 0
  const listeners = new Set<() => void>()
  const publish = (next: FlowQuoteStatus) => {
    current = next
    for (const listener of listeners) listener()
  }

  async function request(state: FlowState, quantity: number): Promise<void> {
    if (!enabled) return
    const mine = ++sequence
    let built
    try {
      built = buildFlowQuoteRequest(state, quantity)
    } catch (error) {
      if (error instanceof FlowQuoteRequired) {
        publish({ status: "quote" })
        return
      }
      publish({ status: "error", kind: "unavailable" })
      return
    }
    publish({ status: "loading" })
    try {
      const quote = await deps.quote(built.slug, built.body)
      if (mine !== sequence) return // a newer request owns the summary now
      if (quote.material.currency !== "EGP") {
        publish({ status: "error", kind: "unavailable" })
        return
      }
      publish({ status: "priced", quote })
    } catch (error) {
      if (mine !== sequence) return
      const message = error instanceof Error ? error.message : ""
      // T102+T111: classify from the envelope's `reason` when
      // the client carried one (ApiClientError.reason) — the
      // display message is localised and mapped, so text
      // matching on it is unreliable. Without a reason (an
      // older backend), fall back to matching the ORIGINAL
      // server sentence on .serverMessage, then the message
      // itself, exactly as this machine always did.
      const reason = (error as { reason?: unknown } | null)?.reason
      const serverMessage = (error as { serverMessage?: unknown } | null)?.serverMessage
      const fallbackText = typeof serverMessage === "string" ? serverMessage : message
      // The display `message` is a translated sentence and is never matched. The structured reason is
      // authoritative; the fixed "QUOTE_REQUIRED:" prefix of ApiClientError.serverMessage (the backend's own
      // sentence) covers an older backend. A plain Error's message is never a quote signal.
      if (reason === "QUOTE_REQUIRED" || (typeof serverMessage === "string" && serverMessage.startsWith("QUOTE_REQUIRED:"))) publish({ status: "quote" })
      else if (reason === "MOQ_NOT_MET" || /Minimum order quantity/.test(fallbackText)) publish({ status: "error", kind: "belowMoq" })
      else if (reason === "DIMENSIONS_OUT_OF_RANGE" || /Dimensions outside the allowed range/.test(fallbackText)) publish({ status: "error", kind: "outOfRange" })
      else publish({ status: "error", kind: "unavailable" })
    }
  }

  return {
    state: () => current,
    request,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
