// Batch T32 — the admin template manager (prototype,
// logic layer).
//
// Frontend only: every function here is pure and
// operates on an in-memory list. Nothing in this
// module writes to a backend or makes a network
// call; when the page reloads, the data is gone.
// Wiring it to the admin catalogue is the Phase 1a
// work, not this prototype.
//
// Templates are managed by admins only — the same
// rule the editor already states in
// EditorLeftSidebar (template authoring is ADMIN
// only). canManageTemplates is that gate; the
// customer-facing simple flow (simple-flow.ts)
// exposes applyTemplate and none of the operations
// defined here.
//
// The seed records are the simple flow's templates,
// so the manager and the flow start from one list.

import { FLOW_TEMPLATES, type BilingualLabel } from "./simple-flow.ts"
import type { ModelDimensions } from "./state/types"

export interface TemplateRecord {
  id: string
  label: BilingualLabel
  productId: string
  dimensions: ModelDimensions
  materialCode: string
  status: "active" | "archived"
}

export interface TemplateDraft {
  label: BilingualLabel
  productId: string
  dimensions: ModelDimensions
  materialCode: string
}

export const ADMIN_TEMPLATE_LABELS: Record<string, BilingualLabel> = {
  title: { en: "Template manager", ar: "إدارة القوالب" },
  notice: {
    en: "Prototype — not wired to the backend. Changes are kept in memory only and are lost on reload.",
    ar: "نموذج تجريبي — غير متصل بالخادم. التغييرات محفوظة في الذاكرة فقط وتضيع عند إعادة التحميل.",
  },
  denied: {
    en: "Templates are managed by admins only.",
    ar: "القوالب يديرها المسؤولون فقط.",
  },
  newTemplate: { en: "New template", ar: "قالب جديد" },
  create: { en: "Create", ar: "إنشاء" },
  save: { en: "Save", ar: "حفظ" },
  cancel: { en: "Cancel", ar: "إلغاء" },
  edit: { en: "Edit", ar: "تعديل" },
  duplicate: { en: "Duplicate", ar: "تكرار" },
  archive: { en: "Archive", ar: "أرشفة" },
  archived: { en: "Archived", ar: "مؤرشف" },
  showArchived: { en: "Show archived", ar: "إظهار المؤرشف" },
  nameEn: { en: "Name (English)", ar: "الاسم (إنجليزي)" },
  nameAr: { en: "Name (Arabic)", ar: "الاسم (عربي)" },
  product: { en: "Product", ar: "المنتج" },
  material: { en: "Material", ar: "الخامة" },
  length: { en: "Length (mm)", ar: "الطول (ملم)" },
  width: { en: "Width (mm)", ar: "العرض (ملم)" },
  height: { en: "Height (mm)", ar: "الارتفاع (ملم)" },
  preview: { en: "Preview", ar: "معاينة" },
}

export function canManageTemplates(role: string | undefined | null): boolean {
  return role === "ADMIN"
}

export function seedTemplateRecords(): TemplateRecord[] {
  return FLOW_TEMPLATES.map((t) => ({
    id: t.id,
    label: { ...t.label },
    productId: t.productId,
    dimensions: { ...t.dimensions },
    materialCode: t.materialCode,
    status: "active" as const,
  }))
}

export function listTemplates(
  records: TemplateRecord[],
  opts?: { includeArchived?: boolean },
): TemplateRecord[] {
  return opts?.includeArchived ? [...records] : records.filter((r) => r.status === "active")
}

function nextTemplateId(records: TemplateRecord[]): string {
  let max = 0
  for (const r of records) {
    const m = /^tpl-(\d+)$/.exec(r.id)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `tpl-${max + 1}`
}

export function createTemplate(records: TemplateRecord[], draft: TemplateDraft): TemplateRecord[] {
  return [
    ...records,
    {
      id: nextTemplateId(records),
      label: { ...draft.label },
      productId: draft.productId,
      dimensions: { ...draft.dimensions },
      materialCode: draft.materialCode,
      status: "active" as const,
    },
  ]
}

export function updateTemplate(
  records: TemplateRecord[],
  id: string,
  patch: Partial<TemplateDraft>,
): TemplateRecord[] {
  if (!records.some((r) => r.id === id)) return records
  return records.map((r) =>
    r.id === id
      ? {
          ...r,
          label: patch.label ? { ...patch.label } : r.label,
          productId: patch.productId ?? r.productId,
          dimensions: patch.dimensions ? { ...patch.dimensions } : r.dimensions,
          materialCode: patch.materialCode ?? r.materialCode,
        }
      : r,
  )
}

export function duplicateTemplate(records: TemplateRecord[], id: string): TemplateRecord[] {
  const source = records.find((r) => r.id === id)
  if (!source) return records
  return [
    ...records,
    {
      ...source,
      id: nextTemplateId(records),
      label: { en: `${source.label.en} (copy)`, ar: `${source.label.ar} (نسخة)` },
      dimensions: { ...source.dimensions },
      status: "active" as const,
    },
  ]
}

export function archiveTemplate(records: TemplateRecord[], id: string): TemplateRecord[] {
  return records.map((r) => (r.id === id && r.status !== "archived" ? { ...r, status: "archived" as const } : r))
}
