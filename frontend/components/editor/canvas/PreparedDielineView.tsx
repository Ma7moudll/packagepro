"use client"

// PreparedDielineView — T226m. The editor dieline surface for a
// batch-1 PREPARED product while the preparation gate
// (lib/editor/batch1-prep.ts, default OFF) is on in a review
// build. It renders the product's EXISTING draft library
// dieline (lib/dieline-gen/library.ts) at the library entry's
// recorded catalogue-default dimensions — the same SVG the
// product page's draft panel shows — under the product's own
// existing "Draft dieline" label (the label the preview
// surfaces already use for library output; no new copy).
//
// Honesty bounds, by construction:
//  - The product is still catalogue-deferred; this view exists
//    only behind the gate and changes no catalogue data.
//  - The library output is a PROPOSED-value draft (see the
//    library header), never a production dieline: the draft
//    label stays on screen, and the print path is untouched
//    (it stays fail-closed — no M8 blueprint exists).
//  - Display only: no layers or artwork are painted on this
//    net, and nothing here feeds an export.
//  - A generation failure renders the deferred placeholder
//    (fail-closed — no substitute geometry), exactly the
//    surface DielineCanvas shows with the gate off.

import { useMemo } from "react"
import { useLanguage } from "@/providers/language-provider"
import { generateCatalogueDieline } from "@/lib/dieline-gen/library"
import { renderDielineSvg } from "@/lib/dieline-gen/index"
import { previewLabelText } from "@/lib/preview/product-preview"
import { DeferredDielinePlaceholder } from "@/components/editor/canvas/DeferredDielinePlaceholder"

interface PreparedDielineViewProps {
  /** Catalogue product id of a batch-1 prepared product. */
  productId: string
  /** The catalogue's recorded deferral reason (placeholder fallback). */
  reason?: string
}

export function PreparedDielineView({ productId, reason }: PreparedDielineViewProps) {
  const { language } = useLanguage()
  const svg = useMemo(() => {
    try {
      return renderDielineSvg(generateCatalogueDieline(productId))
    } catch {
      return null
    }
  }, [productId])

  if (!svg) return <DeferredDielinePlaceholder reason={reason} />

  const draftLabel = previewLabelText("draftDieline", language)
  return (
    <div className="relative h-full bg-white" data-testid="prepared-dieline" data-dieline-state="draft">
      <div
        className="flex h-full w-full items-center justify-center overflow-hidden p-4 [&>svg]:h-full [&>svg]:w-full"
        role="img"
        aria-label={draftLabel}
        dangerouslySetInnerHTML={{ __html: svg }}
      />
      <span className="absolute left-3 top-3 inline-block rounded bg-slate-800 px-2 py-0.5 text-[10px] font-medium tracking-wide text-white uppercase">
        {draftLabel}
      </span>
    </div>
  )
}
