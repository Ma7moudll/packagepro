import { UnpublishedNotice } from "@/components/content/unpublished-notice"

// The page presented invented market data as real: material price
// trends, market-share percentages, and a competitor ranking naming
// a company with an invented share and growth rate. Removed entirely -
// the page says the data is not available, same honest-state pattern
// as the other content pages.
export default function MarketInsightsPage() {
  return <UnpublishedNotice what="market-insights" />
}
