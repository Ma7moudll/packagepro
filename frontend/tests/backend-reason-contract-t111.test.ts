/**
 * Contract check between the backend reason registry (backend/src/utils/error-reasons.ts)
 * and the frontend REASON_ERROR_MESSAGES table. Reads the backend file as text, so the
 * two lists cannot drift apart silently: every backend reason has a frontend row (EN and
 * AR) and every frontend row names a real backend reason.
 */
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ApiClientError, apiGet, REASON_ERROR_MESSAGES } from "../lib/api/client.ts"

const src = readFileSync(new URL("../../backend/src/utils/error-reasons.ts", import.meta.url), "utf8")
const block = src.slice(src.indexOf("ERROR_REASONS"), src.indexOf("ERROR_REASON_STATUS") > 0 ? src.indexOf("ERROR_REASON_STATUS") : undefined)
const backendReasons = [...block.matchAll(/^\s+([A-Z][A-Z0-9_]+):\s*'\1'/gm)].map((m) => m[1]).sort()

test("the backend registry is parsed (28 reasons)", () => {
  assert.equal(backendReasons.length, 28)
})

test("every backend reason has a frontend row, and every row is a backend reason", () => {
  assert.deepEqual(Object.keys(REASON_ERROR_MESSAGES).sort(), backendReasons)
  for (const r of backendReasons) {
    assert.ok(REASON_ERROR_MESSAGES[r].en.length > 0 && REASON_ERROR_MESSAGES[r].ar.length > 0, r)
  }
})

test("a real backend reason in a 4xx envelope reaches the customer as its row, through the client", async () => {
  for (const r of backendReasons) {
    const original = globalThis.fetch
    globalThis.fetch = (async () => ({ ok: false, status: 409, json: async () => ({ success: false, error: "CONFLICT", message: "raw english", reason: r }) })) as unknown as typeof fetch
    try {
      await apiGet("/x")
      assert.fail("should throw")
    } catch (e) {
      assert.ok(e instanceof ApiClientError)
      assert.equal((e as ApiClientError).reason, r)
      assert.ok(!(e as ApiClientError).message.includes(r), "no raw token")
      assert.equal((e as ApiClientError).message, REASON_ERROR_MESSAGES[r].en === (e as ApiClientError).message ? REASON_ERROR_MESSAGES[r].en : REASON_ERROR_MESSAGES[r].ar)
    } finally {
      globalThis.fetch = original
    }
  }
})
