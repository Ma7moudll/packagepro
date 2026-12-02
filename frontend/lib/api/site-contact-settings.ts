import { apiGet, apiPatch } from "./client"
import type { SiteContact, SiteContactView } from "../site-contact"

export type { SiteContact, SiteContactView }

// Batch T101: the admin site-contact endpoints, plus the
// public read the footer uses (no auth — it returns only
// the saved contact fields, which are customer-facing by
// definition).
export const siteContactSettingsApi = {
  get: () => apiGet<SiteContactView>("/admin/settings/site-contact"),
  update: (body: Partial<Record<"phone" | "email" | "addressEn" | "addressAr", string>>) =>
    apiPatch<SiteContactView>("/admin/settings/site-contact", body),
}

export const siteContactPublicApi = {
  get: () => apiGet<SiteContact>("/settings/site-contact"),
}
