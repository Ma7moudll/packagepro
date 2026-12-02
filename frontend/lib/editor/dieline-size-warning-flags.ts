// Series step 44 (user decision, 2026-11-29) — flag for the M7 dieline
// size-warning banner added in series step 19. Default OFF, and a missing
// or any non-"1" NEXT_PUBLIC_DIELINE_SIZE_WARNING value is OFF. While off,
// M7DielineFallback renders exactly as it did before step 19 (no banner,
// even when the generator returns a sizeWarning). While on, the banner
// shows only when the generator returns a non-empty sizeWarning.
let sizeWarningOverride: boolean | null = null

export function dielineSizeWarningBannerEnabled(): boolean {
  if (sizeWarningOverride !== null) return sizeWarningOverride
  return typeof process !== "undefined" && process.env?.NEXT_PUBLIC_DIELINE_SIZE_WARNING === "1"
}

export function setDielineSizeWarningBannerForTests(value: boolean | null): void {
  sizeWarningOverride = value
}

/** The text the banner shows, or null when nothing is rendered. */
export function dielineSizeWarningBannerText(warning: string | null | undefined): string | null {
  if (!dielineSizeWarningBannerEnabled()) return null
  return warning ? warning : null
}
