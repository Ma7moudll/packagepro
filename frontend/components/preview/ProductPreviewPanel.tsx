"use client"

/**
 * T202m (b) — the product page's preview panel: a 3D / 2D toggle
 * over the area that used to show only a generic package icon.
 *
 *  - 3D: the editor's own box model, live (LivePreview3D), at
 *    the product's catalogue default dimensions, chipped
 *    "Preview". Products with no real editor 3D model get the
 *    honest placeholder (icon + the site's "Under preparation"
 *    wording) — never a fake render.
 *  - 2D: for products whose catalogue dieline readiness is
 *    "supported", the dieline library's own SVG at catalogue
 *    defaults, chipped "Draft dieline" (the library layer's own
 *    status for its output). Deferred products get the
 *    placeholder state with the site's "Dieline in preparation"
 *    wording and the catalogue's recorded reason where one
 *    exists — no generic net is drawn for them.
 *
 * A real thumbnail, when the product has one, still wins over
 * this panel (the page renders the panel only in the
 * no-thumbnail branch).
 */
import dynamic from "next/dynamic"
import { useMemo, useState } from "react"
import { Package } from "lucide-react"
import {
  resolveCardPreview,
  resolveDielinePanel,
} from "@/lib/preview/product-preview"

const LivePreview3D = dynamic(
  () => import("./LivePreview3D").then((m) => m.LivePreview3D),
  {
    ssr: false,
    loading: () => <div className="h-full w-full animate-pulse bg-muted/40" />,
  },
)

interface ProductPreviewPanelProps {
  slug: string
  name: string
  previewLabel: string
  draftDielineLabel: string
  dielineDeferredLabel: string
  placeholderLabel: string
}

function StatusChip({ dark, children }: { dark?: boolean; children: string }) {
  return (
    <span
      className={`absolute bottom-3 left-3 z-10 rounded px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${
        dark ? "bg-slate-900/70 text-white" : "bg-slate-200 text-slate-600"
      }`}
    >
      {children}
    </span>
  )
}

export function ProductPreviewPanel({
  slug,
  name,
  previewLabel,
  draftDielineLabel,
  dielineDeferredLabel,
  placeholderLabel,
}: ProductPreviewPanelProps) {
  const card = useMemo(() => resolveCardPreview(slug), [slug])
  const dieline = useMemo(() => resolveDielinePanel(slug), [slug])
  const [tab, setTab] = useState<"3d" | "2d">(
    card.kind === "render" ? "3d" : "2d",
  )

  return (
    <div className="absolute inset-0" data-preview-panel data-active-tab={tab}>
      <div className="absolute right-3 top-3 z-20 flex rounded-full border bg-white/90 p-0.5 shadow-sm">
        {(["3d", "2d"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            aria-pressed={tab === t}
            data-preview-tab={t}
            className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
              tab === t
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:text-slate-900"
            }`}
          >
            {t === "3d" ? "3D" : "2D"}
          </button>
        ))}
      </div>

      {tab === "3d" &&
        (card.kind === "render" ? (
          <div className="absolute inset-0" data-preview-state="rendered">
            <LivePreview3D decision={card} />
            <StatusChip dark>{previewLabel}</StatusChip>
          </div>
        ) : (
          <div
            className="absolute inset-0 flex items-center justify-center"
            data-preview-state="placeholder"
          >
            <Package className="h-24 w-24 text-muted-foreground/50" />
            <StatusChip>{placeholderLabel}</StatusChip>
          </div>
        ))}

      {tab === "2d" &&
        (dieline.kind === "draft" ? (
          <div className="absolute inset-0 bg-white" data-dieline-state="draft">
            <div
              className="flex h-full w-full items-center justify-center overflow-hidden p-4 [&>svg]:h-full [&>svg]:w-full"
              role="img"
              aria-label={`${name} — ${draftDielineLabel}`}
              dangerouslySetInnerHTML={{ __html: dieline.svg }}
            />
            <StatusChip dark>{draftDielineLabel}</StatusChip>
          </div>
        ) : (
          <div
            className="absolute inset-0 flex flex-col items-center justify-center px-6"
            data-dieline-state="placeholder"
          >
            <Package className="h-24 w-24 text-muted-foreground/50" />
            {dieline.kind === "placeholder" && dieline.supportReason && (
              <p className="mt-3 max-w-sm text-center text-xs leading-relaxed text-muted-foreground">
                {dieline.supportReason}
              </p>
            )}
            <StatusChip>{dielineDeferredLabel}</StatusChip>
          </div>
        ))}
    </div>
  )
}
