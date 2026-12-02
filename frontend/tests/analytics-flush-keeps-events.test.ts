import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const src = readFileSync(new URL("../lib/analytics/analytics-service.ts", import.meta.url), "utf8")

test("flushEvents does not post to the retired batch route or clear stored events", () => {
  const body = src.slice(src.indexOf("async flushEvents()"), src.indexOf("// Singleton instance"))
  assert.ok(body.length > 0)
  assert.doesNotMatch(body, /fetch\(/)
  assert.doesNotMatch(body, /analytics\/batch/)
  assert.doesNotMatch(body, /storageRemove\(/)
})
