/**
 * Align-to-face for a selected layer (Q4).
 *
 * Why this module exists: the bottom bar's alignment trio was
 * horizontal-only and crude — left meant x = 50 and right meant
 * x = canvasWidth − 50 regardless of the layer's size, rotation or
 * the face's printable area — and no vertical alignment existed at
 * all. Packhelp's face editor offers align-to-face in both axes
 * (top/middle/bottom, left/center/right). This module computes all
 * six actions properly; the bottom bar wires its buttons through
 * here.
 *
 * THE RULES (pinned by tests/face-placement-q4.test.ts):
 * - Alignment is computed against the face's real printable area:
 *   the face panel the 2D canvas renders (facePanel at PX_PER_MM —
 *   the store's canvas extent for the selected face), inset by
 *   SAFE_MM on every side — the safe zone ZoneOverlays draws on
 *   that same canvas.
 * - A layer's position is its CENTRE (the 2D canvas creates every
 *   Fabric object with originX/originY "center"), so an action
 *   places the centre at the boundary plus half the layer's
 *   rendered extent on that axis; center/middle place the centre
 *   on the panel's midpoint. An action changes only its own axis.
 * - The rendered extent comes from the same numbers the 2D canvas
 *   creates objects with (DesignCanvas2D): shapes are 100 x 100 at
 *   scale 1 (rect, triangle; circle radius 50; a line is 100 long
 *   and one stroke wide), images are their recorded natural size,
 *   text is measured. Everything is multiplied by the layer's
 *   scale, and rotation is accounted as the rotated axis-aligned
 *   bounding box (exact for a rectangle).
 * - Text measurement is injectable. In the browser the default
 *   measurer uses an offscreen 2D canvas (the same measurement
 *   Fabric itself performs); without a canvas it falls back to the
 *   editor's existing character-width approximation
 *   (fontSize x 0.55, the curved-text code's figure). Letter
 *   spacing adds the Fabric charSpacing the 2D canvas applies
 *   (letterSpacing x 10 thousandths of an em). Text height is
 *   fontSize x lineHeight x line count. Curved text is measured
 *   flat — the arc group's extent is approximated by its flat
 *   text, stated here rather than hidden.
 * - A layer whose extent cannot be measured (an image with no
 *   recorded natural size, a group) aligns its centre POINT to
 *   the boundary (extent treated as zero) — the action still does
 *   exactly what it says for the point the editor positions by.
 *
 * This module is intentionally dependency-light (pure functions
 * over the units module) so it can be unit-tested with the Node
 * test runner without bundling.
 */

import { mmToPx, SAFE_MM } from "./geometry/units"
import type { Layer } from "./state/types"

export type AlignAction = "left" | "center" | "right" | "top" | "middle" | "bottom"

export interface PanelExtent {
  w: number
  h: number
}

export type TextMeasurer = (text: string, font: string) => number

const round3 = (n: number) => Math.round(n * 1000) / 1000

let sharedCtx: CanvasRenderingContext2D | null | undefined
function defaultMeasureText(text: string, font: string): number {
  if (sharedCtx === undefined) {
    sharedCtx =
      typeof document !== "undefined"
        ? document.createElement("canvas").getContext("2d")
        : null
  }
  if (sharedCtx) {
    sharedCtx.font = font
    return sharedCtx.measureText(text).width
  }
  // No canvas available: the editor's existing approximation
  // (createCurvedTextGroup's approxCharWidth = fontSize x 0.55).
  const size = /(\d+(?:\.\d+)?)px/.exec(font)
  const fontSize = size ? Number(size[1]) : 40
  return text.length * fontSize * 0.55
}

/** The layer's unrotated rendered extent in canvas px, or null. */
export function layerBaseExtent(
  layer: Layer,
  measureText: TextMeasurer = defaultMeasureText,
): PanelExtent | null {
  const sx = layer.scale?.x ?? 1
  const sy = layer.scale?.y ?? 1
  if (layer.type === "shape" && layer.shapeProperties) {
    const shape = layer.shapeProperties.shape
    if (shape === "line") {
      return {
        w: round3(100 * sx),
        h: round3(Math.max(layer.shapeProperties.strokeWidth || 2, 1) * sy),
      }
    }
    // rect / circle (r=50) / triangle / star / polygon are all
    // created at 100 x 100 by the 2D canvas.
    return { w: round3(100 * sx), h: round3(100 * sy) }
  }
  if (layer.type === "image" && layer.imageProperties) {
    const { naturalWidth, naturalHeight } = layer.imageProperties
    if (!naturalWidth || !naturalHeight) return null
    return { w: round3(naturalWidth * sx), h: round3(naturalHeight * sy) }
  }
  if (layer.type === "text" && layer.textProperties) {
    const tp = layer.textProperties
    const fontSize = tp.fontSize || 40
    const font = `${tp.fontWeight || 400} ${fontSize}px ${tp.fontFamily || "Arial"}`
    // Fabric charSpacing (letterSpacing x 10, in 1/1000 em) adds
    // letterSpacing x fontSize / 100 px per character gap.
    const spacingPerChar = ((tp.letterSpacing || 0) * fontSize) / 100
    const lines = (tp.content || "").split("\n")
    const w = Math.max(
      ...lines.map(
        (line) =>
          measureText(line, font) + spacingPerChar * Math.max(line.length - 1, 0),
      ),
      0,
    )
    const h = fontSize * (tp.lineHeight || 1.2) * lines.length
    return { w: round3(w * sx), h: round3(h * sy) }
  }
  return null
}

/** The layer's rendered extent, rotation included (rotated AABB). */
export function layerExtent(
  layer: Layer,
  measureText: TextMeasurer = defaultMeasureText,
): PanelExtent | null {
  const base = layerBaseExtent(layer, measureText)
  if (!base) return null
  const theta = layer.rotation || 0
  if (!theta) return base
  const c = Math.abs(Math.cos(theta))
  const s = Math.abs(Math.sin(theta))
  return {
    w: round3(base.w * c + base.h * s),
    h: round3(base.w * s + base.h * c),
  }
}

/**
 * The layer's new centre position after an align action, against
 * the face panel inset by the safe zone. Only the action's own
 * axis changes. A layer with no measurable extent aligns its
 * centre point (extent zero).
 */
export function alignedPosition(
  layer: Layer,
  action: AlignAction,
  panel: PanelExtent,
  measureText: TextMeasurer = defaultMeasureText,
): { x: number; y: number } {
  const extent = layerExtent(layer, measureText) ?? { w: 0, h: 0 }
  const inset = mmToPx(SAFE_MM)
  const pos = { x: layer.position.x, y: layer.position.y }
  switch (action) {
    case "left":
      pos.x = inset + extent.w / 2
      break
    case "center":
      pos.x = panel.w / 2
      break
    case "right":
      pos.x = panel.w - inset - extent.w / 2
      break
    case "top":
      pos.y = inset + extent.h / 2
      break
    case "middle":
      pos.y = panel.h / 2
      break
    case "bottom":
      pos.y = panel.h - inset - extent.h / 2
      break
  }
  return { x: round3(pos.x), y: round3(pos.y) }
}
