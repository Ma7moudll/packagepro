import { notFound } from "next/navigation"
import { UnpublishedNotice } from "@/components/content/unpublished-notice"

// No loyalty program exists in the backend. The page hardcoded the
// viewer's own points balance (7,500), totals and a transaction
// history as if they were the logged-in user's real account, plus an
// invented tier program with concrete benefits (discounts, free
// shipping, gifts, VIP events). Fabricated content removed entirely -
// the page says the program is not available, same honest-state
// pattern as blog, inspirations, samples and sustainability.
//
// T222m (reviewer decision, 2026-12-04): the loyalty surface is
// hidden from the live site - no redirect, no new copy. Two
// layers, because of a measured platform behaviour on this tree
// (Next 15.5): a page that calls notFound() renders the site's
// not-found UI but answers HTTP 200 here (the root loading
// boundary streams the shell before the page segment resolves),
// while the site's existing 404 behaviour - any unmatched
// route - carries a real 404 status. So this in-page gate keeps
// the page itself from ever rendering its content, and the
// /loyalty rewrite in next.config.js (to a path with no route)
// is what makes the route answer exactly like an unmatched
// route: not-found UI, real 404 status. Hide, do not delete:
// the render below stays in the tree, unused, so the surface
// can return by removing the gate and the rewrite.
export default function LoyaltyPage() {
  notFound()
  return <UnpublishedNotice what="loyalty" />
}
