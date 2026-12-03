import { apiGet } from "./client"
import type { ProviderReadinessReport } from "../admin/provider-readiness"

export type { ProviderReadinessReport }

// Batch T207m: the admin provider-readiness endpoint. There is
// deliberately no update method — the surface is read-only and
// the values live in the server environment, never in the app.
export const providerReadinessApi = {
  get: () => apiGet<ProviderReadinessReport>("/admin/settings/provider-readiness"),
}
