import { apiGet, apiPatch } from "./client"
import type { BankTransferSettingView } from "../admin/bank-transfer-settings"

export type { BankTransferSettingView }

// Batch T98: the admin bank-transfer details endpoints.
export const bankTransferSettingsApi = {
  get: () => apiGet<BankTransferSettingView>("/admin/settings/bank-transfer"),
  update: (body: { details: string }) =>
    apiPatch<BankTransferSettingView>("/admin/settings/bank-transfer", body),
}
