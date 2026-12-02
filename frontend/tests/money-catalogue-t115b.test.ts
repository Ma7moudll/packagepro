// T115b — the catalogue pages and the admin money text fold
// into the shared formatMoney (T115). The pages and the
// money component are .tsx and cannot be imported by this
// runner, so their wiring is pinned by source, the shared
// formatter's contract is pinned behaviourally, and the
// rendered output is proven by the T115b rig (see the
// report). moneyText's own output is rig-proven for the
// same reason.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { formatMoney, formatMoneyPlain } from "../lib/money.ts"

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8")

test("T115b: the catalogue pages use the shared formatter — no local Intl currency formatter remains", () => {
  const list = read("../app/(shop)/products/page.tsx")
  assert.match(list, /import \{ formatMoney \} from "@\/lib\/money"/, "list imports the shared formatter")
  assert.doesNotMatch(list, /Intl\.NumberFormat\("en", \{\s*style: "currency"/, "list: the Intl currency formatter is gone")
  assert.doesNotMatch(list, /function formatMoney\(value/, "list: the local shadow formatter is deleted")
  const detail = read("../app/(shop)/products/[id]/page.tsx")
  assert.match(detail, /import \{ formatMoney \} from "@\/lib\/money"/, "detail imports the shared formatter")
  assert.doesNotMatch(detail, /fmtMoney/, "detail: every fmtMoney call site is folded")
  assert.doesNotMatch(detail, /Intl\.NumberFormat\("en", \{\s*style: "currency"/, "detail: the Intl currency formatter is gone")
})

test("T115b: moneyText delegates the amount shape to the shared formatter", () => {
  const money = read("../components/admin/money.tsx")
  assert.match(money, /import \{ formatMoney \} from "@\/lib\/money"/, "money.tsx imports the shared formatter")
  assert.match(money, /return formatMoney\(value, code\)/, "a recognised currency renders through formatMoney")
  assert.doesNotMatch(money, /toLocaleString\(language === "ar" \? "ar-EG"/, "the locale-grouped, Arabic-Indic formatting is gone")
  assert.match(money, /عملة غير معروفة/, "the unknown-currency label survives (the shared formatter has no such case)")
})

test("T115b: catalogue-shaped values through the shared formatter (the before/after contract)", () => {
  // Before (Intl "en", style currency): "EGP 150.00",
  // "EGP 4,000.50", "EGP 5,750.00" — prefix code, grouping.
  // T115b addition (flagged pin update): the value pins
  // move to formatMoneyPlain; formatMoney returns the
  // LTR-isolated rendering form of the same strings.
  assert.equal(formatMoneyPlain(150), "150.00 EGP")
  assert.equal(formatMoneyPlain(4000.5), "4000.50 EGP")
  assert.equal(formatMoneyPlain(5750), "5750.00 EGP")
  assert.equal(formatMoneyPlain(191.67), "191.67 EGP")
  assert.equal(formatMoney(150), "\u2066150.00 EGP\u2069")
  assert.equal(formatMoney(null as unknown as number), "—", "a missing price is the shared dash (detail page's null case)")
  assert.equal(formatMoney(undefined as unknown as number), "—")
})

test("T115b: the VAT rate edge is documented where the normaliser lives", () => {
  const tax = read("../lib/admin/tax-settings.ts")
  assert.match(tax, /exactly 1[\s\S]{0,200}100%/, "a rate of exactly 1 reads as 100% — documented")
  assert.match(tax, /below 1[\s\S]{0,200}decimal/, "a percent below 1 reads as a decimal — documented")
})
