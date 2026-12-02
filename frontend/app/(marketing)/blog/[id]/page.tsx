import { UnpublishedNotice } from "@/components/content/unpublished-notice"

// No real articles exist, so no article detail can exist either.
export default function BlogPostPage() {
  return <UnpublishedNotice what="blog" />
}
