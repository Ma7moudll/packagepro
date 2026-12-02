import { apiClient, apiGet, apiPost } from "./client"
import type { DielineView } from "../admin/dielines"

export const dielinesApi = {
  list: () => apiGet<DielineView[]>("/admin/dielines"),
  get: (p: string) => apiGet<DielineView>(`/admin/dielines/${p}`),
  upload: (p: string, fileName: string, contentBase64: string) => apiPost<DielineView>(`/admin/dielines/${p}/upload`, { fileName, contentBase64 }),
  saveMap: (p: string, panels: unknown[]) => apiClient<DielineView>(`/admin/dielines/${p}/panel-map`, { method: "PUT", body: JSON.stringify({ panels }) }),
  confirm: (p: string) => apiPost<DielineView>(`/admin/dielines/${p}/confirm`, {}),
  preview: (p: string) => apiGet<{ svg: string }>(`/admin/dielines/${p}/preview`),
}
