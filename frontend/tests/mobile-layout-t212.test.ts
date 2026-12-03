import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// T212m — full mobile pass (390x844). Two measured defect classes:
//
// (1) EDITOR DIALOGS FULL-BLEED AT PHONE WIDTH. The shared dialog
// base (components/ui/dialog.tsx) caps width at
// max-w-[calc(100%-2rem)] below the sm breakpoint and sm:max-w-lg
// above it. Five editor dialogs pass a bare max-w-md / max-w-lg in
// their DialogContent className; tailwind-merge treats the bare
// class as a conflict with the base's un-prefixed cap and DROPS
// the cap, so below sm the dialog is w-full with no side margin.
// Measured on the base at 390x844 (labelled harness, real taps):
// the export dialog rendered x=0, w=390, y=42, h=760 — glued to
// both screen edges. The fix restates the base cap in the override
// (max-w-[calc(100%-2rem)] sm:max-w-lg): below sm the 2rem margin
// returns; at sm and above the merged classes are exactly today's
// (sm:max-w-lg still governs), so desktop is unchanged by
// construction. These legs are class pins; the DOM-level failing
// evidence is the before-frame measurement in the task report.
//
// (2) DIELINE LEGEND CLIPPED AT PHONE WIDTH. The line-type legend
// under the dieline view is a single centered flex row of six
// items (measured content width 408px) inside a 334px phone
// workspace, with no wrap and no scroll: the centered row clips
// BOTH ends — the "Cut" item is off-screen left and "Flap / Tab"
// is cut at right (before frame). The fix adds flex-wrap (and a
// tighter row gap) so the legend wraps to two rows at phone
// width; at desktop widths the row fits on one line and wrap
// never engages, so desktop is unchanged.

const read = (rel: string) =>
  readFileSync(new URL(`../${rel}`, import.meta.url), "utf8")

const DIALOG_FILES = [
  "components/editor/export/ExportDialog.tsx",
  "components/editor/collaboration/ShareDialog.tsx",
  "components/editor/panels/TemplateCreator.tsx",
  "components/editor/panels/TemplateLibrary.tsx",
  "components/editor/tools/RepeatTool.tsx",
] as const

for (const file of DIALOG_FILES) {
  test(`T212m dialog keeps the sub-sm width cap: ${file}`, () => {
    const src = read(file)
    const m = src.match(/<DialogContent className="([^"]+)"/)
    assert.ok(m, `${file}: DialogContent with a className not found`)
    const cls = m[1]
    assert.ok(
      cls.includes("max-w-[calc(100%-2rem)]"),
      `${file}: DialogContent must restate the base sub-sm cap max-w-[calc(100%-2rem)] (got: ${cls})`,
    )
    assert.ok(
      cls.includes("sm:max-w-lg"),
      `${file}: DialogContent must keep the sm:max-w-lg cap that governs desktop today (got: ${cls})`,
    )
    assert.ok(
      !/^max-w-(md|lg)\b/.test(cls) && !cls.includes(" max-w-md") && !cls.includes(" max-w-lg"),
      `${file}: a bare max-w-md/max-w-lg override drops the base cap in tailwind-merge (got: ${cls})`,
    )
  })
}

test("T212m guard: the shared dialog base cap is unchanged", () => {
  const src = read("components/ui/dialog.tsx")
  assert.ok(
    src.includes("max-w-[calc(100%-2rem)]") && src.includes("sm:max-w-lg"),
    "ui/dialog.tsx base must keep max-w-[calc(100%-2rem)] + sm:max-w-lg",
  )
})

const LEGEND_FILES = [
  "components/editor/canvas/DielineView.tsx",
  "components/editor/canvas/M7DielineFallback.tsx",
] as const

for (const file of LEGEND_FILES) {
  test(`T212m dieline legend wraps at phone width: ${file}`, () => {
    const src = read(file)
    const m = src.match(/\/\* Legend \*\/\}\s*<div className="([^"]+)"/)
    assert.ok(m, `${file}: legend row not found`)
    const cls = m[1]
    assert.ok(
      cls.includes("flex-wrap"),
      `${file}: legend row must flex-wrap so all six line types stay visible at phone width (got: ${cls})`,
    )
    assert.ok(
      cls.includes("justify-center"),
      `${file}: legend row keeps its centered layout (got: ${cls})`,
    )
  })
}
