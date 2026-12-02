// Batch T33 Part 3 — the carton material appearance
// flag. Batch T172 — the default flipped ON (T170's
// OFF-vs-ON evidence): the carton models use the
// appearance stock unless the flag is explicitly
// switched off by setting
// NEXT_PUBLIC_CARTON_MATERIAL_APPEARANCE to "0".
// Any other value — including unset — leaves it on.

let testOverride: boolean | null = null

export function cartonMaterialAppearanceEnabled(): boolean {
  if (testOverride !== null) return testOverride
  if (typeof process === "undefined") return true
  return process.env?.NEXT_PUBLIC_CARTON_MATERIAL_APPEARANCE !== "0"
}

export function setCartonMaterialAppearanceForTests(value: boolean | null): void {
  testOverride = value
}
