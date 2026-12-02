/**
 * Batch T108 tests: the simple flow follows the SITE language.
 *
 * Before this batch the flow kept its own language state,
 * initialised to English regardless of the site, and its toggle
 * flipped only the flow — a customer browsing in Arabic met an
 * English flow, and switching the flow left the site in English.
 * Now the flow initialises from the site language, stays in sync
 * with it, and its toggle writes through to the site setting
 * (which persists and drives the whole page). The component is a
 * .tsx page component, so — like the T31/T32 wiring tests — these
 * are source pins over the exact sync mechanism, plus a pin on
 * the provider contract the write-through relies on.
 */
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const component = readFileSync(new URL("../components/editor/simple/SimpleEditorFlow.tsx", import.meta.url), "utf8")
const provider = readFileSync(new URL("../providers/language-provider.tsx", import.meta.url), "utf8")
const page = readFileSync(new URL("../app/simple-editor/page.tsx", import.meta.url), "utf8")

test("T108: the flow reads the site language from the language provider", () => {
  assert.match(component, /import \{ useLanguage \} from "@\/providers\/language-provider"/)
  assert.match(component, /const \{ language: siteLanguage, setLanguage: setSiteLanguage \} = useLanguage\(\)/)
})

test("T108: initialised from the site language and kept in sync with it", () => {
  assert.match(component, /useState<Language>\(initialLanguage \?\? siteLanguage\)/)
  assert.match(component, /useEffect\(\(\) => \{\s*setLanguage\(siteLanguage\)\s*\}, \[siteLanguage\]\)/)
  assert.doesNotMatch(component, /useState<Language>\(initialLanguage\)/, "the old standalone initialisation is gone")
})

test("T108: the flow's own toggle is kept and writes through to the site setting", () => {
  assert.match(component, /setSiteLanguage\(next\)/, "the toggle updates the site language, not only the flow")
  assert.match(component, /language === "en" \? "عربي" : "English"/, "the toggle button and its labels are unchanged")
  assert.match(component, /dir=\{language === "ar" \? "rtl" : "ltr"\}/, "direction still follows the flow language")
})

test("T108: the provider contract the write-through relies on (persisted, page-wide)", () => {
  assert.match(provider, /setLanguage: handleSetLanguage/)
  assert.match(provider, /localStorage\.setItem\("language", lang\)/)
})

test("T108: the page renders the flow with no language override, so the site rules", () => {
  assert.match(page, /<SimpleEditorFlow \/>/)
})
