import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { safeRedirectPath } from "../lib/auth/safe-redirect.ts"

// T78 — the login redirect sanitiser. The table is the contract:
// only same-site relative paths survive; every off-site or
// scheme form falls back. Valid in-site paths — including the
// T74 return path — pass through byte-identical.

const CASES: Array<[string | null | undefined, string]> = [
  // valid in-site paths: unchanged
  ["/simple-editor", "/simple-editor"],
  ["/orders/abc-123", "/orders/abc-123"],
  ["/checkout?step=2", "/checkout?step=2"],
  ["/", "/"],
  // missing: fallback
  [null, "/"],
  [undefined, "/"],
  ["", "/"],
  // absolute URLs: rejected
  ["https://evil.example/phish", "/"],
  ["http://evil.example", "/"],
  // protocol-relative: rejected
  ["//evil.example/phish", "/"],
  ["///evil.example", "/"],
  // backslash forms (browsers treat \\ as /): rejected
  ["/\\evil.example", "/"],
  ["\\\\evil.example", "/"],
  ["/foo\\bar", "/"],
  // encoded forms: rejected after one decode
  ["%2F%2Fevil.example", "/"],
  ["%2f%2fevil.example", "/"],
  ["/%2Fevil.example", "/"],
  ["%5C%5Cevil.example", "/"],
  ["https%3A%2F%2Fevil.example", "/"],
  // non-http schemes: rejected
  ["javascript:alert(1)", "/"],
  ["data:text/html,<script>1</script>", "/"],
  ["vbscript:msgbox", "/"],
  // whitespace / control tricks: rejected
  ["  /simple-editor", "/"],
  ["/simple-editor\n", "/"],
  ["java\tscript:alert(1)", "/"],
]

test("safeRedirectPath: the input/output table", () => {
  for (const [input, expected] of CASES) {
    assert.equal(safeRedirectPath(input), expected, `input ${JSON.stringify(input)}`)
  }
})

test("a custom fallback is honoured (the signup hop drops bad values)", () => {
  assert.equal(safeRedirectPath("https://evil.example", ""), "")
  assert.equal(safeRedirectPath(null, ""), "")
  assert.equal(safeRedirectPath("/simple-editor", ""), "/simple-editor")
})

test("every redirect reader is wired through the helper", () => {
  const login = readFileSync(new URL("../app/(auth)/login/page.tsx", import.meta.url), "utf8")
  const signup = readFileSync(new URL("../app/(auth)/signup/page.tsx", import.meta.url), "utf8")
  const verify = readFileSync(new URL("../app/(auth)/verify-email/page.tsx", import.meta.url), "utf8")
  for (const [name, src] of [["login", login], ["signup", signup], ["verify-email", verify]] as const) {
    assert.ok(src.includes("safeRedirectPath"), `${name} must sanitise through the helper`)
  }
  assert.ok(
    !/router\.push\(callbackUrl\)/.test(login.replace(/safeRedirectPath\([^)]*\)/g, "")) ||
      login.includes("const callbackUrl = safeRedirectPath("),
    "the login push must use the sanitised value",
  )
})
