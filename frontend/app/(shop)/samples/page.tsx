import { UnpublishedNotice } from "@/components/content/unpublished-notice"

// There are no real sample products and no live sample ordering: the
// previous page rendered 8 invented products with invented prices, a
// pack price and one stock photo for all of them, behind a disabled
// button (T135 had already closed the request flow). Fabricated
// catalogue content removed entirely - the page says it is not
// available, same honest-state pattern as blog and inspirations.
export default function SamplesPage() {
  return <UnpublishedNotice what="samples" />
}
