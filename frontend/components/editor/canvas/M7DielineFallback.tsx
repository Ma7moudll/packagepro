"use client"

// M7DielineFallback — FROZEN M7 compatibility path for blueprint-absent products.
//
// M8-D: DielineCanvas (the migrated dieline UI) renders through this legacy
// delegate whenever the store has NO canonical `DielineBlueprint` (product.dieline).
// It is preserved VERBATIM from the M7 generator-based surface so non-blueprint
// products (SKU mailer flows, `custom-shipping-box`, etc.) keep the exact M7
// rendering they shipped with. It is the ONLY living consumer of
// `generateDieline`; the `0.5` display scale and px geometry it computes live
// exclusively here, never in the canonical M8-D path (DielineView/DielineCanvas).
//
// M7 exceptions (each user-approved in principle, each behind a flag that
// defaults off, output byte-identical to the reference with the flag off):
//   1. batch T29: polygon faces (NEXT_PUBLIC_DIELINE_GEN_POLYGON_FACES)
//   2. series step 25 (batch T30): board thickness (NEXT_PUBLIC_DIELINE_THICKNESS)
//   3. series step 19 (batch T23), flagged by series step 44: the size-warning
//      banner (NEXT_PUBLIC_DIELINE_SIZE_WARNING)
//
// Batch T23 (series step 19), flag-gated by series step 44: one line renders
// the dieline's sizeWarning as an alert banner under the canvas, so a rejected
// size is visible instead of silently replaced. With the flag off (default,
// and when the setting is absent) no banner renders. The warning text itself
// is produced by the generator path (dieline-generator / dieline-gen-bridge),
// not here; this file only displays it.
//
// Batch T29 exception, flag-gated: when the batch T28 polygon flag
// (NEXT_PUBLIC_DIELINE_GEN_POLYGON_FACES) is on, faces that carry polygon
// points are drawn as polygons in their per-kind colours, on the canvas
// and in the SVG export, via lib/editor/utils/dieline-face-render.ts.
// With the flag off, rendering and export output are byte-identical to
// the pre-T29 surface (pinned by a golden hash in the T29 tests).
//
// Batch T30 exception, flag-gated: the model's entered board thickness
// (model.thickness) is passed to generateDieline. The bridge honours it
// only when NEXT_PUBLIC_DIELINE_THICKNESS is on (default off); with the
// flag off the generated config is exactly the pre-T30 one.
//
// Q1 exception (Packhelp-parity queue item 1, not flag-gated — it
// mirrors the canonical view's always-on artwork preview): the design's
// per-face artwork, rendered from the store layers by the same texture
// generator the 3D preview and the canonical dieline view use, is
// painted on the net rects whose correspondence the codebase
// establishes (assignNetArtwork in lib/editor/utils/dieline-artwork.ts:
// generator face id AND rect dimensions agree with the printed face
// size). Faces whose layout correspondence is not established are
// withheld and named in a visible notice. Display-only: the SVG export
// below is byte-identical to before (it never receives the artwork),
// and with no artwork in the design the rendering is unchanged.

import { useMemo, useRef, useEffect, useState } from "react"
import { useDesignStore } from "@/lib/editor/state/store"
import { unsupportedSheetArtwork, unsupportedArtworkOutputMessage } from "@/lib/editor/print-coverage"
import { useLanguage } from "@/providers/language-provider"
import { generateDieline, DielineConfig, DielineFace } from "@/lib/editor/utils/dieline-generator"
import { generateTextureFromLayers } from "@/lib/editor/services/texture-generator"
import { assignNetArtwork } from "@/lib/editor/utils/dieline-artwork"
import { dielineGenPolygonFacesEnabled } from "@/lib/editor/utils/dieline-gen-bridge"
import { faceClipPath, faceFillColor, generateDielineSVG } from "@/lib/editor/utils/dieline-face-render"
import { dielineSizeWarningBannerText } from "@/lib/editor/dieline-size-warning-flags"
import { Button } from "@/components/ui/button"
import { Download, ZoomIn, ZoomOut, Move } from "lucide-react"

export function M7DielineFallback() {
  const { language } = useLanguage()
  const model = useDesignStore((s) => s.model)
  const layers = useDesignStore((s) => s.layers)
  const canvas = useDesignStore((s) => s.canvas)
  const selectedFace = useDesignStore((s) => s.ui.selectedFace)
  const setSelectedFace = useDesignStore((s) => s.setSelectedFace)

  const containerRef = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [isPanning, setIsPanning] = useState(false)
  const [lastPanPoint, setLastPanPoint] = useState({ x: 0, y: 0 })

  // Generate dieline configuration
  const dieline = useMemo<DielineConfig>(() => {
    return generateDieline(model.type, model.dimensions, model.thickness)
  }, [model.type, model.dimensions, model.thickness])

  // Q1: display-only artwork per face, rendered from the same store
  // layers and the same texture generator the 3D preview and the
  // canonical dieline view use — the frame pattern mirrors
  // DielineCanvas: a debounced async pass, and a frame is only painted
  // while its (model, layers) identity still matches the store, so an
  // edit or a dimension change never leaves a stale image on the net.
  const [artworkFrame, setArtworkFrame] = useState<{ model: typeof model; layers: typeof layers; textures: Record<string, string> } | null>(null)
  useEffect(() => {
    let cancelled = false
    const timer = setTimeout(() => {
      generateTextureFromLayers(layers, model, { scale: 2 })
        .then((textures) => {
          if (cancelled) return
          setArtworkFrame({ model, layers, textures })
        })
        .catch(() => { if (!cancelled) setArtworkFrame(null) })
    }, 150)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [layers, model])
  const faceArtwork = artworkFrame?.model === model && artworkFrame.layers === layers
    ? artworkFrame.textures : undefined
  const netArtwork = useMemo(
    () => assignNetArtwork(dieline, faceArtwork, model.dimensions),
    [dieline, faceArtwork, model.dimensions],
  )

  // Batch T29: polygon rendering follows the batch T28 flag.
  const polygonFaces = dielineGenPolygonFacesEnabled()

  // Center the view on load
  useEffect(() => {
    if (containerRef.current) {
      const containerWidth = containerRef.current.clientWidth
      const containerHeight = containerRef.current.clientHeight
      const scale = Math.min(
        (containerWidth - 100) / dieline.width,
        (containerHeight - 100) / dieline.height
      )
      setZoom(Math.min(scale, 1))
      setPan({
        x: (containerWidth - dieline.width * scale) / 2,
        y: (containerHeight - dieline.height * scale) / 2,
      })
    }
  }, [dieline])

  // Handle zoom
  const handleZoom = (delta: number) => {
    setZoom((prev) => Math.max(0.25, Math.min(2, prev + delta)))
  }

  // Handle pan
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button === 1 || e.ctrlKey) {
      setIsPanning(true)
      setLastPanPoint({ x: e.clientX, y: e.clientY })
    }
  }

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isPanning) {
      const dx = e.clientX - lastPanPoint.x
      const dy = e.clientY - lastPanPoint.y
      setPan((prev) => ({ x: prev.x + dx, y: prev.y + dy }))
      setLastPanPoint({ x: e.clientX, y: e.clientY })
    }
  }

  const handleMouseUp = () => {
    setIsPanning(false)
  }

  // Export as SVG
  const [outputNotice, setOutputNotice] = useState("")
  const handleExport = () => {
    const live = useDesignStore.getState()
    const unsupported = unsupportedSheetArtwork(live.model.faces, live.layers, live.model.type)
    if (unsupported) {
      setOutputNotice(`Export blocked: ${unsupportedArtworkOutputMessage(unsupported)}`)
      return
    }
    setOutputNotice("")
    const svg = generateDielineSVG(dieline, canvas.backgroundColor, polygonFaces)
    const blob = new Blob([svg], { type: "image/svg+xml" })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `dieline-${model.type}.svg`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex flex-col h-full bg-slate-100">
      {outputNotice && <p role="alert" className="text-xs text-red-600 p-2">{outputNotice}</p>}
      {dielineSizeWarningBannerText(dieline.sizeWarning) && <p role="alert" className="text-xs text-red-600 p-2">{dielineSizeWarningBannerText(dieline.sizeWarning)}</p>}
      {/* Toolbar */}
      <div className="flex items-center justify-between px-4 py-2 bg-white border-b">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-slate-700">
            {language === "ar" ? "عرض المخطط المسطح" : "Dieline View"}
          </span>
          <span className="text-xs text-slate-500">
            ({dieline.width.toFixed(0)} x {dieline.height.toFixed(0)} mm)
          </span>
          {netArtwork.withheld.length > 0 && (
            <span className="text-xs text-amber-700" data-artwork-withheld={netArtwork.withheld.join(",")}>
              {language === "ar"
                ? "معاينة التصميم غير متاحة للوحات التي لا يطابق تخطيطها الوجه المطبوع"
                : "Artwork preview unavailable for panels whose layout does not match the printed face"}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => handleZoom(-0.1)} aria-label={language === "ar" ? "تصغير" : "Zoom out"}>
            <ZoomOut className="h-4 w-4" />
          </Button>
          <span className="text-xs text-slate-600 w-12 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <Button variant="outline" size="sm" onClick={() => handleZoom(0.1)} aria-label={language === "ar" ? "تكبير" : "Zoom in"}>
            <ZoomIn className="h-4 w-4" />
          </Button>
          <div className="w-px h-6 bg-slate-200 mx-1" />
          <Button variant="outline" size="sm" onClick={handleExport}>
            <Download className="h-4 w-4 mr-1" />
            {language === "ar" ? "تصدير" : "Export SVG"}
          </Button>
        </div>
      </div>

      {netArtwork.byIndex.size > 0 && <p role="note" className="px-4 py-1 text-[11px] text-slate-600 bg-white border-b">
        {language === "ar" ? "معاينة على لوحات مستطيلة فقط، بدون هوامش طباعة أو قص حسب الشكل. ملف SVG يصدر خطوط التصنيع بدون التصميم." : "Rectangular-panel artwork preview only, without bleed or cut-shape masking. SVG exports geometry without artwork."}
      </p>}

      {/* Canvas */}
      <div
        ref={containerRef}
        className="flex-1 overflow-hidden cursor-grab active:cursor-grabbing"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={(e) => handleZoom(e.deltaY > 0 ? -0.05 : 0.05)}
      >
        <div
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: "top left",
            width: dieline.width,
            height: dieline.height,
            position: "relative",
          }}
        >
          {/* Background */}
          <div
            className="absolute inset-0 bg-white shadow-lg"
            style={{ width: dieline.width, height: dieline.height }}
          />

          {/* Faces */}
          {dieline.faces.map((face, index) => (
            <DielineFaceElement
              key={`${face.id}-${index}`}
              face={face}
              isSelected={face.id === selectedFace}
              onClick={() => !face.isFlap && setSelectedFace(face.id)}
              backgroundColor={canvas.backgroundColor}
              polygonOn={polygonFaces}
              artwork={netArtwork.byIndex.get(index)}
            />
          ))}

          {/* Fold Lines */}
          <svg
            className="absolute inset-0 pointer-events-none"
            width={dieline.width}
            height={dieline.height}
          >
            {dieline.foldLines.map((line, index) => (
              <line
                key={`fold-${index}`}
                x1={line.x1}
                y1={line.y1}
                x2={line.x2}
                y2={line.y2}
                stroke="#94a3b8"
                strokeWidth="1"
                strokeDasharray="4 2"
              />
            ))}
            {dieline.cutLines.map((line, index) => (
              <line
                key={`cut-${index}`}
                x1={line.x1}
                y1={line.y1}
                x2={line.x2}
                y2={line.y2}
                stroke="#1e293b"
                strokeWidth="1"
              />
            ))}
          </svg>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1 px-4 py-2 bg-white border-t">
        <div className="flex items-center gap-2">
          <div className="w-8 h-0.5 border-t-2 border-dashed border-slate-400" />
          <span className="text-xs text-slate-600">
            {language === "ar" ? "خط الطي" : "Fold Line"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-8 h-0.5 bg-slate-800" />
          <span className="text-xs text-slate-600">
            {language === "ar" ? "خط القطع" : "Cut Line"}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-4 h-4 bg-slate-200 border border-slate-300 rounded" />
          <span className="text-xs text-slate-600">
            {language === "ar" ? "فلاب / لسان" : "Flap / Tab"}
          </span>
        </div>
      </div>
    </div>
  )
}

// Individual face element
function DielineFaceElement({
  face,
  isSelected,
  onClick,
  backgroundColor,
  polygonOn,
  artwork,
}: {
  face: DielineFace
  isSelected: boolean
  onClick: () => void
  backgroundColor: string
  polygonOn: boolean
  artwork?: string
}) {
  return (
    <div
      onClick={onClick}
      className={`
        group absolute border transition-all
        ${face.isFlap ? "cursor-default" : "cursor-pointer hover:ring-2 hover:ring-blue-400"}
        ${isSelected ? "ring-2 ring-blue-500 z-10" : ""}
      `}
      style={{
        left: face.x,
        top: face.y,
        width: face.width,
        height: face.height,
        backgroundColor: faceFillColor(face, backgroundColor, polygonOn),
        clipPath: faceClipPath(face, polygonOn),
        borderColor: isSelected ? "#3b82f6" : "#cbd5e1",
      }}
    >
      {artwork && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={artwork}
          alt=""
          data-dieline-artwork={face.id}
          draggable={false}
          className="absolute inset-0 w-full h-full pointer-events-none select-none"
        />
      )}
      {/* Label */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <span
          className={`
            text-[9px] font-medium px-1 py-0.5 rounded bg-white/80
            ${artwork ? "opacity-0 group-hover:opacity-100 transition-opacity" : ""}
            ${face.isFlap ? "text-slate-400" : "text-slate-600"}
          `}
        >
          {face.label}
        </span>
      </div>

      {/* Dimensions */}
      {!face.isFlap && face.width > 40 && face.height > 40 && (
        <>
          <span className="absolute top-1 left-1/2 -translate-x-1/2 text-[8px] text-slate-400">
            {face.width.toFixed(0)}
          </span>
          <span
            className="absolute left-1 top-1/2 -translate-y-1/2 text-[8px] text-slate-400"
            style={{ writingMode: "vertical-rl", transform: "rotate(180deg) translateX(50%)" }}
          >
            {face.height.toFixed(0)}
          </span>
        </>
      )}
    </div>
  )
}

