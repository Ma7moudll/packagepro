/** Drives the REAL app/api/auth/signup/route.ts POST with a stubbed backend fetch. */
import { test, before } from "node:test"
import assert from "node:assert/strict"
import { register } from "node:module"

let POST: (req: Request) => Promise<Response>
before(async () => {
  const hook = `export async function resolve(s, c, n) {
    if (s === "next/server") return n("next/server.js", c)
    if (s.startsWith("@/")) return n(${JSON.stringify(new URL("../", import.meta.url).href)} + s.slice(2) + ".ts", c)
    return n(s, c)
  }`
  register("data:text/javascript," + encodeURIComponent(hook), import.meta.url)
  POST = (await import("../app/api/auth/signup/route.ts")).POST as never
})

async function call(backend: { ok: boolean; status: number; json: () => Promise<unknown> } | "THROW") {
  const real = globalThis.fetch
  globalThis.fetch = (async () => { if (backend === "THROW") throw new TypeError("fetch failed"); return backend }) as never
  try {
    const res = await POST(new Request("http://x/api/auth/signup", { method: "POST", body: JSON.stringify({ email: "a@b.co", password: "12345678", name: "A", role: "CUSTOMER" }) }))
    return { status: res.status, body: (await res.json()) as Record<string, unknown> }
  } finally { globalThis.fetch = real }
}

test("real route: backend 409 envelope -> code forwarded", async () => {
  const r = await call({ ok: false, status: 409, json: async () => ({ success: false, error: "EMAIL_ALREADY_EXISTS", message: "m" }) })
  assert.equal(r.status, 409); assert.equal(r.body.error, "EMAIL_ALREADY_EXISTS")
})
test("real route: non-JSON backend body -> 500 'Internal server error', no code, no raw text", async () => {
  const r = await call({ ok: false, status: 502, json: async () => { throw new SyntaxError("Unexpected token <") } })
  assert.equal(r.status, 500); assert.equal(r.body.error, undefined); assert.equal(r.body.message, "Internal server error")
})
test("real route: backend unreachable -> 500, no code", async () => {
  const r = await call("THROW")
  assert.equal(r.status, 500); assert.equal(r.body.error, undefined)
})
test("real route: hostile code shape is not forwarded", async () => {
  const r = await call({ ok: false, status: 400, json: async () => ({ error: "<b>x</b>", message: "y" }) })
  assert.equal(r.body.error, undefined)
})
