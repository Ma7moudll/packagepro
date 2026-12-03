import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync, existsSync } from "node:fs"
import { resolve, dirname, isAbsolute, join } from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import vm from "node:vm"
import ts from "typescript"

// T220m — the priced total beside the header cart button
// (reviewer decision on the T215m study's Q4: YES — display
// relocation only). On the base, the editor header renders no
// price state at all: the resolved total / quote-required /
// unavailable states exist only in the right panel's footer
// (EditorRightSidebar, data-testid="editor-summary-total").
// The decision adds a second DISPLAY of the same resolved
// state beside the header's Add to Cart button. No price
// logic, calculation, resolution-hook internals, or data flow
// change: the header consumes the same hook the panel uses
// (useEditorPresetQuote) and maps its state through the
// display-only header-total module, which mirrors the panel
// footer's own rendering precedence and strings exactly.
//
// Leg kinds, labelled honestly:
// - BEHAVIOUR legs (1-6) run the REAL display module and the
//   REAL lib/money formatter (compiled with the same TS
//   loader technique as the store legs elsewhere on this
//   line) and assert the header text for each resolved state,
//   including parity with the panel's formatter call.
// - SOURCE-PIN legs (7-8) assert the header wiring the Node
//   runner cannot mount: the header calls the hook, feeds its
//   result to the mapping, and renders the result as a plain
//   non-interactive span placed before <AddToCart; and the
//   display module itself never resolves a price.
// - GUARD legs (9-10) pass on the base by design: the panel
//   footer and the cart button's disabled semantics are the
//   pre-existing behaviour the decision does not change.
// Failing-first on the base: lib/editor/header-total.ts does
// not exist and EditorHeader renders no header total, so
// legs 1-8 fail while the 9-10 guards pass — see the log.

const here = dirname(fileURLToPath(import.meta.url))
const read = (rel: string) => readFileSync(join(here, "..", rel), "utf8")

// Compile the actual display module and money formatter with
// the same TS import elision as the app (the face-placement-q4
// / text-immediate-3d-t219 loader technique).
function makeLoader() {
  const cache = new Map<string, { exports: any }>()
  const load = (file: string): any => {
    if (!existsSync(file) && existsSync(file + ".ts")) file += ".ts"
    const prior = cache.get(file)
    if (prior) return prior.exports
    const module = { exports: {} as any }
    cache.set(file, module)
    const nativeRequire = createRequire(file)
    const localRequire = (id: string) => {
      const target = id.startsWith("@/")
        ? resolve(id.slice(2))
        : id.startsWith(".")
          ? resolve(dirname(file), id)
          : null
      return target && isAbsolute(target) ? load(target) : nativeRequire(id)
    }
    const code = ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
    }).outputText
    const run = vm.runInThisContext(
      "(function(require,module,exports){" + code + "\n})",
      { filename: file },
    )
    run(localRequire, module, module.exports)
    return module.exports
  }
  return load
}

function loadAll() {
  const load = makeLoader()
  const root = join(here, "..")
  const headerTotal = load(join(root, "lib/editor/header-total.ts"))
  const money = load(join(root, "lib/money.ts"))
  return { headerTotal, money }
}

const QUOTE = { total: 1215, unit: 12.15, currency: "EGP" }
const DIGITS = /[0-9\u0660-\u0669\u06F0-\u06F9]/

test("1: priced state — the header text is the panel's own formatted total", () => {
  const { headerTotal, money } = loadAll()
  const d = headerTotal.headerTotalDisplay({ status: "ready", quote: QUOTE }, "en")
  assert.equal(d.kind, "total")
  // The panel footer renders formatMoney(quote.total,
  // quote.currency) — the header text must be that very call.
  assert.equal(d.text, money.formatMoney(QUOTE.total, QUOTE.currency))
  assert.ok(d.text.includes("1215.00"), "the resolved total is the text, not a placeholder")
})

test("2: quote-required (EN) — the existing wording, and no number anywhere", () => {
  const { headerTotal } = loadAll()
  const d = headerTotal.headerTotalDisplay({ status: "unpriced", quote: null }, "en")
  assert.equal(d.kind, "quote-required")
  assert.equal(d.text, "Quote required")
  assert.ok(!DIGITS.test(d.text), "no digit may leak into the quote-required state")
})

test("3: quote-required (AR) — the existing Arabic wording, and no number anywhere", () => {
  const { headerTotal } = loadAll()
  const d = headerTotal.headerTotalDisplay({ status: "unpriced", quote: null }, "ar")
  assert.equal(d.kind, "quote-required")
  assert.equal(d.text, "يتطلب عرض سعر")
  assert.ok(!DIGITS.test(d.text), "no digit may leak into the quote-required state")
})

test("4: unavailable state — the panel's existing wording in both languages, no number", () => {
  const { headerTotal } = loadAll()
  const en = headerTotal.headerTotalDisplay({ status: "error", quote: null }, "en")
  assert.equal(en.kind, "unavailable")
  assert.equal(en.text, "Price unavailable")
  assert.ok(!DIGITS.test(en.text))
  const ar = headerTotal.headerTotalDisplay({ status: "error", quote: null }, "ar")
  assert.equal(ar.kind, "unavailable")
  assert.equal(ar.text, "السعر غير متاح")
  assert.ok(!DIGITS.test(ar.text))
})

test("5: loading precedence mirrors the panel — pending ellipsis only while no quote exists", () => {
  const { headerTotal, money } = loadAll()
  const pending = headerTotal.headerTotalDisplay({ status: "loading", quote: null }, "en")
  assert.equal(pending.kind, "pending")
  assert.equal(pending.text, "…")
  // With a quote already resolved, the panel keeps showing the
  // total while a re-resolution is in flight; so does the header.
  const resolved = headerTotal.headerTotalDisplay({ status: "loading", quote: QUOTE }, "en")
  assert.equal(resolved.kind, "total")
  assert.equal(resolved.text, money.formatMoney(QUOTE.total, QUOTE.currency))
})

test("6: a ready state with no quote falls to the unavailable wording (panel else-branch parity)", () => {
  const { headerTotal } = loadAll()
  const d = headerTotal.headerTotalDisplay({ status: "ready", quote: null }, "en")
  assert.equal(d.kind, "unavailable")
  assert.equal(d.text, "Price unavailable")
})

test("7: source pin — the header consumes the hook and renders its mapped state beside the cart button, non-interactively", () => {
  const header = read("components/editor/layout/EditorHeader.tsx")
  assert.ok(/import\s*\{\s*useEditorPresetQuote\s*\}\s*from\s*"@\/lib\/editor\/hooks\/useEditorPresetQuote"/.test(header),
    "EditorHeader imports the same resolution hook the panel uses")
  assert.ok(/const pricing = useEditorPresetQuote\(\)/.test(header),
    "EditorHeader calls the hook with no override (the panel's own call shape)")
  assert.ok(/headerTotalDisplay\(pricing, language\)/.test(header),
    "the rendered text comes from the display mapping fed with the hook's result — not a literal or a second resolution")
  const totalAt = header.indexOf('data-testid="editor-header-total"')
  assert.ok(totalAt > -1, "the header total element exists")
  const cartAt = header.indexOf("<AddToCart")
  assert.ok(cartAt > -1 && totalAt < cartAt, "the total is placed beside (immediately before) the header AddToCart")
  const openStart = header.lastIndexOf("<span", totalAt)
  const openEnd = header.indexOf(">", totalAt)
  const openTag = header.slice(openStart, openEnd + 1)
  assert.ok(openStart > -1 && openTag.includes('data-testid="editor-header-total"'),
    "the header total is a plain span")
  assert.ok(!/onClick|tabIndex|role=/.test(openTag),
    "the header total is non-interactive: no click handler, no tab stop, no widget role")
})

test("8: source pin — the display module resolves nothing itself", () => {
  const mod = read("lib/editor/header-total.ts")
  for (const banned of ["requestEditorPriceQuote", "requestEditorPresetQuote", "apiPost", "apiGet", "fetch("]) {
    assert.ok(!mod.includes(banned), `header-total.ts must not call ${banned} — display only`)
  }
  assert.ok(/from\s*"\.\.\/money"/.test(mod) && mod.includes("formatMoney"),
    "the total text comes from the one money formatter")
})

test("9 (guard): the panel footer still renders the same states from the same call", () => {
  const sidebar = read("components/editor/layout/EditorRightSidebar.tsx")
  assert.ok(sidebar.includes('data-testid="editor-summary-total"'), "the panel total element is untouched")
  assert.ok(sidebar.includes("formatMoney(quote.total, quote.currency)"), "the panel's formatter call is untouched")
  assert.ok(sidebar.includes('"Quote required"') || sidebar.includes("Quote required"), "the panel's quote-required wording stands")
  assert.ok(sidebar.includes("Price unavailable"), "the panel's unavailable wording stands")
})

test("10 (guard): the cart button's disabled semantics and header wiring are unchanged", () => {
  const addToCart = read("components/design-editor/checkout/AddToCart.tsx")
  assert.ok(/<Button disabled=\{unpriced\}/.test(addToCart),
    "the cart trigger still disables exactly on the unpriced state")
  const header = read("components/editor/layout/EditorHeader.tsx")
  assert.ok(header.includes("quoteRequired={customQuote}"), "the header still passes the policy flag to AddToCart as before")
})
