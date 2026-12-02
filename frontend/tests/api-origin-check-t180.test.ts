/**
 * T180 — same-origin check for cookie-authenticated legacy routes
 * (audit finding F-12).
 *
 * The legacy /api layer's cookie-authenticated routes (the 46 route files
 * whose identity comes from the `pp_access_token` session cookie via
 * lib/session.ts `auth()`) relied on SameSite=Lax as their only CSRF
 * barrier: no Origin check existed anywhere in the frontend API layer.
 * frontend/middleware.ts now rejects a state-changing request (POST, PUT,
 * PATCH, DELETE) that presents the session cookie with an Origin header
 * that does not match the request's own origin. Behaviour pinned here:
 *
 *  (i)   mismatched Origin + session cookie + POST  -> 403 (the symptom;
 *        on the base code this passed through to the route)
 *  (ii)  matching Origin                            -> passes (control)
 *  (iii) no Origin header                           -> passes (control;
 *        non-browser clients send no Origin and are not CSRF vectors —
 *        browsers always send Origin on state-changing requests)
 *  (iv)  GET with a mismatched Origin               -> passes (control;
 *        safe methods are untouched)
 *  (v)   an Authorization-header request (no cookie) with a mismatched
 *        Origin                                    -> passes (control;
 *        header-authenticated routes are out of scope — a request that
 *        carries no ambient cookie has nothing for CSRF to ride on)
 *  (vi)  PUT / PATCH / DELETE with mismatched Origin + cookie -> 403
 *  (vii) production is unchanged: the structural 410 still wins (the
 *        check sits behind it and is unreachable there), and the exact
 *        GET /api/stats allowlist still passes — T161 regression controls
 *  plus: no cookie at all -> passes (no ambient authority in the request);
 *        cookie + Authorization header -> still checked (the cookie is
 *        the ambient credential a cross-site request can ride on);
 *        Origin "null" (sandboxed contexts) -> 403 (fail closed);
 *        Referer is not consulted (a mismatched Referer with no Origin
 *        still passes — Origin is the check, Referer is not a fallback).
 *
 * Runs under plain node:test with "next/server" stubbed via
 * module.register() hooks — the same technique as legacy-auth-t161.test.ts.
 * Auth is mocked throughout (a dummy cookie value); no network, no real
 * account, no real token.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { register } from "node:module"

const FRONTEND_DIR = new URL("../", import.meta.url).pathname

const NEXT_SERVER_STUB = [
  "export class NextResponse {",
  "  constructor(body, init) { this.body = body; this.status = init?.status ?? 200; this.headers = init?.headers }",
  "  static json(body, init) { return { body, status: init?.status ?? 200, headers: init?.headers, isNext: false } }",
  "  static next() { return { body: null, status: 200, isNext: true } }",
  "}",
  "export class NextRequest {}",
].join("\n")

const HOOKS_SOURCE = [
  "export async function resolve(specifier, context, nextResolve) {",
  '  if (specifier === "next/server") return { url: "node:stub-next-server", shortCircuit: true };',
  '  if (specifier.startsWith("@/")) {',
  '    const rel = specifier.slice(2);',
  '    const withExt = /\\.(ts|tsx|js|mjs)$/.test(rel) ? rel : rel + ".ts";',
  `    return { url: "file://" + ${JSON.stringify(FRONTEND_DIR)} + withExt, shortCircuit: true };`,
  "  }",
  '  if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\\.(ts|tsx|js|mjs|json)$/.test(specifier)) {',
  '    return { url: new URL(specifier + ".ts", context.parentURL).href, shortCircuit: true };',
  "  }",
  "  return nextResolve(specifier, context);",
  "}",
  "export async function load(url, context, nextLoad) {",
  '  if (url === "node:stub-next-server") return { format: "module", shortCircuit: true, source: ' +
    JSON.stringify(NEXT_SERVER_STUB) +
    " };",
  "  return nextLoad(url, context);",
  "}",
].join("\n")

register(
  "data:text/javascript;base64," + Buffer.from(HOOKS_SOURCE).toString("base64"),
)

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const gate = (await import("../middleware.ts")) as any

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const OWN_ORIGIN = "http://localhost:3001"
const FOREIGN_ORIGIN = "https://evil.example"
const COOKIE_ROUTE = "/api/projects"
const BEARER_ROUTE = "/api/ecommerce/orders"

interface ReqOpts {
  origin?: string
  referer?: string
  cookie?: boolean
  authorization?: boolean
}

function req(method: string, pathname: string, opts: ReqOpts = {}) {
  const headers = new Headers()
  if (opts.origin !== undefined) headers.set("origin", opts.origin)
  if (opts.referer !== undefined) headers.set("referer", opts.referer)
  if (opts.cookie) headers.set("cookie", "pp_access_token=dummy-cookie-value")
  if (opts.authorization) headers.set("authorization", "Bearer dummy-token")
  return {
    method,
    url: `${OWN_ORIGIN}${pathname}`,
    nextUrl: { pathname },
    headers,
  }
}

function withEnv<T>(env: Record<string, string | undefined>, fn: () => T): T {
  const mutableEnv = process.env as Record<string, string | undefined>
  const saved: Record<string, string | undefined> = {}
  for (const key of Object.keys(env)) {
    saved[key] = mutableEnv[key]
    if (env[key] === undefined) delete mutableEnv[key]
    else mutableEnv[key] = env[key]
  }
  try {
    return fn()
  } finally {
    for (const key of Object.keys(env)) {
      if (saved[key] === undefined) delete mutableEnv[key]
      else mutableEnv[key] = saved[key]
    }
  }
}

const dev = <T,>(fn: () => T): T => withEnv({ NODE_ENV: "development" }, fn)
const prod = <T,>(fn: () => T): T => withEnv({ NODE_ENV: "production" }, fn)

// ---------------------------------------------------------------------------
// (i) The symptom: cross-origin state-changing cookie requests pass on base
// ---------------------------------------------------------------------------

test("origin check: POST + session cookie + mismatched Origin is rejected 403", () => {
  const res = dev(() =>
    gate.middleware(req("POST", COOKIE_ROUTE, { cookie: true, origin: FOREIGN_ORIGIN })),
  )
  assert.equal(res.isNext, false, "cross-origin cookie POST must not pass through")
  assert.equal(res.status, 403)
  assert.equal(res.body.success, false)
  assert.equal(typeof res.body.error, "string")
})

test("origin check: PUT + session cookie + mismatched Origin is rejected 403", () => {
  const res = dev(() =>
    gate.middleware(req("PUT", COOKIE_ROUTE, { cookie: true, origin: FOREIGN_ORIGIN })),
  )
  assert.equal(res.isNext, false)
  assert.equal(res.status, 403)
})

test("origin check: PATCH + session cookie + mismatched Origin is rejected 403", () => {
  const res = dev(() =>
    gate.middleware(req("PATCH", COOKIE_ROUTE, { cookie: true, origin: FOREIGN_ORIGIN })),
  )
  assert.equal(res.isNext, false)
  assert.equal(res.status, 403)
})

test("origin check: DELETE + session cookie + mismatched Origin is rejected 403", () => {
  const res = dev(() =>
    gate.middleware(req("DELETE", COOKIE_ROUTE, { cookie: true, origin: FOREIGN_ORIGIN })),
  )
  assert.equal(res.isNext, false)
  assert.equal(res.status, 403)
})

test("origin check: Origin 'null' + session cookie + POST is rejected 403 (fail closed)", () => {
  const res = dev(() =>
    gate.middleware(req("POST", COOKIE_ROUTE, { cookie: true, origin: "null" })),
  )
  assert.equal(res.isNext, false)
  assert.equal(res.status, 403)
})

test("origin check: cookie + Authorization header + mismatched Origin is still rejected (the cookie is the ambient credential)", () => {
  const res = dev(() =>
    gate.middleware(
      req("POST", COOKIE_ROUTE, { cookie: true, authorization: true, origin: FOREIGN_ORIGIN }),
    ),
  )
  assert.equal(res.isNext, false)
  assert.equal(res.status, 403)
})

// ---------------------------------------------------------------------------
// Controls: legitimate and out-of-scope requests pass on base and branch
// ---------------------------------------------------------------------------

test("origin check: POST + session cookie + matching Origin passes (control)", () => {
  const res = dev(() =>
    gate.middleware(req("POST", COOKIE_ROUTE, { cookie: true, origin: OWN_ORIGIN })),
  )
  assert.equal(res.isNext, true)
})

test("origin check: POST + session cookie + no Origin passes (control — non-browser clients send none)", () => {
  const res = dev(() => gate.middleware(req("POST", COOKIE_ROUTE, { cookie: true })))
  assert.equal(res.isNext, true)
})

test("origin check: GET + session cookie + mismatched Origin passes (control — safe methods untouched)", () => {
  const res = dev(() =>
    gate.middleware(req("GET", COOKIE_ROUTE, { cookie: true, origin: FOREIGN_ORIGIN })),
  )
  assert.equal(res.isNext, true)
})

test("origin check: POST to a Bearer route + Authorization header + mismatched Origin passes (control — header routes out of scope)", () => {
  const res = dev(() =>
    gate.middleware(req("POST", BEARER_ROUTE, { authorization: true, origin: FOREIGN_ORIGIN })),
  )
  assert.equal(res.isNext, true)
})

test("origin check: POST + mismatched Origin but no cookie and no header passes (control — no ambient authority in the request)", () => {
  const res = dev(() =>
    gate.middleware(req("POST", COOKIE_ROUTE, { origin: FOREIGN_ORIGIN })),
  )
  assert.equal(res.isNext, true)
})

test("origin check: mismatched Referer with no Origin passes (Referer is not consulted)", () => {
  const res = dev(() =>
    gate.middleware(
      req("POST", COOKIE_ROUTE, { cookie: true, referer: `${FOREIGN_ORIGIN}/page` }),
    ),
  )
  assert.equal(res.isNext, true)
})

// ---------------------------------------------------------------------------
// (vii) Production shape is unchanged (T161 regression controls)
// ---------------------------------------------------------------------------

test("origin check: production still 410s a cross-origin cookie POST (the gate wins; the check is unreachable there)", () => {
  const res = prod(() =>
    gate.middleware(req("POST", COOKIE_ROUTE, { cookie: true, origin: FOREIGN_ORIGIN })),
  )
  assert.equal(res.status, 410)
  assert.equal(res.isNext, false)
})

test("origin check: production GET /api/stats allowlist still passes (control)", () => {
  const res = prod(() => gate.middleware(req("GET", "/api/stats", {})))
  assert.equal(res.isNext, true)
})

test("origin check: production POST /api/stats still 410s (control)", () => {
  const res = prod(() =>
    gate.middleware(req("POST", "/api/stats", { cookie: true, origin: FOREIGN_ORIGIN })),
  )
  assert.equal(res.status, 410)
})
