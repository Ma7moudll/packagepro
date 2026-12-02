// Batch T34 Part 2 — feature flag for the simple-mode
// toggle inside the existing editor. Default OFF: with
// the flag off the toggle is not rendered anywhere and
// the editor is exactly as before, whatever the stored
// ui.simpleMode value is (the sidebars also AND the
// stored value with this flag).

let testOverride: boolean | undefined

export function editorSimpleModeEnabled(): boolean {
  if (testOverride !== undefined) return testOverride
  return process.env.NEXT_PUBLIC_EDITOR_SIMPLE_MODE === "1"
}

export function setEditorSimpleModeForTests(value: boolean | undefined): void {
  testOverride = value
}
