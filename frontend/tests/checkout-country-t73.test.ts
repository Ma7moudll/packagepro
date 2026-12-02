import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// T73 — the checkout form's default country. PackagePro ships to
// Egypt only (the user's stated goal); the form previously
// defaulted to "United States". Source pin (the page is a client
// component that cannot be node-rendered here): the default is
// Egypt, and no US default remains. The field itself stays an
// editable free-text input — only the default changed.
const page = readFileSync(new URL("../app/(shop)/checkout/page.tsx", import.meta.url), "utf8")

test("the checkout address defaults to Egypt", () => {
  assert.match(page, /country:\s*"Egypt"/)
  assert.ok(!/country:\s*"United States"/.test(page), "no US default remains")
})
