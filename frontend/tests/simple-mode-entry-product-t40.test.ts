// Batch T40 step 56 — a pre-chosen product in simple
// mode. The helper is plain logic (BEHAVIOURAL tests on
// the real function); the sidebar wiring is pinned at
// SOURCE level because the sidebar is a .tsx component
// the strip-types runner cannot import.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"
import { entryProductSlug } from "../lib/editor/simple-mode.ts"

test("the entry slug comes from the product parameter the editor page already reads", () => {
  assert.equal(entryProductSlug(new URLSearchParams("product=mailer_box&qty=100")), "mailer_box")
  assert.equal(entryProductSlug(new URLSearchParams("qty=100")), null)
  assert.equal(entryProductSlug(new URLSearchParams("product=")), null)
  assert.equal(entryProductSlug(new URLSearchParams("product=%20%20")), null)
  assert.equal(entryProductSlug(new URLSearchParams("")), null)
})

const here = dirname(fileURLToPath(import.meta.url))
const sidebar = readFileSync(join(here, "..", "components", "editor", "layout", "EditorRightSidebar.tsx"), "utf8")

test("the sidebar reads the entry slug from the URL and gates the picker swap on simple mode", () => {
  // Amended by Batch T41 step 63: the read is a plain
  // address-bar read gated on simple mode, not the
  // navigation hook (which step 56 used).
  assert.match(sidebar, /const entrySlug = simpleMode && typeof window !== "undefined"/)
  assert.match(sidebar, /entryProductSlug\(new URLSearchParams\(window\.location\.search\)\)/)
  assert.ok(!/useSearchParams/.test(sidebar), "the sidebar must not call useSearchParams")
  assert.match(sidebar, /\{simpleMode && entrySlug \? \(/)
  assert.match(sidebar, /data-entry-product="true"/)
})

test("the picker itself is untouched outside the swap (the select still renders in the other branch)", () => {
  // Amended by T221m: the category chips were removed by the
  // reviewer's Q1 decision (the select is the only product
  // chooser), so the chips assertion became an absence pin;
  // the select assertion is unchanged.
  assert.doesNotMatch(sidebar, /\{\/\* Category Filter \*\/\}/)
  assert.match(sidebar, /onValueChange=\{changeProduct\}/)
})
