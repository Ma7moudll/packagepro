/**
 * T222m — hide the loyalty and wallet surfaces from the live
 * site (reviewer decision, approved 2026-12-04 02:37).
 * HIDE, DO NOT DELETE: the underlying code stays in the tree,
 * unused; the routes stop being publicly reachable.
 *
 * The census this pins (measured on the base, 79f60567):
 * - LOYALTY has exactly one public surface on this tree: the
 *   /loyalty route (app/(marketing)/loyalty/page.tsx), which
 *   rendered the shared UnpublishedNotice with HTTP 200.
 *   There are NO entry points to it: navbar, footer, the
 *   customer account sidebar, the sitemap's static list and
 *   the SEO helpers contain no /loyalty reference (tree-wide
 *   grep; the only other "loyalty" hits are the loyalty CARD
 *   print product, a different thing, and the retired
 *   /api/loyalty 410 stub, already unreachable in production
 *   and out of scope here).
 * - WALLET has no surface at all on this tree: no route, no
 *   page, no account-area section, no link, no sitemap or
 *   metadata entry (full route inventory + tree-wide grep).
 *   The remaining "wallet" strings are a Lucide icon in the
 *   editor's icon library and a notification icon mapping —
 *   design assets, not a wallet surface.
 *
 * The gate has two layers, because of a behaviour measured
 * on this tree (Next 15.5, production build): a page calling
 * notFound() renders the site's not-found UI but answers
 * HTTP 200 here (the root app/loading.tsx boundary streams
 * the shell before the page segment resolves; a
 * force-dynamic variant measured identically), while an
 * unmatched route answers a real 404. So the loyalty page
 * calls notFound() before its render (the in-page gate: the
 * page can never render its content), and next.config.js
 * rewrites /loyalty to /retired/loyalty — a path with no
 * route — which is what makes the route resolve to the
 * site's existing 404 behaviour (app/not-found.tsx, real
 * 404 status), URL unchanged, no redirect, no new copy.
 * The rewrite sits in beforeFiles: a plain-array rewrite
 * lands in afterFiles and never fires for a path that has
 * a filesystem route (measured: the first attempt answered
 * 200); beforeFiles is checked first.
 * The page's own code (the UnpublishedNotice render and its
 * explanatory comment) stays in the file below the gate,
 * intact and unused, so the surface can return by removing
 * the gate and the rewrite.
 *
 * Leg kinds, labelled honestly:
 * - GATE leg (1) FAILS on the base: no notFound() call exists
 *   there; the page renders with HTTP 200.
 * - RETAINED leg (2) is a guard: it passes on the base by
 *   design and pins that the fix hides rather than deletes.
 * - CENSUS legs (3-5) are guards: the entry points, sitemap
 *   entries and wallet surface they pin absent were already
 *   absent on the base; they exist so a future change that
 *   re-advertises either surface fails loudly.
 * - 404 TARGET leg (6) is a guard pinning that the gate's
 *   destination (the site not-found page) exists.
 * The behavioural half of the gate proof (real HTTP 404 +
 * the rendered not-found UI, EN and AR) is the browser rig
 * against the production build — see the T222m report.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync, existsSync, readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const here = dirname(fileURLToPath(import.meta.url))
const read = (rel: string) => readFileSync(join(here, "..", rel), "utf8")

const loyaltyPage = read("app/(marketing)/loyalty/page.tsx")
const navbar = read("components/layout/navbar.tsx")
const footer = read("components/layout/footer.tsx")
const customerSidebar = read("components/customer/sidebar.tsx")
const sitemap = read("app/api/sitemap.xml/route.tsx")

test("T222m gate: the loyalty page calls notFound() before any render", () => {
  assert.match(
    loyaltyPage,
    /import \{ notFound \} from "next\/navigation"/,
    "the page imports notFound from next/navigation",
  )
  // Anchor on the call as the component's first statement, not
  // on any mention of notFound() in comments or the import.
  const gateMatch = loyaltyPage.match(
    /export default function LoyaltyPage\(\) \{\s*notFound\(\)/,
  )
  const gateAt = gateMatch ? gateMatch.index! + gateMatch[0].length : -1
  const renderAt = loyaltyPage.indexOf("return <UnpublishedNotice")
  assert.ok(gateMatch, "the page invokes notFound() as its first statement")
  // The status half of the gate: the config rewrite that makes
  // /loyalty answer with the site's real 404 (see header note).
  const config = read("next.config.js")
  assert.match(
    config,
    /beforeFiles: \[\s*\{\s*source: '\/loyalty',\s*destination: '\/retired\/loyalty'/,
    "next.config.js rewrites /loyalty to the route-less /retired/loyalty in beforeFiles",
  )
  assert.ok(renderAt >= 0, "the retained render is still present (leg 2)")
  assert.ok(
    gateAt < renderAt,
    "the gate runs before the render, so the route resolves to the site 404",
  )
})

test("T222m retained: the loyalty page's own code stays in the tree, unused", () => {
  // Hide-not-delete: the render and its original explanatory
  // comment remain in the file below the gate, so the surface
  // can return by removing the gate call alone.
  assert.match(loyaltyPage, /return <UnpublishedNotice what="loyalty" \/>/)
  assert.match(loyaltyPage, /No loyalty program exists in the backend/)
  assert.match(
    loyaltyPage,
    /import \{ UnpublishedNotice \} from "@\/components\/content\/unpublished-notice"/,
  )
})

test("T222m census: no nav, footer or account entry point advertises loyalty or wallet", () => {
  for (const [name, src] of [
    ["navbar", navbar],
    ["footer", footer],
    ["customer sidebar", customerSidebar],
  ] as const) {
    assert.equal(src.includes('"/loyalty"'), false, `${name}: no /loyalty link`)
    assert.equal(src.includes('"/wallet"'), false, `${name}: no /wallet link`)
    assert.equal(src.includes("href=\"/loyalty"), false, `${name}: no /loyalty href`)
    assert.equal(src.includes("href=\"/wallet"), false, `${name}: no /wallet href`)
  }
})

test("T222m census: the sitemap does not advertise loyalty or wallet", () => {
  assert.equal(sitemap.includes("/loyalty"), false)
  assert.equal(sitemap.includes("/wallet"), false)
})

test("T222m census: no wallet route exists anywhere under app/", () => {
  const pageFiles: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        assert.notEqual(
          entry.name.toLowerCase(),
          "wallet",
          `no wallet route directory (${full})`,
        )
        walk(full)
      } else if (entry.name === "page.tsx") {
        pageFiles.push(full)
      }
    }
  }
  walk(join(here, "..", "app"))
  assert.ok(pageFiles.length > 0, "the route inventory was actually walked")
  for (const file of pageFiles) {
    assert.equal(
      file.toLowerCase().includes("wallet"),
      false,
      `no wallet page (${file})`,
    )
  }
})

test("T222m target: the site's existing 404 page is what the gate resolves to", () => {
  const notFoundPath = join(here, "..", "app/not-found.tsx")
  assert.ok(existsSync(notFoundPath), "app/not-found.tsx exists")
  assert.match(read("app/not-found.tsx"), /404/)
})
