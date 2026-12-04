"use client"

// DielineCanvas — migrated dieline canvas (M8-D).
//
// Thin store-wiring wrapper around the pure canonical renderer DielineView.
// Geometry resolution happens ONCE upstream (PackhelpEditor) via resolveDieline
// and arrives here as a `resolution` prop — there is no component-level
// buildDieline / generateDieline in this module. When no canonical blueprint
// exists (resolution absent = no-blueprint), DielineView delegates to the
// frozen M7 compatibility surface (M7DielineFallback).

import { useEffect, useState } from "react"
import { useDesignStore } from "@/lib/editor/state/store"
import { generateTextureFromLayers } from "@/lib/editor/services/texture-generator"
import { DielineView } from "@/components/editor/canvas/DielineView"
import { DeferredDielinePlaceholder } from "@/components/editor/canvas/DeferredDielinePlaceholder"
import { PreparedDielineView } from "@/components/editor/canvas/PreparedDielineView"
import { batch1PreparedProductBySlug } from "@/lib/editor/batch1-prep"
import { batch2PreparedProductBySlug } from "@/lib/editor/batch2-prep"
import { DielineWorkflowPanel } from "@/components/editor/canvas/DielineWorkflowPanel"
import type { DielineResolution } from "@/lib/editor/geometry/resolve-dieline"

interface DielineCanvasProps {
  resolution?: DielineResolution
}

export function DielineCanvas({ resolution }: DielineCanvasProps) {
  const canvas = useDesignStore((s) => s.canvas)
  const selectedFace = useDesignStore((s) => s.ui.selectedFace)
  const setSelectedFace = useDesignStore((s) => s.setSelectedFace)
  const product = useDesignStore((s) => s.product)
  const layers = useDesignStore((s) => s.layers)
  const model = useDesignStore((s) => s.model)

  // Display-only artwork per face (outside and inside), rendered from the same layers the
  // 3D preview uses. Transparent where nothing is drawn. It is never part of
  // the SVG export and never changes the canonical geometry.
  const [artworkFrame, setArtworkFrame] = useState<{model:typeof model;layers:typeof layers;textures:Record<string,string>}|null>(null)
  // Withhold artwork when the resolved geometry was built from other
  // dimensions than the artwork's (stale resolution): scale would be wrong.
  const geomDims = resolution?.ok ? resolution.geometry.dims : undefined
  const dimsMatch = !!geomDims &&
    Math.abs(geomDims.length - model.dimensions.length) < 0.01 &&
    Math.abs(geomDims.width - model.dimensions.width) < 0.01 &&
    Math.abs(geomDims.height - model.dimensions.height) < 0.01
  useEffect(() => {
    if (product?.support === "deferred" || !dimsMatch) { setArtworkFrame(null); return }
    let cancelled = false
    const timer = setTimeout(() => {
      generateTextureFromLayers(layers, model, { scale: 2 })
        .then((textures) => {
          if (cancelled) return
          setArtworkFrame({model,layers,textures})
        })
        .catch(() => { if (!cancelled) setArtworkFrame(null) })
    }, 150)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [layers, model, product?.support, dimsMatch])

  // Never paint an old image on a newly resolved or resized panel while the
  // asynchronous texture pass catches up.
  const faceArtwork = dimsMatch && artworkFrame?.model === model && artworkFrame.layers === layers
    ? artworkFrame.textures : undefined

  // M8-J (spec §14): deferred products never render a net — not the canonical
  // DielineView, and not the frozen M7 generic fallback. Show the deferral
  // placeholder instead (fake geometry is never shipped).
  //
  // Q6: the dieline workflow strip (template download / external design /
  // ready-design upload state) renders above whichever surface this
  // canvas resolves to — it is the one entry the three dieline states
  // share. It consumes the resolution prop as-is; geometry still
  // resolves exactly once, upstream in PackhelpEditor.
  // T226m: with the batch-1 preparation gate ON (default off), a
  // prepared product's deferred surface is its draft library
  // dieline (PreparedDielineView, draft-labelled). The resolver
  // returns undefined with the gate off, for non-batch products,
  // and for unknown slugs — in all those cases the placeholder
  // below renders exactly as before. The artwork withholding
  // above is untouched: no artwork is painted on the prepared
  // net either (the prepared view is display-only).
  // T227m: the batch-2 resolver is consulted on the same terms
  // under its own separate gate (default off); the two sets are
  // disjoint, so the order of consultation cannot cross-prepare
  // a product.
  const preparedProduct =
    product?.support === "deferred"
      ? batch1PreparedProductBySlug(product?.slug) ?? batch2PreparedProductBySlug(product?.slug)
      : undefined

  const surface =
    product?.support === "deferred" ? (
      preparedProduct ? (
        <PreparedDielineView productId={preparedProduct.id} reason={product.supportReason} />
      ) : (
        <DeferredDielinePlaceholder reason={product.supportReason} />
      )
    ) : (
      <DielineView
        resolution={resolution}
        backgroundColor={canvas.backgroundColor}
        faceArtwork={faceArtwork}
        artworkDimensionsUnavailable={!dimsMatch && layers.some(layer=>layer.visible)}
        selectedFace={selectedFace}
        onSelectFace={setSelectedFace}
      />
    )

  return (
    <div className="flex flex-col h-full">
      <DielineWorkflowPanel resolution={resolution} />
      <div className="flex-1 min-h-0">{surface}</div>
    </div>
  )
}