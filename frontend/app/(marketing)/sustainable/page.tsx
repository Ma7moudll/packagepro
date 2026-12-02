import { UnpublishedNotice } from "@/components/content/unpublished-notice"

// The page's evidence layer was fabricated: an invented partnership
// with a real third-party organization and an invented tree count,
// a certification claim, an invented recyclable-percentage metric,
// and supplier/carbon-footprint capability copy, none substantiated
// anywhere in the repo. Removed entirely - the page says the details
// are not available, same honest-state pattern as blog, inspirations
// and samples.
export default function SustainablePage() {
  return <UnpublishedNotice what="sustainability" />
}
