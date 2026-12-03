/**
 * T214m — accessibility + keyboard pass pins.
 *
 * The DOM evidence behind these legs is the keyboard-only
 * rig measurement in the T214m report: full Tab traces of
 * the checkout (real route) and the editor (labelled harness),
 * recorded with document.activeElement identity and computed
 * outline/box-shadow at every stop. Focus ORDER and focus
 * VISIBILITY measured clean on both surfaces (every real stop
 * carried the design system's focus-visible ring or the
 * browser default; no positive tabindex anywhere). What
 * failed was NAMES and one focus-management behaviour:
 *
 *  - the editor's icon-only controls were reachable and
 *    operable by keyboard (the Q4 align actions moved the
 *    layer exactly as the pointer path does) but announced
 *    with NO accessible name — their only text sat in a
 *    tooltip or a title attribute;
 *  - the 2D/dieline/wall canvas toolbars' zoom and reset
 *    buttons had no name source at all;
 *  - the header's Close control nested a <button> inside a
 *    <a> (two tab stops, the outer one unnamed);
 *  - Radix slider thumbs (box-open, wall zoom, print-zone
 *    sizes) were focusable role=slider stops with no name;
 *  - the footer's newsletter input had a placeholder but no
 *    programmatic label;
 *  - the header-controlled Share/Mockup dialogs (opened via
 *    state, hideTrigger, so Radix has no trigger to return
 *    to) dropped focus to <body> on close instead of
 *    returning it to the invoking button.
 *
 * These legs pin the local fixes: aria-labels bound to the
 * SAME bilingual expressions the controls already show in
 * their tooltips/titles (no new visible copy; the zoom/reset
 * names are aria-only, derived from the controls' icons and
 * the existing "Zoom" label, and are listed in the report),
 * a single-interactive Close control, aria-label forwarding
 * through the shared Slider wrapper, and focus return in
 * the two header-controlled dialogs. The last two legs are
 * guards that pass on the base too: the checkout form's
 * label associations stay intact, and no fixed file gains
 * a positive tabindex.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const read = (rel: string) => readFileSync(join(here, "..", rel), "utf8")
const count = (src: string, needle: string) => src.split(needle).length - 1

test("A1: header sidebar toggles are named with their tooltip expressions", () => {
  const src = read("components/editor/layout/EditorHeader.tsx")
  assert.ok(src.includes('aria-label={leftSidebarOpen'), "left toggle aria-label is state-bound like its tooltip")
  assert.ok(src.includes('"Hide Sidebar"') && src.includes('"Show Sidebar"'), "left toggle names come from the existing tooltip strings")
  assert.ok(src.includes('aria-label={rightSidebarOpen'), "right toggle aria-label is state-bound like its tooltip")
  assert.ok(src.includes('"Hide Properties"') && src.includes('"Show Properties"'), "right toggle names come from the existing tooltip strings")
})

test("A2: header undo/redo are named with their tooltip expressions", () => {
  const src = read("components/editor/layout/EditorHeader.tsx")
  for (const [handler, name] of [["onClick={undo}", '"Undo (Ctrl+Z)"'], ["onClick={redo}", '"Redo (Ctrl+Y)"']] as const) {
    const idx = src.indexOf(handler)
    assert.ok(idx > 0, `${handler} button present`)
    const win = src.slice(Math.max(0, idx - 400), idx)
    assert.ok(win.includes("aria-label={language"), `${handler} button itself carries an aria-label (not just a tooltip)`)
    assert.ok(win.includes(name), `${handler} aria-label uses the existing tooltip string ${name}`)
  }
})

test("A3: the header Close control is a single named interactive (no link wrapping a button)", () => {
  const src = read("components/editor/layout/EditorHeader.tsx")
  const idx = src.indexOf('"Close Editor"')
  assert.ok(idx > 0, "close control present")
  const win = src.slice(Math.max(0, idx - 500), idx)
  assert.ok(win.includes("asChild"), "the close Button renders the link as its child (asChild), so the link is the only interactive")
  assert.ok(!win.includes("<Link"), "no <Link> opens before the close aria-label (on the base the link wraps the button)")
  assert.ok(win.includes("aria-label={language"), "the close aria-label sits on the asChild Button")
})

test("A4: bottom-bar view-mode buttons are named and expose their pressed state", () => {
  const src = read("components/editor/layout/EditorBottomBar.tsx")
  assert.ok(src.includes('aria-label="2D"'), "2D view button named")
  assert.ok(src.includes('aria-label="3D"'), "3D view button named")
  assert.ok(src.includes('"Dieline"') && src.includes('aria-label={language === "ar" ? "مخطط" : "Dieline"}'), "dieline view button named from its tooltip string")
  assert.ok(src.includes('aria-label={language === "ar" ? "جدار" : "Wall"}'), "wall view button named from its tooltip string")
  assert.ok(count(src, "aria-pressed={viewMode ===") >= 4, "all four view buttons expose aria-pressed like the face chips in the same file")
})

test("A5: the box-open slider thumb is named through the shared Slider wrapper", () => {
  const bar = read("components/editor/layout/EditorBottomBar.tsx")
  assert.ok(/<Slider[\s\S]{0,240}?aria-label=\{boxOpenState/.test(bar), "box-open Slider receives an aria-label from the existing package strings")
  const slider = read("components/ui/slider.tsx")
  assert.ok(slider.includes('"aria-label"') || slider.includes("aria-label"), "the Slider wrapper handles aria-label")
  assert.ok(/SliderPrimitive\.Thumb[\s\S]{0,400}?aria-label/.test(slider), "the wrapper forwards the label to the thumb (the role=slider element)")
})

test("A6: bottom-bar align and selection-action buttons are named from their tooltip strings", () => {
  const src = read("components/editor/layout/EditorBottomBar.tsx")
  for (const action of ["left", "center", "right", "top", "middle", "bottom"]) {
    const idx = src.indexOf(`onClick={() => handleAlign("${action}")}`)
    assert.ok(idx > 0, `align ${action} still wired`)
    const win = src.slice(Math.max(0, idx - 400), idx)
    assert.ok(win.includes("aria-label={language"), `align ${action} button itself carries an aria-label`)
  }
  for (const [handler, name] of [["onClick={handleDuplicate}", '"Duplicate"'], ["onClick={handleDelete}", '"Delete"'], ["onClick={handleLock}", '"Lock"']] as const) {
    const idx = src.indexOf(handler)
    assert.ok(idx > 0, `${handler} still wired`)
    const win = src.slice(Math.max(0, idx - 400), idx)
    // The lock button's label is a state ternary (Lock/Unlock),
    // so accept any aria-label={...} binding that uses the
    // existing name strings.
    assert.ok(win.includes("aria-label={") && win.includes(name), `${handler} button carries its aria-label (${name})`)
  }
  assert.ok(count(src, "aria-label=") >= 14, "view modes (4), box-open slider (1), align group (6) and action group (3) all carry aria-labels")
})

test("A7: the 2D canvas toolbar buttons are named (zoom/reset had no name source at all)", () => {
  const src = read("components/editor/canvas/DesignCanvas2D.tsx")
  assert.ok(src.includes('aria-label={language === "ar" ? "تكبير" : "Zoom in"}'), "zoom-in named")
  assert.ok(src.includes('aria-label={language === "ar" ? "تصغير" : "Zoom out"}'), "zoom-out named")
  assert.ok(src.includes('aria-label={language === "ar" ? "إعادة ضبط العرض" : "Reset view"}'), "reset named")
  assert.ok(src.includes('aria-label={language === "ar" ? "الشبكة" : "Grid"}'), "grid promoted from title-only to aria-label with the same string")
  assert.ok(src.includes('aria-label={language === "ar" ? "المحاذاة الذكية" : "Smart Guides"}'), "smart guides promoted from title-only")
  assert.ok(src.includes("Download current face (PNG reference)") && count(src, "aria-label={language") >= 6, "download promoted from title-only; six toolbar names total")
})

test("A8: dieline and fallback-net toolbars name their zoom buttons", () => {
  for (const rel of ["components/editor/canvas/DielineView.tsx", "components/editor/canvas/M7DielineFallback.tsx"]) {
    const src = read(rel)
    assert.ok(src.includes('"Zoom in"'), `${rel}: zoom-in named`)
    assert.ok(src.includes('"Zoom out"'), `${rel}: zoom-out named`)
    assert.ok(count(src, "aria-label={language") >= 2, `${rel}: both zoom buttons carry aria-labels`)
  }
})

test("A9: the wall view names its reset/zoom buttons and its zoom slider", () => {
  const src = read("components/editor/canvas/WallViewCanvas.tsx")
  assert.ok(src.includes('"Zoom in"') && src.includes('"Zoom out"'), "wall zoom buttons named")
  assert.ok(src.includes('"Reset view"'), "wall reset named")
  assert.ok(/<Slider[\s\S]{0,240}?aria-label=\{language === "ar" \? "التكبير" : "Zoom"\}/.test(src), "wall zoom slider named with the view's existing Zoom label")
})

test("A10: print-zone size sliders are named with their adjacent label strings", () => {
  const src = read("components/editor/canvas/ZoneOverlays.tsx")
  assert.ok(/<Slider[\s\S]{0,240}?aria-label=\{language === "ar" \? "حجم Bleed" : "Bleed Size"\}/.test(src), "bleed size slider named")
  assert.ok(/<Slider[\s\S]{0,240}?aria-label=\{language === "ar" \? "حجم المنطقة الآمنة" : "Safe Zone Size"\}/.test(src), "safe zone size slider named")
})

test("A11: the header-controlled dialogs return focus to the invoking control on close", () => {
  for (const rel of ["components/editor/collaboration/ShareDialog.tsx", "components/editor/preview/MockupGallery.tsx"]) {
    const src = read(rel)
    assert.ok(src.includes("onOpenAutoFocus"), `${rel}: captures the pre-open focused element`)
    assert.ok(src.includes("onCloseAutoFocus"), `${rel}: restores focus on close instead of dropping it to <body>`)
    assert.ok(src.includes("returnFocusRef"), `${rel}: keeps the invoker in a ref`)
  }
})

test("A12: the footer newsletter input has a programmatic label", () => {
  const src = read("components/layout/footer.tsx")
  assert.ok(/<Input[\s\S]{0,200}?aria-label=\{footerText\("emailPlaceholder", language\)\}/.test(src), "newsletter input is labelled with the existing email string")
})

test("G1 (guard): the checkout form's label associations are untouched", () => {
  const src = read("app/(shop)/checkout/page.tsx")
  for (const id of ["name", "phone", "email", "street", "city", "state", "postalCode", "country"]) {
    assert.ok(src.includes(`htmlFor="${id}"`), `checkout label for #${id} still associated`)
    assert.ok(src.includes(`id="${id}"`), `checkout field #${id} still present`)
  }
  assert.ok(src.includes('role="radiogroup"'), "payment radiogroup still labelled as a group")
})

test("G2 (guard): no fixed file introduces a positive tabindex", () => {
  for (const rel of [
    "components/editor/layout/EditorHeader.tsx",
    "components/editor/layout/EditorBottomBar.tsx",
    "components/editor/canvas/DesignCanvas2D.tsx",
    "components/editor/canvas/DielineView.tsx",
    "components/editor/canvas/M7DielineFallback.tsx",
    "components/editor/canvas/WallViewCanvas.tsx",
    "components/editor/canvas/ZoneOverlays.tsx",
    "components/layout/footer.tsx",
  ]) {
    const src = read(rel)
    assert.ok(!/tabIndex=\{[1-9]/.test(src), `${rel}: no positive tabIndex`)
  }
})
