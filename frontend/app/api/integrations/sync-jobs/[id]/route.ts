import { NextResponse } from "next/server"

// Retired mock integration endpoint. It fabricated third-party integration connections and listings (Etsy, HubSpot, Mailchimp, Printful, Shopify, WooCommerce) from a hardcoded in-memory array. Integrations are served by the PackagePro backend API.
// This stays retired even in development or with the legacy mock
// override.
function gone() {
  return NextResponse.json({ success: false, error: "GONE", message: "Use the PackagePro backend API" }, { status: 410 })
}
export { gone as GET, gone as POST, gone as PUT, gone as PATCH, gone as DELETE, gone as OPTIONS, gone as HEAD }
