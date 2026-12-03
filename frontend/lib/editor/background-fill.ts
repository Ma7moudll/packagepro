import type { DesignCoreState } from "./state/types.ts"

/**
 * Q5 — instant background fill.
 *
 * The design model carries exactly ONE background colour:
 * `canvas.backgroundColor`. Every surface reads that single field —
 * DesignCanvas2D paints it as the canvas background, the 3D texture
 * generator uses it as every face's texture background, and the
 * dieline views fill their panels with it. There is no per-face and
 * no outside/inside background split in the model, so the fill's
 * honest scope is the whole design background (all faces) — one
 * write through applyCoreState recolours every view at once.
 *
 * Before Q5 the field had no user control at all: it was written
 * only by product init (the material's hex), by the material
 * stock-follow in requestProductMaterial (which follows only while
 * the canvas still holds the previous stock colour — a custom fill
 * therefore correctly ends the follow), and by restore.
 */

const HEX6 = /^#[0-9a-fA-F]{6}$/

/** Normalized #rrggbb (lowercase), or null for anything else. */
export function normalizeFillColour(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return HEX6.test(trimmed) ? trimmed.toLowerCase() : null
}

/**
 * Set the design background colour. Invalid input and re-picking
 * the current colour return the SAME core object (no history step,
 * no re-render churn) — the same no-op honesty as the other core
 * transforms.
 */
export function applyBackgroundFill(
  core: DesignCoreState,
  colour: string,
): DesignCoreState {
  const normalized = normalizeFillColour(colour)
  if (!normalized) return core
  if (core.canvas.backgroundColor.toLowerCase() === normalized) return core
  return { ...core, canvas: { ...core.canvas, backgroundColor: normalized } }
}
