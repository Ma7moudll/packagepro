import { UnpublishedNotice } from "@/components/content/unpublished-notice"

// No loyalty program exists in the backend. The page hardcoded the
// viewer's own points balance (7,500), totals and a transaction
// history as if they were the logged-in user's real account, plus an
// invented tier program with concrete benefits (discounts, free
// shipping, gifts, VIP events). Fabricated content removed entirely -
// the page says the program is not available, same honest-state
// pattern as blog, inspirations, samples and sustainability.
export default function LoyaltyPage() {
  return <UnpublishedNotice what="loyalty" />
}
