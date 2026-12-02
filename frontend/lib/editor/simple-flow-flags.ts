// Batch T31 — the simple editor flow flag.
// Default off. When off, the simple flow page renders
// its disabled note and nothing in the existing
// editor changes.

let testOverride: boolean | null = null

export function simpleFlowEnabled(): boolean {
  if (testOverride !== null) return testOverride
  return typeof process !== "undefined" && process.env?.NEXT_PUBLIC_SIMPLE_FLOW === "1"
}

export function setSimpleFlowForTests(value: boolean | null): void {
  testOverride = value
}
