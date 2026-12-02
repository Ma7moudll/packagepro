import { UnpublishedNotice } from "@/components/content/unpublished-notice"

// The inspirations gallery showed stock photos attributed to real
// third-party brands - content the business cannot stand behind. It was
// removed; the page says so up front (see the component).
export default function InspirationsPage() {
  return <UnpublishedNotice what="inspirations" />
}
