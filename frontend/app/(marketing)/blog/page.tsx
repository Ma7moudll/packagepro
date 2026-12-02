import { UnpublishedNotice } from "@/components/content/unpublished-notice"

// The blog has no real articles. Fabricated posts were removed; the page
// says so up front instead of showing invented content (see the component).
export default function BlogPage() {
  return <UnpublishedNotice what="blog" />
}
