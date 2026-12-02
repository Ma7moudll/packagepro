// Batch T41 step 62 — the header's simple-mode hook is
// called unconditionally. SOURCE-LEVEL pins.

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const header = readFileSync(join(here, "..", "components", "editor", "layout", "EditorHeader.tsx"), "utf8")
const left = readFileSync(join(here, "..", "components", "editor", "layout", "EditorLeftSidebar.tsx"), "utf8")
const right = readFileSync(join(here, "..", "components", "editor", "layout", "EditorRightSidebar.tsx"), "utf8")

test("no editor component calls the store hook behind the flag", () => {
  for (const [name, src] of [["header", header], ["left sidebar", left], ["right sidebar", right]] as const) {
    assert.ok(!/editorSimpleModeEnabled\(\) && useDesignStore/.test(src), `${name} calls the hook conditionally`)
    assert.match(src, /const simpleModeStored = useDesignStore\(\(s\) => s\.ui\.simpleMode\)/)
    assert.match(src, /const simpleMode = editorSimpleModeEnabled\(\) && simpleModeStored/)
  }
})
