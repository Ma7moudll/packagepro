import { UnpublishedNotice } from "@/components/content/unpublished-notice"

// The page invented people (a named founder and two named team
// members with placeholder photos), a founding story, and company
// metrics (businesses served, products delivered, satisfaction
// percentage, years in the industry), none of it real. Removed
// entirely - the page says the details are not available, same
// honest-state pattern as the other content pages.
export default function AboutPage() {
  return <UnpublishedNotice what="about" />
}
