import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createSignedFileResolver, localFileKey } from "../lib/files/signed-file.ts"

const ORIGIN = "http://localhost:3000"
function make() {
  let t = 1_000_000_000_000
  const calls: string[] = []
  let fail = false
  const r = createSignedFileResolver({
    apiOrigin: ORIGIN,
    now: () => t,
    toAbsolute: (p) => new URL(p, ORIGIN).href,
    sign: async (key) => {
      calls.push(key)
      if (fail) throw new Error("FILE_NOT_AVAILABLE")
      return { url: `/api/files/${key}?exp=${Math.floor(t / 1000) + 300}&sig=s${calls.length}`, expiresAt: Math.floor(t / 1000) + 300 }
    },
  })
  return { r, calls, advance: (ms: number) => { t += ms }, setFail: (v: boolean) => { fail = v } }
}

test("localFileKey recognises relative and API-origin file URLs only", () => {
  assert.equal(localFileKey("/api/files/samples/p/a.png", ORIGIN), "samples/p/a.png")
  assert.equal(localFileKey("http://localhost:3000/api/files/samples/p/a.png", ORIGIN), "samples/p/a.png")
  assert.equal(localFileKey("/api/files/samples/p/a.png?exp=1&sig=x", ORIGIN), "samples/p/a.png")
  assert.equal(localFileKey("https://bucket.s3.amazonaws.com/samples/p/a.png", ORIGIN), null)
  assert.equal(localFileKey("blob:http://x/1", ORIGIN), null)
  assert.equal(localFileKey("https://evil.example/api/files/samples/p/a.png", ORIGIN), null)
})

test("non-stored URLs pass through with no sign request", async () => {
  const { r, calls } = make()
  assert.deepEqual(await r.resolve("https://cdn.example/x.png"), { url: "https://cdn.example/x.png", expiresAt: null })
  assert.equal(calls.length, 0)
})

test("a stored file gets a signed absolute link; a second call reuses it inside its life", async () => {
  const { r, calls } = make()
  const a = await r.resolve("/api/files/samples/p/a.png")
  assert.match(a.url, /^http:\/\/localhost:3000\/api\/files\/samples\/p\/a\.png\?exp=\d+&sig=s1$/)
  const b = await r.resolve("/api/files/samples/p/a.png")
  assert.equal(b.url, a.url); assert.equal(calls.length, 1)
})

test("expiry: after the link is within 30s of expiring a NEW link is requested (permission re-checked)", async () => {
  const { r, calls, advance } = make()
  const a = await r.resolve("/api/files/samples/p/a.png")
  advance(269_000)
  assert.equal((await r.resolve("/api/files/samples/p/a.png")).url, a.url)
  advance(2_000)
  const c = await r.resolve("/api/files/samples/p/a.png")
  assert.notEqual(c.url, a.url); assert.equal(calls.length, 2)
})

test("a refused sign request throws and is not cached; the next call asks again", async () => {
  const { r, calls, setFail } = make()
  setFail(true)
  await assert.rejects(r.resolve("/api/files/samples/p/a.png"))
  setFail(false)
  assert.match((await r.resolve("/api/files/samples/p/a.png")).url, /sig=s2$/)
  assert.equal(calls.length, 2)
})

test("forget() forces a fresh link (image load failure)", async () => {
  const { r, calls } = make()
  const a = await r.resolve("/api/files/samples/p/a.png")
  r.forget("/api/files/samples/p/a.png")
  assert.notEqual((await r.resolve("/api/files/samples/p/a.png")).url, a.url); assert.equal(calls.length, 2)
})

test("concurrent resolves of one file share one sign request", async () => {
  const { r, calls } = make()
  await Promise.all([r.resolve("/api/files/s/a.png"), r.resolve("/api/files/s/a.png")])
  assert.equal(calls.length, 1)
})

// Source pins: every screen that shows stored files goes through the signed components.
const read = (p: string) => readFileSync(new URL("../" + p, import.meta.url), "utf8")
const consumers = [
  "app/(customer)/designs/page.tsx",
  "app/(customer)/designs/[id]/page.tsx",
  "app/(customer)/orders/[id]/approve/page.tsx",
  "app/(business)/manufacturer/samples/page.tsx",
  "app/admin/samples/page.tsx",
  "components/vendor/production-progress.tsx",
]
for (const f of consumers) {
  test(`consumer uses the signed components, no raw file <img>/<a> (source): ${f}`, () => {
    const s = read(f)
    assert.match(s, /components\/files\/SignedFile/)
    assert.doesNotMatch(s, /<img[^>]*src=\{(preview\.fileUrl|url)\}/)
    assert.doesNotMatch(s, /<a[^>]*href=\{(f\.fileUrl|proofFile\.fileUrl|url)\}/)
    assert.doesNotMatch(s, /<Image[^>]*src=\{url\}/)
  })
}
test("the client never logs a signed link (source)", () => {
  for (const f of ["lib/files/signed-file.ts", "lib/files/signed-file-client.ts", "components/files/SignedFile.tsx"]) assert.doesNotMatch(read(f), /console\./)
})

test("a stored-file link carries the signed URL as its href, resolved at render, and re-signs (source)", () => {
  const c = read("components/files/SignedFile.tsx")
  assert.match(c, /const linkHref = isStored \? s\.src \?\? undefined : href/)
  assert.match(c, /<a \{\.\.\.rest\} href=\{linkHref\}/)
  assert.doesNotMatch(c, /href=\{href\}/, "the raw stored path must never be the href")
  assert.match(c, /setTimeout\(\(\) => \{ signedFiles\.forget\(value\); void load\(\) \}, wait\)/)
  assert.match(c, /expiresAt\.current \* 1000 - 5_000 <= Date\.now\(\)/)
})
