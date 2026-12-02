import { apiGet, apiPatch } from "./client"
import type { TaxSettingView } from "../admin/tax-settings"

export type { TaxSettingView }

// Batch T81: the admin VAT-setting endpoints.
export const taxSettingsApi = {
  get: () => apiGet<TaxSettingView>("/admin/settings/tax"),
  update: (body: { enabled: boolean; ratePercent: number; taxShipping: boolean }) =>
    apiPatch<TaxSettingView>("/admin/settings/tax", body),
}
