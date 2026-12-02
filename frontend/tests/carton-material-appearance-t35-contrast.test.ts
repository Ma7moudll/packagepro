// Batch T35 addendum A, step 44 — flute stripe
// contrast bounds. The appearance data change is
// approved; these tests pin the window it must stay
// in: stripes clearly visible against the edge band
// (contrast ratio at least 1.8) but never near-black
// (ratio at most 3.2 and an absolute luminance floor),
// with the layer ordering face > edge > stripe kept,
// and a stripe duty cycle that reads as flute
// channels, not as solid bars.

import { test } from "node:test"
import assert from "node:assert/strict"
import { CARTON_APPEARANCES, flutePatternFor } from "../lib/editor/carton-material-appearance.ts"

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16)
  const chan = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * chan[0] + 0.7152 * chan[1] + 0.0722 * chan[2]
}

for (const [code, appearance] of Object.entries(CARTON_APPEARANCES)) {
  test(`${code}: stripe contrast is visible but not near-black, ordering kept`, () => {
    const face = luminance(appearance.face)
    const edge = luminance(appearance.edge)
    const stripe = luminance(appearance.fluteStripe)
    assert.ok(face > edge && edge > stripe, "layer ordering face > edge > stripe")
    const ratio = (edge + 0.05) / (stripe + 0.05)
    assert.ok(ratio >= 1.8, `contrast ratio ${ratio.toFixed(2)} is at least 1.8`)
    assert.ok(ratio <= 3.2, `contrast ratio ${ratio.toFixed(2)} is at most 3.2`)
    assert.ok(stripe >= 0.04, `stripe luminance ${stripe.toFixed(3)} stays above the near-black floor`)
  })

  test(`${code}: the flute duty cycle reads as channels, not bars`, () => {
    const pattern = flutePatternFor(appearance)
    const duty = pattern.stripePx / pattern.periodPx
    assert.ok(duty >= 0.35 && duty <= 0.5, `duty ${duty.toFixed(2)} within [0.35, 0.5]`)
    assert.equal(pattern.background, appearance.edge)
    assert.equal(pattern.stripe, appearance.fluteStripe)
  })
}
