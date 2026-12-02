// T160 sibling pages: a mount-effect that redirects to /login on !user must wait for the AuthProvider
// (Loyalty left this list when it became a public unpublished-notice page with no account state.)
// to finish restoring the stored session (it starts user = null, isLoading = true). Source pins only:
// no React render in this rig, so runtime behaviour is NOT proven here. Role checks and the /login
// destination are pinned unchanged.
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const ADMIN = `!user || user.role !== "ADMIN"`
const VENDOR = `!user || (user.role !== "MANUFACTURER" && user.role !== "ADMIN")`
const PAGES: Array<[string, string]> = [
  ["../app/admin/analytics/page.tsx", ADMIN],
  ["../app/admin/dashboard/page.tsx", ADMIN],
  ["../app/admin/inventory/page.tsx", ADMIN],
  ["../app/admin/page.tsx", ADMIN],
  ["../app/(business)/manufacturer/orders/[id]/page.tsx", VENDOR],
  ["../app/(business)/manufacturer/orders/page.tsx", VENDOR],
  ["../app/(business)/manufacturer/products/[id]/edit/page.tsx", VENDOR],
  ["../app/(business)/manufacturer/products/[id]/page.tsx", VENDOR],
  ["../app/(business)/manufacturer/products/new/page.tsx", VENDOR],
  ["../app/(business)/manufacturer/products/page.tsx", VENDOR],
  ["../app/(business)/manufacturer/quotes/page.tsx", VENDOR],
  ["../app/(marketing)/security/page.tsx", "!user"],
]
const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8")

test("12 pages: the login-redirect effect waits for auth loading, keeps its role check and destination", () => {
  assert.equal(PAGES.length, 12)
  for (const [path, cond] of PAGES) {
    const src = read(path)
    assert.ok(src.includes("const { user, isLoading: authLoading } = useAuth()"), `${path}: reads isLoading`)
    assert.equal(src.split('router.push("/login")').length - 1, 1, `${path}: exactly one /login redirect`)
    const push = src.indexOf('router.push("/login")')
    const start = src.lastIndexOf("useEffect(() => {\n", push)
    const effectHead = src.slice(start, push)
    assert.ok(effectHead.startsWith("useEffect(() => {\n    if (authLoading) return"), `${path}: wait is the first statement of the effect`)
    assert.ok(effectHead.includes(`if (${cond}) {`), `${path}: role/user condition unchanged`)
    const deps = /\n  \}, \[([^\]]*)\]\)/.exec(src.slice(push))
    assert.ok(deps && /\buser\b/.test(deps[1]) && /\bauthLoading\b/.test(deps[1]), `${path}: effect deps include authLoading`)
  }
})
