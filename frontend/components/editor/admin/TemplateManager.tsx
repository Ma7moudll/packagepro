"use client"

// Batch T32 — the admin template manager component
// (prototype). Frontend only: all state is in
// memory (lib/editor/admin-templates.ts), nothing
// is written to a backend and no network call is
// made; the banner in the UI says so in both
// languages.
//
// The gate is the editor's existing rule — template
// authoring is ADMIN only (see EditorLeftSidebar):
// the role comes from useAuth, with an optional prop
// override used by tests and harness pages. Anyone
// else sees the denied note and no controls.
//
// The preview is the existing dieline preview: the
// library dieline (dieline-gen-bridge) rendered as
// SVG (dieline-face-render), tinted with the
// template material's prototype look from the simple
// flow.
//
// RTL: dir follows the language; layout uses logical
// properties only.

import { useMemo, useState } from "react"

import { useAuth } from "@/providers/auth-provider"
import { PRODUCTS } from "@/lib/editor/data/products-data"
import { FLOW_MATERIALS } from "@/lib/editor/simple-flow"
import {
  ADMIN_TEMPLATE_LABELS,
  archiveTemplate,
  canManageTemplates,
  createTemplate,
  duplicateTemplate,
  listTemplates,
  seedTemplateRecords,
  updateTemplate,
  type TemplateDraft,
  type TemplateRecord,
} from "@/lib/editor/admin-templates"
import { dielineConfigFromLibrary } from "@/lib/editor/utils/dieline-gen-bridge"
import { generateDielineSVG } from "@/lib/editor/utils/dieline-face-render"
import type { ProductType } from "@/lib/editor/state/types"

type Language = "en" | "ar"

interface TemplateManagerProps {
  role?: string
  initialLanguage?: Language
}

const EMPTY_DRAFT: TemplateDraft = {
  label: { en: "", ar: "" },
  productId: "mailer_box",
  dimensions: { length: 265, width: 195, height: 60 },
  materialCode: "cardboard-kraft",
}

export function TemplateManager({ role, initialLanguage = "en" }: TemplateManagerProps) {
  const { user } = useAuth()
  const effectiveRole = role ?? user?.role
  const allowed = canManageTemplates(effectiveRole)

  const [language, setLanguage] = useState<Language>(initialLanguage)
  const [records, setRecords] = useState<TemplateRecord[]>(() => seedTemplateRecords())
  const [showArchived, setShowArchived] = useState(false)
  const [editing, setEditing] = useState<string | null>(null) // record id, "new", or null
  const [draft, setDraft] = useState<TemplateDraft>(EMPTY_DRAFT)
  const [selectedId, setSelectedId] = useState<string>(records[0]?.id ?? "")

  const label = (key: string) => ADMIN_TEMPLATE_LABELS[key][language]
  const visible = listTemplates(records, { includeArchived: showArchived })
  const selected = records.find((r) => r.id === selectedId) ?? visible[0]

  const previewSvg = useMemo(() => {
    if (!selected) return null
    const config = dielineConfigFromLibrary(selected.productId as ProductType, selected.dimensions)
    if (!config) return null
    const look = FLOW_MATERIALS.find((m) => m.code === selected.materialCode)?.look ?? FLOW_MATERIALS[0].look
    const tinted = {
      ...config,
      faces: config.faces.map((f) => ({ ...f, color: f.isFlap ? look.flap : look.base })),
    }
    return generateDielineSVG(tinted, look.base, false)
  }, [selected])

  const inputStyle: React.CSSProperties = {
    width: "100%",
    padding: "7px",
    border: "1px solid #F7F5EF",
    borderRadius: "8px",
    fontSize: "13px",
    background: "#fff",
  }
  const captionStyle: React.CSSProperties = { fontSize: "11px", color: "#4A5A62", marginBottom: "4px", textAlign: "start" }
  const buttonStyle: React.CSSProperties = {
    padding: "6px 12px",
    border: "1px solid #F7F5EF",
    borderRadius: "8px",
    background: "#fff",
    cursor: "pointer",
    fontSize: "13px",
  }

  const startEdit = (record: TemplateRecord) => {
    setEditing(record.id)
    setDraft({
      label: { ...record.label },
      productId: record.productId,
      dimensions: { ...record.dimensions },
      materialCode: record.materialCode,
    })
  }

  const save = () => {
    if (editing === "new") setRecords((rs) => createTemplate(rs, draft))
    else if (editing) setRecords((rs) => updateTemplate(rs, editing, draft))
    setEditing(null)
  }

  return (
    <div dir={language === "ar" ? "rtl" : "ltr"} style={{ maxWidth: "960px", marginInline: "auto", padding: "20px", fontFamily: "system-ui, sans-serif", color: "#142D3B" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1 style={{ fontSize: "20px", fontWeight: 700, textAlign: "start" }}>{label("title")}</h1>
        <button type="button" onClick={() => setLanguage(language === "en" ? "ar" : "en")} style={buttonStyle}>
          {language === "en" ? "عربي" : "English"}
        </button>
      </div>

      <p style={{ background: "#F7F5EF", border: "1px solid #D8C5A5", color: "#29343A", borderRadius: "8px", padding: "10px 12px", fontSize: "13px", textAlign: "start" }}>
        {label("notice")}
      </p>

      {!allowed ? (
        <p style={{ fontSize: "15px", textAlign: "start" }}>{label("denied")}</p>
      ) : (
        <>
          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              style={{ ...buttonStyle, background: "#142D3B", color: "#fff", border: "none" }}
              onClick={() => {
                setEditing("new")
                setDraft(EMPTY_DRAFT)
              }}
            >
              {label("newTemplate")}
            </button>
            <label style={{ fontSize: "13px", display: "flex", gap: "6px", alignItems: "center" }}>
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
              {label("showArchived")}
            </label>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "20px", marginTop: "16px", alignItems: "start" }}>
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "8px" }}>
              {visible.map((record) => (
                <li
                  key={record.id}
                  style={{
                    border: selected?.id === record.id ? "2px solid #142D3B" : "1px solid #F7F5EF",
                    borderRadius: "10px",
                    padding: "10px 12px",
                    opacity: record.status === "archived" ? 0.55 : 1,
                  }}
                >
                  <button type="button" onClick={() => setSelectedId(record.id)} style={{ background: "none", border: "none", cursor: "pointer", fontSize: "14px", fontWeight: 600, padding: 0, textAlign: "start" }}>
                    {record.label[language]}
                  </button>
                  <div style={{ fontSize: "12px", color: "#4A5A62", textAlign: "start" }}>
                    {PRODUCTS.find((p) => p.id === record.productId)?.name[language]} — {record.dimensions.length} × {record.dimensions.width} × {record.dimensions.height}
                    {record.status === "archived" ? ` — ${label("archived")}` : ""}
                  </div>
                  <div style={{ display: "flex", gap: "6px", marginTop: "8px", flexWrap: "wrap" }}>
                    <button type="button" style={buttonStyle} onClick={() => startEdit(record)}>
                      {label("edit")}
                    </button>
                    <button type="button" style={buttonStyle} onClick={() => setRecords((rs) => duplicateTemplate(rs, record.id))}>
                      {label("duplicate")}
                    </button>
                    {record.status !== "archived" && (
                      <button type="button" style={buttonStyle} onClick={() => setRecords((rs) => archiveTemplate(rs, record.id))}>
                        {label("archive")}
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>

            <div>
              {editing !== null ? (
                <div style={{ border: "1px solid #F7F5EF", borderRadius: "10px", padding: "12px", display: "grid", gap: "10px" }}>
                  <div>
                    <div style={captionStyle}>{label("nameEn")}</div>
                    <input style={inputStyle} value={draft.label.en} onChange={(e) => setDraft((d) => ({ ...d, label: { ...d.label, en: e.target.value } }))} />
                  </div>
                  <div>
                    <div style={captionStyle}>{label("nameAr")}</div>
                    <input style={inputStyle} value={draft.label.ar} onChange={(e) => setDraft((d) => ({ ...d, label: { ...d.label, ar: e.target.value } }))} />
                  </div>
                  <div>
                    <div style={captionStyle}>{label("product")}</div>
                    <select style={inputStyle} value={draft.productId} onChange={(e) => setDraft((d) => ({ ...d, productId: e.target.value }))}>
                      {PRODUCTS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name[language]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <div style={captionStyle}>{label("material")}</div>
                    <select style={inputStyle} value={draft.materialCode} onChange={(e) => setDraft((d) => ({ ...d, materialCode: e.target.value }))}>
                      {FLOW_MATERIALS.map((m) => (
                        <option key={m.code} value={m.code}>
                          {m.label[language]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px" }}>
                    {(["length", "width", "height"] as const).map((key) => (
                      <div key={key}>
                        <div style={captionStyle}>{label(key)}</div>
                        <input
                          type="number"
                          style={inputStyle}
                          value={draft.dimensions[key]}
                          onChange={(e) => setDraft((d) => ({ ...d, dimensions: { ...d.dimensions, [key]: parseFloat(e.target.value) || 0 } }))}
                        />
                      </div>
                    ))}
                  </div>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <button type="button" style={{ ...buttonStyle, background: "#142D3B", color: "#fff", border: "none" }} onClick={save}>
                      {editing === "new" ? label("create") : label("save")}
                    </button>
                    <button type="button" style={buttonStyle} onClick={() => setEditing(null)}>
                      {label("cancel")}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div style={captionStyle}>{label("preview")}</div>
                  {previewSvg ? (
                    <div style={{ border: "1px solid #F7F5EF", borderRadius: "10px", overflow: "auto" }} dangerouslySetInnerHTML={{ __html: previewSvg }} />
                  ) : (
                    <p style={{ fontSize: "13px", color: "#4A5A62", textAlign: "start" }}>{selected?.label[language]}</p>
                  )}
                </>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
