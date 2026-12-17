import { test } from "node:test"
import assert from "node:assert/strict"
import { register } from "node:module"

// T188m — T160 F-14: the legacy /api/health route disclosed deployment
// internals (process uptime, the NODE_ENV environment name, the package
// version, plus a services block whose database entry was set to
// "operational" by a block that never probed anything), and
// /api/db-status returned a fully mock database status (its own header
// comment and body note said so) with no in-repo caller.
//
// After this task:
//  - /api/health answers a minimal liveness body only — exactly
//    { status, timestamp } — because PLAN.md names this URL as the
//    deployment smoke target; no internal field survives.
//  - /api/db-status is retired the way this layer retires routes: a
//    single gone() handler answering 410 with
//    { success: false, error: "GONE", message: ... } for every method
//    (the template-family convention, 6 of the 9 retired stubs),
//    because nothing in the repo calls it.
//
// These tests run under plain node:test (no Next.js runtime), so the
// "next/server" import in the route files is stubbed with the same
// module.register() data: URL hooks idiom as the other route tests.
// The route files are imported unchanged.
const NEXT_SERVER_STUB = [
  "export const NextResponse = {",
  "  json: (body, init) => ({ body, status: init?.status ?? 200 }),",
  "};",
  "export class NextRequest {}",
].join("\n")

const HOOKS_SOURCE = [
  "export async function resolve(specifier, context, nextResolve) {",
  '  if (specifier === "next/server") return { url: "node:stub-next-server", shortCircuit: true };',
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

type Handler = () => Promise<{ body: Record<string, unknown>; status: number }>

const health = (await import("../app/api/health/route.ts")) as unknown as Record<
  string,
  Handler
>
const dbStatus = (await import("../app/api/db-status/route.ts")) as unknown as Record<
  string,
  Handler
>

const GONE_BODY = {
  success: false,
  error: "GONE",
  message: "Use the PackagePro backend API",
}

test("health: the named internal fields are absent from the response", async () => {
  const res = await health.GET()
  for (const field of [
    "environment",
    "version",
    "uptime",
    "services",
    "responseTime",
    "error",
  ]) {
    assert.equal(
      field in res.body,
      false,
      `health response must not contain ${field}`,
    )
  }
})

test("health: the surviving response is exactly the minimal liveness body", async () => {
  const res = await health.GET()
  assert.equal(res.status, 200)
  assert.deepEqual(Object.keys(res.body).sort(), ["status", "timestamp"])
  assert.equal(res.body.status, "healthy")
  assert.equal(typeof res.body.timestamp, "string")
  assert.ok(!Number.isNaN(Date.parse(res.body.timestamp as string)))
})

test("db-status: GET answers the retired 410 shape instead of the mock status", async () => {
  const res = await dbStatus.GET()
  assert.equal(res.status, 410)
  assert.deepEqual(res.body, GONE_BODY)
})

test("db-status: every exported method answers the retired 410 shape", async () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"]) {
    assert.equal(
      typeof dbStatus[method],
      "function",
      `db-status must export ${method} as the retired handler`,
    )
    const res = await dbStatus[method]()
    assert.equal(res.status, 410, `${method} status`)
    assert.deepEqual(res.body, GONE_BODY, `${method} body`)
  }
})

test("db-status: no mock status fields are present in the response", async () => {
  const res = await dbStatus.GET()
  for (const field of [
    "database",
    "statistics",
    "defaultUsers",
    "summary",
    "note",
  ]) {
    assert.equal(
      field in res.body,
      false,
      `db-status response must not contain ${field}`,
    )
  }
})
