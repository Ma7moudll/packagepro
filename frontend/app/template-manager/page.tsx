"use client"

// Batch T32 — the admin template manager page
// (prototype). Behind NEXT_PUBLIC_ADMIN_TEMPLATES,
// default off: with the flag off this page shows a
// short disabled note. With it on, the manager gates
// itself on the signed-in role (ADMIN only) — see
// components/editor/admin/TemplateManager.tsx.

import { TemplateManager } from "@/components/editor/admin/TemplateManager"
import { adminTemplatesEnabled } from "@/lib/editor/admin-templates-flags"

export default function TemplateManagerPage() {
  if (!adminTemplatesEnabled()) {
    return (
      <main style={{ maxWidth: "960px", marginInline: "auto", padding: "40px 20px", fontFamily: "system-ui, sans-serif" }}>
        <p>The template manager is not enabled. / إدارة القوالب غير مفعّلة.</p>
      </main>
    )
  }
  return (
    <main>
      <TemplateManager />
    </main>
  )
}
