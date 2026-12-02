"use client"

// Batch T31 — the simple editor flow page
// (prototype). Behind NEXT_PUBLIC_SIMPLE_FLOW,
// default off: with the flag off this page shows a
// short disabled note and the existing editor is
// untouched.

import { SimpleEditorFlow } from "@/components/editor/simple/SimpleEditorFlow"
import { simpleFlowEnabled } from "@/lib/editor/simple-flow-flags"

export default function SimpleEditorPage() {
  if (!simpleFlowEnabled()) {
    return (
      <main style={{ maxWidth: "880px", marginInline: "auto", padding: "40px 20px", fontFamily: "system-ui, sans-serif" }}>
        <p>The simple editor is not enabled. / المحرر المبسط غير مفعّل.</p>
      </main>
    )
  }
  return (
    <main>
      <SimpleEditorFlow />
    </main>
  )
}
