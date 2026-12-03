"use client"

/**
 * Q4: the 3D view's face action overlay — the placement banner
 * while a click-a-face placement is pending, otherwise the
 * face-view entry chip for the pointed (hovered / just-clicked)
 * face.
 *
 * Its own file, conditionally mounted by DesignCanvas3D only
 * while there is something to show (a pending placement or a
 * pointed face), for the reason DesignCanvas3D's step-39 comment
 * records: DesignCanvas3D must not call useLanguage unconditionally
 * (it can mount outside a LanguageProvider), so the language hook
 * lives in this child and the child is mounted on interaction
 * state only — never for a static preview mount.
 */

import { useSyncExternalStore } from "react"
import { useDesignStore } from "@/lib/editor/state/store"
import type { FaceId } from "@/lib/editor/state/types"
import {
  cancelPlacement,
  enterFaceView,
  getPendingPlacement,
  subscribePlacement,
} from "@/lib/editor/face-placement"
import { useLanguage } from "@/providers/language-provider"

export function FaceActionOverlay({ pointedFace }: { pointedFace: FaceId | null }) {
  const { language } = useLanguage()
  const ar = language === "ar"
  const pending = useSyncExternalStore(subscribePlacement, getPendingPlacement, getPendingPlacement)
  const faces = useDesignStore((s) => s.model.faces)

  if (pending) {
    const label = pending.partial.name ?? pending.partial.type ?? "element"
    return (
      <div
        data-q4-placement
        style={{ position: "absolute", top: 12, left: "50%", transform: "translateX(-50%)", zIndex: 6, display: "flex", alignItems: "center", gap: 10, background: "#1e3a8a", border: "1px solid #1d4ed8", borderRadius: 8, padding: "6px 12px", fontSize: 12, color: "#eff6ff", maxWidth: "90%" }}
      >
        <span>
          {ar
            ? `انقر على وجه لوضع «${label}»`
            : `Click a face to place "${label}"`}
        </span>
        <button
          type="button"
          onClick={() => cancelPlacement()}
          style={{ background: "#eff6ff", color: "#1e3a8a", borderRadius: 6, padding: "2px 10px", fontSize: 12, fontWeight: 600 }}
        >
          {ar ? "إلغاء" : "Cancel"}
        </button>
      </div>
    )
  }

  if (!pointedFace) return null
  const faceName = faces.find((f) => f.id === pointedFace)?.name ?? pointedFace
  return (
    <div
      data-q4-face-view
      style={{ position: "absolute", top: 12, left: "50%", transform: "translateX(-50%)", zIndex: 6, display: "flex", alignItems: "center", gap: 10, background: "#ffffff", border: "1px solid #cbd5e1", borderRadius: 8, padding: "6px 12px", fontSize: 12, color: "#0f172a", maxWidth: "90%", boxShadow: "0 1px 3px rgba(15,23,42,0.15)" }}
    >
      <span>{faceName}</span>
      <button
        type="button"
        onClick={() => enterFaceView(useDesignStore, pointedFace)}
        style={{ background: "#0f172a", color: "#ffffff", borderRadius: 6, padding: "2px 10px", fontSize: 12, fontWeight: 600 }}
      >
        {ar ? "فتح عرض الوجه" : "Open face view"}
      </button>
    </div>
  )
}
