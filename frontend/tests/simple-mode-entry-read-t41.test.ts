// Batch T41 step 63 — the entry slug is read only in
// simple mode. SOURCE-LEVEL pins.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const sidebar = readFileSync(join(here, "..", "components", "editor", "layout", "EditorRightSidebar.tsx"), "utf8")

test("the sidebar contains no navigation hook and reads the address bar only under simple mode", () => {
  assert.ok(!/useSearchParams|next\/navigation/.test(sidebar))
  assert.match(sidebar, /const entrySlug = simpleMode && typeof window !== "undefined"\s*\n\s*\? entryProductSlug\(new URLSearchParams\(window\.location\.search\)\)\s*\n\s*: null/)
})
