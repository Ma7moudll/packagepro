"use client"

/**
 * T202m (a) — one catalogue card's preview area.
 *
 * States, in order:
 *  - the resolver says "placeholder" (the product has no real
 *    editor 3D model): the generic icon stays, with a status
 *    chip in the site's existing "Under preparation" wording —
 *    never a fake render.
 *  - "render": a muted loading area until the card approaches
 *    the viewport (IntersectionObserver, 200px margin — the
 *    catalogue never renders off-screen products), then the
 *    shared renderer's still (see PreviewStillRenderer) with a
 *    "Preview" chip, so a render is never mistaken for a photo.
 *  - the still request failed (no WebGL / timeout): back to the
 *    honest placeholder.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { resolveCardPreview } from "@/lib/preview/product-preview"
import { requestPreviewStill } from "./PreviewStillRenderer"

interface ProductPreviewImageProps {
  slug: string
  name: string
  fallbackIcon: ReactNode
  /** Site wording for a rendered preview ("Preview"). */
  previewLabel: string
  /** Site wording for the placeholder state ("Under preparation"). */
  placeholderLabel: string
}

export function ProductPreviewImage({
  slug,
  name,
  fallbackIcon,
  previewLabel,
  placeholderLabel,
}: ProductPreviewImageProps) {
  const decision = useMemo(() => resolveCardPreview(slug), [slug])
  const rootRef = useRef<HTMLDivElement>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (decision.kind !== "render") return
    const el = rootRef.current
    if (!el) return
    let cancelled = false
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return
        io.disconnect()
        requestPreviewStill(decision).then((still) => {
          if (cancelled) return
          if (still) setUrl(still)
          else setFailed(true)
        })
      },
      { rootMargin: "200px" },
    )
    io.observe(el)
    return () => {
      cancelled = true
      io.disconnect()
    }
  }, [decision])

  if (decision.kind === "placeholder" || failed) {
    return (
      <div className="absolute inset-0 flex items-center justify-center" data-preview-state="placeholder">
        {fallbackIcon}
        <span className="absolute bottom-3 left-3 rounded bg-slate-200 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-slate-600">
          {placeholderLabel}
        </span>
      </div>
    )
  }

  return (
    <div ref={rootRef} className="absolute inset-0" data-preview-state={url ? "rendered" : "loading"}>
      {url ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt={name}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
          <span className="absolute bottom-3 left-3 rounded bg-slate-900/70 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-white">
            {previewLabel}
          </span>
        </>
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-muted/40">
          <div className="h-8 w-8 animate-pulse rounded-md bg-muted-foreground/20" />
        </div>
      )}
    </div>
  )
}
