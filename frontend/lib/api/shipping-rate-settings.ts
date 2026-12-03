import { apiGet, apiPatch } from "./client"
import type { ShippingRateConfig, ShippingRateSettingView } from "../admin/shipping-rate-settings"

export type { ShippingRateConfig, ShippingRateSettingView }

// Batch T209m: the admin shipping-rate setting endpoints.
export const shippingRateSettingsApi = {
  get: () => apiGet<ShippingRateSettingView>("/admin/settings/shipping-rates"),
  update: (body: ShippingRateConfig) =>
    apiPatch<ShippingRateSettingView>("/admin/settings/shipping-rates", body),
}
