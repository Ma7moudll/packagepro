// Batch T71 S2 — React wrapper for the flow-quote machine
// (lib/editor/flow-quote-machine.ts). Debounces configuration
// changes by 400 ms and (re)requests whenever the summary step is
// active and the configuration changes. Inactive = the machine is
// never asked, so no quote call happens on any other step.

import { useEffect, useMemo, useRef, useState } from "react"
import { catalogApi } from "@/lib/api/catalog"
import {
  createFlowQuoteMachine,
  type FlowQuoteStatus,
} from "@/lib/editor/flow-quote-machine"
import type { FlowState } from "@/lib/editor/simple-flow"

export function useFlowQuote(state: FlowState, active: boolean): { quote: FlowQuoteStatus; retry: () => void } {
  const machine = useMemo(
    () =>
      createFlowQuoteMachine({
        quote: async (slug, body) => {
          const response = await catalogApi.quote(slug, body)
          if (!response.success || !response.data) {
            throw new Error(response.message ?? "Price unavailable")
          }
          return response.data
        },
      }),
    [],
  )
  const [, setTick] = useState(0)
  useEffect(() => machine.subscribe(() => setTick((t) => t + 1)), [machine])

  const key = useMemo(
    () =>
      JSON.stringify([
        state.productId,
        state.dimensions,
        state.materialCode,
        state.printSide,
        state.quantity,
      ]),
    [state],
  )
  const stateRef = useRef(state)
  stateRef.current = state

  useEffect(() => {
    if (!active) return
    const timer = setTimeout(() => {
      void machine.request(stateRef.current, stateRef.current.quantity)
    }, 400)
    return () => clearTimeout(timer)
    // `key` is the configuration fingerprint; `state` itself is read
    // through the ref at fire time so the newest values are quoted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, key, machine])

  return {
    quote: machine.state(),
    retry: () => void machine.request(stateRef.current, stateRef.current.quantity),
  }
}
