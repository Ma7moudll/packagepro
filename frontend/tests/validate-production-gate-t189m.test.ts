import { test } from "node:test"
import assert from "node:assert/strict"
import { register } from "node:module"

// T189m — T160 F-15: the legacy /api/validate-production route returns
// the production-readiness issue and warning list (which named env
// variables are unset, whether the JWT secret is short, whether the
// deployment runs in production mode, whether the database URL names
// PostgreSQL — names and pass/fail states only, never a value).
//
// On the base its gate (route.ts:6-7) was:
//   process.env.NODE_ENV === "development" ||
//     request.headers.get("x-api-key") === process.env.PRODUCTION_API_KEY
// Two defects:
//  - the comparison was a plain === (not constant-time), and a
//    configured key that is set but EMPTY passed against an empty
//    x-api-key header ("" === "") — the gate opened with no secret
//    knowledge whenever the variable was exported with an empty value;
//  - the NODE_ENV=development branch served the readiness detail with
//    no key at all, in any non-production deployment (the middleware
//    only 410s this route in production builds).
//
// After this task the gate is the route's only behaviour change:
//  - an unset or empty configured key can never pass;
//  - the comparison is constant-time, following the repo's existing
//    idiom (length check, then timingSafeEqual over buffers — the
//    pattern backend/src/modules/files/file-access.ts uses);
//  - there is no development bypass: the key is required in every
//    NODE_ENV. No in-repo caller or documented workflow uses this
//    route (git grep evidence in the task report), so no caller
//    depends on the bypass; a local developer can still use the route
//    by setting PRODUCTION_API_KEY and sending the header.
// The response body and the checklist are unchanged.
//
// These tests run under plain node:test (no Next.js runtime), so the
// "next/server" import is stubbed with the same module.register()
// data: URL hooks idiom as the other route tests, and the
// "@/lib/production-checklist" import is mapped to the real lib file.
// The route file is imported unchanged. All keys and env values below
// are fixtures invented for this test; no real key or env value is
// read or used.
const NEXT_SERVER_STUB = [
  "export const NextResponse = {",
  "  json: (body, init) => ({ body, status: init?.status ?? 200 }),",
  "};",
  "export class NextRequest {}",
].join("\n")

const CHECKLIST_URL = new URL(
  "../lib/production-checklist.ts",
  import.meta.url,
).href

const HOOKS_SOURCE = [
  "export async function resolve(specifier, context, nextResolve) {",
  '  if (specifier === "next/server") return { url: "node:stub-next-server", shortCircuit: true };',
  '  if (specifier === "@/lib/production-checklist") return { url: ' +
    JSON.stringify(CHECKLIST_URL) +
    ", shortCircuit: true };",
  "  return nextResolve(specifier, context);",
  "}",
  "export async function load(url, context, nextLoad) {",
  '  if (url === "node:stub-next-server") {',
  "    return { format: \"module\", shortCircuit: true, source: " +
    JSON.stringify(NEXT_SERVER_STUB) +
    " };",
  "  }",
  "  return nextLoad(url, context);",
  "}",
].join("\n")

register(
  "data:text/javascript;base64," +
    Buffer.from(HOOKS_SOURCE).toString("base64"),
)

type HandlerResult = { body: Record<string, unknown>; status: number }
type Handler = (request: {
  headers: Headers
}) => Promise<HandlerResult>

const route = (await import(
  "../app/api/validate-production/route.ts"
)) as unknown as { GET: Handler }

const FIXTURE_KEY = "fixture-key-t189m-0123456789abcdef"
const WRONG_KEY_SAME_LENGTH = "fixture-key-t189m-0123456789abcde0"
const WRONG_KEY_OTHER_LENGTH = "fixture-wrong"

// Env values that make validateProductionReadiness() report ready, so
// the passing legs are deterministic. All fixtures.
const READY_ENV: Record<string, string> = {
  DATABASE_URL: "postgresql://fixture:fixture@127.0.0.1:5432/fixture",
  JWT_SECRET: "fixture-jwt-secret-0123456789abcdef0123456789",
  NEXT_PUBLIC_APP_URL: "http://127.0.0.1:3000",
  SMTP_HOST: "fixture.invalid",
  SMTP_USER: "fixture",
  SMTP_PASS: "fixture",
}

const TOUCHED_KEYS = [
  "NODE_ENV",
  "PRODUCTION_API_KEY",
  ...Object.keys(READY_ENV),
]

async function withEnv(
  patch: Record<string, string | null>,
  fn: () => Promise<void>,
): Promise<void> {
  const saved = new Map<string, string | undefined>()
  for (const key of TOUCHED_KEYS) saved.set(key, process.env[key])
  try {
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) delete process.env[key]
      else process.env[key] = value
    }
    await fn()
  } finally {
    for (const key of TOUCHED_KEYS) {
      const value = saved.get(key)
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

function requestWithKey(key: string | null): { headers: Headers } {
  const headers = new Headers()
  if (key !== null) headers.set("x-api-key", key)
  return { headers }
}

function assertDenied(res: HandlerResult): void {
  assert.equal(res.status, 401)
  assert.deepEqual(res.body, { error: "Unauthorized" })
}

function assertReadinessServed(res: HandlerResult): void {
  assert.equal(res.status, 200)
  assert.deepEqual(Object.keys(res.body).sort(), [
    "issues",
    "ready",
    "timestamp",
    "warnings",
  ])
  assert.equal(res.body.ready, true)
  assert.deepEqual(res.body.issues, [])
  assert.deepEqual(res.body.warnings, [])
}

test("gate: the correct key serves the readiness response (preservation control)", async () => {
  await withEnv(
    {
      NODE_ENV: "production",
      PRODUCTION_API_KEY: FIXTURE_KEY,
      ...READY_ENV,
    },
    async () => {
      assertReadinessServed(await route.GET(requestWithKey(FIXTURE_KEY)))
    },
  )
})

test("gate: a wrong key of the same length is denied (control)", async () => {
  await withEnv(
    {
      NODE_ENV: "production",
      PRODUCTION_API_KEY: FIXTURE_KEY,
      ...READY_ENV,
    },
    async () => {
      assert.equal(WRONG_KEY_SAME_LENGTH.length, FIXTURE_KEY.length)
      assertDenied(await route.GET(requestWithKey(WRONG_KEY_SAME_LENGTH)))
    },
  )
})

test("gate: a wrong key of a different length is denied (control)", async () => {
  await withEnv(
    {
      NODE_ENV: "production",
      PRODUCTION_API_KEY: FIXTURE_KEY,
      ...READY_ENV,
    },
    async () => {
      assertDenied(await route.GET(requestWithKey(WRONG_KEY_OTHER_LENGTH)))
    },
  )
})

test("gate: no header is denied when a key is configured", async () => {
  await withEnv(
    {
      NODE_ENV: "production",
      PRODUCTION_API_KEY: FIXTURE_KEY,
      ...READY_ENV,
    },
    async () => {
      assertDenied(await route.GET(requestWithKey(null)))
    },
  )
})

test("gate: an empty header is denied when a non-empty key is configured", async () => {
  await withEnv(
    {
      NODE_ENV: "production",
      PRODUCTION_API_KEY: FIXTURE_KEY,
      ...READY_ENV,
    },
    async () => {
      assertDenied(await route.GET(requestWithKey("")))
    },
  )
})

test("gate: a set-but-empty configured key never passes, even against an empty header", async () => {
  await withEnv(
    {
      NODE_ENV: "production",
      PRODUCTION_API_KEY: "",
      ...READY_ENV,
    },
    async () => {
      assertDenied(await route.GET(requestWithKey("")))
      assertDenied(await route.GET(requestWithKey(null)))
      assertDenied(await route.GET(requestWithKey(FIXTURE_KEY)))
    },
  )
})

test("gate: an unset configured key never passes (absent header)", async () => {
  await withEnv(
    {
      NODE_ENV: "production",
      PRODUCTION_API_KEY: null,
      ...READY_ENV,
    },
    async () => {
      assertDenied(await route.GET(requestWithKey(null)))
    },
  )
})

test("gate: an unset configured key never passes (empty header)", async () => {
  await withEnv(
    {
      NODE_ENV: "production",
      PRODUCTION_API_KEY: null,
      ...READY_ENV,
    },
    async () => {
      assertDenied(await route.GET(requestWithKey("")))
    },
  )
})

test("gate: an unset configured key never passes (literal 'undefined' header)", async () => {
  await withEnv(
    {
      NODE_ENV: "production",
      PRODUCTION_API_KEY: null,
      ...READY_ENV,
    },
    async () => {
      assertDenied(await route.GET(requestWithKey("undefined")))
    },
  )
})

test("gate: an unset configured key never passes (arbitrary header value)", async () => {
  await withEnv(
    {
      NODE_ENV: "production",
      PRODUCTION_API_KEY: null,
      ...READY_ENV,
    },
    async () => {
      assertDenied(await route.GET(requestWithKey(FIXTURE_KEY)))
    },
  )
})

test("gate: NODE_ENV=development no longer bypasses the key check", async () => {
  await withEnv(
    {
      NODE_ENV: "development",
      PRODUCTION_API_KEY: null,
      ...READY_ENV,
    },
    async () => {
      assertDenied(await route.GET(requestWithKey(null)))
    },
  )
})

test("gate: NODE_ENV=development with the correct key still serves the response", async () => {
  await withEnv(
    {
      NODE_ENV: "development",
      PRODUCTION_API_KEY: FIXTURE_KEY,
      ...READY_ENV,
    },
    async () => {
      const res = await route.GET(requestWithKey(FIXTURE_KEY))
      assert.equal(res.status, 200)
      assert.equal(res.body.ready, true)
      assert.deepEqual(res.body.issues, [])
      // The checklist itself flags the non-production mode; the gate
      // change does not touch the checklist.
      assert.deepEqual(res.body.warnings, [
        "Running in non-production mode",
      ])
    },
  )
})

test("response: the not-ready shape is unchanged when the gate passes", async () => {
  await withEnv(
    {
      NODE_ENV: "production",
      PRODUCTION_API_KEY: FIXTURE_KEY,
      DATABASE_URL: null,
      JWT_SECRET: null,
      NEXT_PUBLIC_APP_URL: null,
      SMTP_HOST: null,
      SMTP_USER: null,
      SMTP_PASS: null,
    },
    async () => {
      const res = await route.GET(requestWithKey(FIXTURE_KEY))
      assert.equal(res.status, 400)
      assert.equal(res.body.ready, false)
      assert.ok(Array.isArray(res.body.issues))
      assert.ok(
        (res.body.issues as string[]).some((issue) =>
          issue.includes("DATABASE_URL"),
        ),
        "issues still name the missing variables",
      )
      assert.deepEqual(Object.keys(res.body).sort(), [
        "issues",
        "ready",
        "timestamp",
        "warnings",
      ])
    },
  )
})
