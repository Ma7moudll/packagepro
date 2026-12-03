import type { DesignCoreState } from "./state/types.ts"

/**
 * Q5 — project rename.
 *
 * The design's name was never user-owned state: the header computed
 * a title from the product type + dimensions and every save path
 * (autosave, manual save, cloud session) wrote that computed string
 * as the record's name. `designName` on the core state is the
 * user's own name when they set one. Persistence needs no new
 * wiring: the IndexedDB record and the cloud session both store a
 * name, the save paths already pass the header's resolved title,
 * and serialize/deserialize carries the state body wholesale, so
 * the field rides save/restore verbatim (verified by the Q5 C2
 * round-trip leg).
 *
 * Clearing the name (empty input) removes the field entirely — the
 * computed title takes over again. The computed string itself is
 * never frozen into the field, so a renamed-then-cleared design
 * tracks dimension edits exactly like an unnamed one.
 */

/** The name to display and save: the user's name when set, else the computed title. */
export function resolveDesignName(
  designName: string | undefined,
  computedTitle: string,
): string {
  const trimmed = designName?.trim()
  return trimmed ? trimmed : computedTitle
}

/**
 * Set or clear the user's design name. Whitespace-only input clears
 * the field. Setting the already-current value returns the SAME
 * core object (no history step).
 */
export function renameDesign(
  core: DesignCoreState,
  name: string,
): DesignCoreState {
  const trimmed = name.trim()
  const next = trimmed ? trimmed : undefined
  if (core.designName === next) return core
  return { ...core, designName: next }
}
