"use client"

// Batch T31 — the simple editor flow component
// (prototype). One guided path: product, size,
// material, artwork, summary. All state is local to
// this component and all logic lives in
// lib/editor/simple-flow.ts; the preview is the
// library dieline (dieline-gen-bridge) tinted with
// the chosen material's prototype look.
//
// RTL: the root sets dir from the language, and the
// layout uses logical properties only (inline-start
// / inline-end margins, padding and text alignment)
// — no physical left/right anywhere in this file.
//
// Templates arrive as data (FLOW_TEMPLATES) and can
// only be applied. There is deliberately no control
// here that creates, edits or deletes a template:
// templates are managed by admins only.

import { useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { useAuth } from "@/providers/auth-provider"
import { useLanguage } from "@/providers/language-provider"
import { cartApi } from "@/lib/api/cart"
import { buildFlowCartItem } from "@/lib/editor/simple-flow-quote"
import { buildFlowQuoteRequestBody } from "@/lib/editor/quote-request"
import { RequestQuoteAction } from "@/components/editor/RequestQuoteAction"
import { loadFlowState, saveFlowState } from "@/lib/editor/flow-state-storage"

import { PRODUCTS } from "@/lib/editor/data/products-data"
import {
  FLOW_LABELS,
  FLOW_MATERIALS,
  FLOW_STEPS,
  FLOW_TEMPLATES,
  applyTemplate,
  createFlowState,
  selectMaterial,
  selectProduct,
  setDimension,
  setQuantity,
  validateFlowQuantity,
  validateFlowSize,
  type FlowState,
} from "@/lib/editor/simple-flow"
import { useFlowQuote } from "@/lib/editor/hooks/useFlowQuote"
import { changeProductEnabled } from "@/lib/editor/change-product-flags"
import { switchFlowProduct, type ProductSwitchReset } from "@/lib/editor/change-product"
import { formatVatLabel, showVatLine } from "@/lib/admin/tax-settings"
import { moneyText } from "@/components/admin/money"
import { dielineConfigFromLibrary } from "@/lib/editor/utils/dieline-gen-bridge"
import { generateDielineSVG } from "@/lib/editor/utils/dieline-face-render"
import type { ProductType } from "@/lib/editor/state/types"

type Language = "en" | "ar"

interface SimpleEditorFlowProps {
  initialStep?: number
  initialLanguage?: Language
  initialMaterialCode?: string
}

const FIRST_PRODUCT = PRODUCTS.find((p) => p.id === "mailer_box") ?? PRODUCTS[0]

export function SimpleEditorFlow({ initialStep = 0, initialLanguage, initialMaterialCode }: SimpleEditorFlowProps) {
  // Batch T108 — the flow follows the SITE language: it initialises
  // from it, stays in sync when the site language changes (the
  // provider restores the saved language a tick after mount, and
  // the header toggle can change it at any time), and the flow's
  // own toggle below writes through to the site setting, so the
  // whole page switches together and the choice persists. An
  // explicit initialLanguage still sets the very first paint for
  // isolated renders; with a provider present (the only real
  // render path) the site language then rules.
  const { language: siteLanguage, setLanguage: setSiteLanguage } = useLanguage()
  const [language, setLanguage] = useState<Language>(initialLanguage ?? siteLanguage)
  useEffect(() => {
    setLanguage(siteLanguage)
  }, [siteLanguage])
  const toggleLanguage = () => {
    const next: Language = language === "en" ? "ar" : "en"
    setLanguage(next)
    setSiteLanguage(next)
  }
  const [step, setStep] = useState(initialStep)
  // Batch T194m — the "Change product" chooser exists
  // only behind its flag (default off). With the flag
  // off nothing below renders or runs: the product step
  // keeps the native select and selectProduct exactly
  // as before.
  const changeProductOn = changeProductEnabled()
  const [chooserOpen, setChooserOpen] = useState(false)
  const [switchResets, setSwitchResets] = useState<ProductSwitchReset[]>([])
  const [state, setState] = useState<FlowState>(() => {
    const base = createFlowState(FIRST_PRODUCT)
    return initialMaterialCode ? selectMaterial(base, initialMaterialCode) : base
  })

  const label = (key: string) => FLOW_LABELS[key][language]
  const product = PRODUCTS.find((p) => p.id === state.productId) ?? FIRST_PRODUCT
  const material = FLOW_MATERIALS.find((m) => m.code === state.materialCode) ?? FLOW_MATERIALS[0]
  const sizeWarning = validateFlowSize(state.dimensions)
  const quantityWarning = validateFlowQuantity(state)
  const stepId = FLOW_STEPS[step].id
  const { quote, retry } = useFlowQuote(state, stepId === "summary")
  const router = useRouter()
  const { user } = useAuth()
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState(false)
  // T74 S4: on return from the sign-in wall, restore the saved
  // configuration (one-shot) and land on the summary, which
  // re-quotes — never auto-adds. Signed-in visits without a saved
  // entry are unaffected.
  const restoredRef = useRef(false)
  useEffect(() => {
    if (restoredRef.current) return
    restoredRef.current = true
    const saved = loadFlowState()
    if (!saved) return
    const restoredProduct = PRODUCTS.find((p) => p.id === saved.productId)
    if (!restoredProduct) return
    setState({ ...createFlowState(restoredProduct), ...saved })
    setStep(FLOW_STEPS.length - 1)
  }, [])
  // T72 S3: add the priced configuration to the cart. No price is
  // sent — the cart re-prices server-side (through the catalogue
  // engine after the T72 cart fix). A signed-out customer is sent
  // to login with this page as the return path, the editor's
  // AddToCart precedent; T74 S4 preserves the configuration
  // across that round trip (flow-state-storage.ts).
  const addToCart = async () => {
    if (quote.status !== "priced" || adding) return
    if (!user) {
      saveFlowState(state)
      router.push("/login?redirect=/simple-editor")
      return
    }
    setAdding(true)
    setAddError(false)
    try {
      await cartApi.addItem(buildFlowCartItem(state, state.quantity))
      router.push("/cart")
    } catch {
      setAddError(true)
      setAdding(false)
    }
  }

  const previewSvg = useMemo(() => {
    const config = dielineConfigFromLibrary(state.productId as ProductType, state.dimensions)
    if (!config) return null
    const tinted = {
      ...config,
      faces: config.faces.map((f) => ({ ...f, color: f.isFlap ? material.look.flap : material.look.base })),
    }
    return generateDielineSVG(tinted, material.look.base, false)
  }, [state.productId, state.dimensions, material])

  // Batch T194m — a chooser pick is the only path that
  // runs the guarded switch rule. Picking the current
  // product closes the chooser and changes nothing.
  const chooseFromChooser = (nextId: string) => {
    const next = PRODUCTS.find((p) => p.id === nextId)
    setChooserOpen(false)
    if (!next || next.id === state.productId) return
    const result = switchFlowProduct(state, next)
    setState(result.state)
    setSwitchResets(result.resets)
  }

  const inputStyle: React.CSSProperties = {
    width: "100%",
    padding: "8px",
    border: "1px solid #F7F5EF",
    borderRadius: "8px",
    fontSize: "14px",
    background: "#fff",
  }
  const captionStyle: React.CSSProperties = { fontSize: "11px", color: "#4A5A62", marginBottom: "4px", textAlign: "start" }

  return (
    <div dir={language === "ar" ? "rtl" : "ltr"} style={{ maxWidth: "880px", marginInline: "auto", padding: "20px", fontFamily: "system-ui, sans-serif", color: "#142D3B" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h1 style={{ fontSize: "20px", fontWeight: 700, textAlign: "start" }}>{label("title")}</h1>
        <button
          type="button"
          onClick={toggleLanguage}
          style={{ padding: "6px 12px", border: "1px solid #F7F5EF", borderRadius: "8px", background: "#fff", cursor: "pointer" }}
        >
          {language === "en" ? "عربي" : "English"}
        </button>
      </div>

      <ol style={{ display: "flex", gap: "8px", listStyle: "none", padding: 0, marginTop: "16px", marginBottom: "20px", flexWrap: "wrap" }}>
        {FLOW_STEPS.map((s, i) => (
          <li
            key={s.id}
            style={{
              padding: "6px 12px",
              borderRadius: "999px",
              fontSize: "13px",
              background: i === step ? "#142D3B" : "#F7F5EF",
              color: i === step ? "#fff" : "#142D3B",
            }}
          >
            {s.label[language]}
          </li>
        ))}
      </ol>

      {changeProductOn && switchResets.length > 0 && (
        <div
          role="status"
          data-product-switch-notice="true"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px",
            border: "1px solid #D8C5A5",
            background: "#fffbeb",
            borderRadius: "10px",
            padding: "10px 14px",
            marginBottom: "20px",
            fontSize: "13px",
            textAlign: "start",
          }}
        >
          <span>
            {label("switchResetIntro")}{" "}
            {switchResets
              .map((r) =>
                label(r === "dimensions" ? "switchResetDimensions" : r === "material" ? "switchResetMaterial" : "switchResetArtwork"),
              )
              .join(language === "ar" ? "؛ " : "; ")}
            .
          </span>
          <button
            type="button"
            onClick={() => setSwitchResets([])}
            style={{ padding: "4px 10px", border: "1px solid #F7F5EF", borderRadius: "6px", background: "#fff", cursor: "pointer", whiteSpace: "nowrap" }}
          >
            {label("dismiss")}
          </button>
        </div>
      )}

      {stepId === "product" && (
        <div>
          {changeProductOn ? (
            <div>
              <div style={captionStyle}>{label("currentProduct")}</div>
              <div
                data-current-product-name="true"
                style={{ ...inputStyle, display: "flex", alignItems: "center" }}
              >
                {product.name[language]}
              </div>
              <button
                type="button"
                data-change-product-button="true"
                aria-expanded={chooserOpen}
                onClick={() => setChooserOpen((v) => !v)}
                style={{
                  marginTop: "12px",
                  padding: "10px 18px",
                  borderRadius: "8px",
                  border: "none",
                  background: "#142D3B",
                  color: "#fff",
                  cursor: "pointer",
                  fontSize: "14px",
                }}
              >
                {label("changeProduct")}
              </button>
              {chooserOpen && (
                <div
                  data-product-chooser="true"
                  role="dialog"
                  aria-label={label("chooseProduct")}
                  style={{
                    marginTop: "12px",
                    border: "1px solid #F7F5EF",
                    borderRadius: "10px",
                    padding: "12px",
                    maxHeight: "320px",
                    overflowY: "auto",
                    background: "#fff",
                  }}
                >
                  <div style={captionStyle}>{label("chooseProduct")}</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                    {PRODUCTS.map((p) => {
                      const isCurrent = p.id === state.productId
                      return (
                        <button
                          key={p.id}
                          type="button"
                          data-product-option={p.id}
                          data-current-product-option={isCurrent ? "true" : undefined}
                          aria-current={isCurrent ? "true" : undefined}
                          onClick={() => chooseFromChooser(p.id)}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            padding: "8px 12px",
                            borderRadius: "8px",
                            cursor: "pointer",
                            background: isCurrent ? "#F7F5EF" : "#fff",
                            border: isCurrent ? "2px solid #142D3B" : "1px solid #F7F5EF",
                            fontSize: "14px",
                            textAlign: "start",
                          }}
                        >
                          <span>{p.name[language]}</span>
                          {isCurrent && (
                            <span style={{ fontSize: "11px", color: "#4A5A62" }}>{label("currentProduct")}</span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              <div style={captionStyle}>{label("chooseProduct")}</div>
              <select
                style={inputStyle}
                value={state.productId}
                onChange={(e) => {
                  const next = PRODUCTS.find((p) => p.id === e.target.value)
                  if (next) setState((s) => selectProduct(s, next))
                }}
              >
                {PRODUCTS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name[language]}
                  </option>
                ))}
              </select>
            </>
          )}
          <div style={{ ...captionStyle, marginTop: "16px" }}>{label("applyTemplate")}</div>
          <select
            style={inputStyle}
            value={state.templateId ?? ""}
            onChange={(e) => {
              if (e.target.value) setState((s) => applyTemplate(s, e.target.value))
            }}
          >
            <option value="">{label("noTemplate")}</option>
            {FLOW_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label[language]}
              </option>
            ))}
          </select>
        </div>
      )}

      {stepId === "size" && (
        <div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "12px" }}>
            {(["length", "width", "height"] as const).map((key) => (
              <div key={key}>
                <div style={captionStyle}>{label(key)}</div>
                <input
                  type="number"
                  style={inputStyle}
                  value={Number.isFinite(state.dimensions[key]) ? state.dimensions[key] : ""}
                  onChange={(e) => setState((s) => setDimension(s, key, parseFloat(e.target.value)))}
                />
              </div>
            ))}
          </div>
          {sizeWarning && (
            <p role="alert" style={{ color: "#b91c1c", fontSize: "13px", textAlign: "start" }}>
              {sizeWarning[language]}
            </p>
          )}
          <div style={{ marginTop: "16px", maxWidth: "220px" }}>
            <div style={captionStyle}>{label("quantity")}</div>
            <input
              type="number"
              style={inputStyle}
              value={Number.isFinite(state.quantity) ? state.quantity : ""}
              onChange={(e) => setState((s) => setQuantity(s, parseFloat(e.target.value)))}
            />
          </div>
          {quantityWarning && (
            <p role="alert" style={{ color: "#b91c1c", fontSize: "13px", textAlign: "start" }}>
              {quantityWarning[language]}
            </p>
          )}
        </div>
      )}

      {stepId === "material" && (
        <div>
          <div style={captionStyle}>{label("chooseMaterial")}</div>
          <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
            {FLOW_MATERIALS.map((m) => (
              <button
                key={m.code}
                type="button"
                onClick={() => setState((s) => selectMaterial(s, m.code))}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  padding: "10px 14px",
                  borderRadius: "10px",
                  cursor: "pointer",
                  background: "#fff",
                  border: state.materialCode === m.code ? "2px solid #142D3B" : "1px solid #F7F5EF",
                }}
              >
                <span style={{ width: "22px", height: "22px", borderRadius: "6px", background: m.look.base, border: "1px solid #4A5A62", display: "inline-block" }} />
                <span style={{ textAlign: "start" }}>
                  {m.label[language]}
                  <span style={{ display: "block", fontSize: "11px", color: "#4A5A62" }}>{label("prototypeLook")}</span>
                </span>
              </button>
            ))}
          </div>
          <p style={{ fontSize: "11px", color: "#4A5A62", textAlign: "start" }}>{label("materialsNote")}</p>
          <p style={{ fontSize: "11px", color: "#4A5A62", textAlign: "start" }}>{label("previewNote")}</p>
          <div style={{ ...captionStyle, marginTop: "20px" }}>{label("preview")}</div>
          {sizeWarning ? (
            <p role="alert" style={{ color: "#b91c1c", fontSize: "13px", textAlign: "start" }}>
              {sizeWarning[language]}
            </p>
          ) : previewSvg ? (
            <div style={{ border: "1px solid #F7F5EF", borderRadius: "10px", overflow: "auto" }} dangerouslySetInnerHTML={{ __html: previewSvg }} />
          ) : (
            <div style={{ background: material.look.base, borderRadius: "10px", padding: "40px", textAlign: "center" }}>{product.name[language]}</div>
          )}
        </div>
      )}

      {stepId === "artwork" && (
        <div>
          <div style={captionStyle}>{label("printSide")}</div>
          <div style={{ display: "flex", gap: "12px" }}>
            {(["outside", "both"] as const).map((side) => (
              <button
                key={side}
                type="button"
                onClick={() => setState((s) => ({ ...s, printSide: side }))}
                style={{
                  padding: "10px 14px",
                  borderRadius: "10px",
                  cursor: "pointer",
                  background: "#fff",
                  border: state.printSide === side ? "2px solid #142D3B" : "1px solid #F7F5EF",
                }}
              >
                {label(side === "outside" ? "printOutside" : "printBoth")}
              </button>
            ))}
          </div>
          <div style={{ ...captionStyle, marginTop: "16px" }}>{label("artworkNote")}</div>
          <input
            type="text"
            style={inputStyle}
            value={state.artworkNote}
            onChange={(e) => setState((s) => ({ ...s, artworkNote: e.target.value }))}
          />
        </div>
      )}

      {stepId === "summary" && (
        <dl style={{ display: "grid", gridTemplateColumns: "140px 1fr", rowGap: "10px", textAlign: "start" }}>
          <dt style={{ color: "#4A5A62" }}>{label("summaryProduct")}</dt>
          <dd style={{ margin: 0 }}>{product.name[language]}</dd>
          <dt style={{ color: "#4A5A62" }}>{label("summarySize")}</dt>
          <dd style={{ margin: 0 }}>
            {state.dimensions.length} × {state.dimensions.width} × {state.dimensions.height}
          </dd>
          <dt style={{ color: "#4A5A62" }}>{label("summaryQuantity")}</dt>
          <dd style={{ margin: 0 }}>{state.quantity}</dd>
          <dt style={{ color: "#4A5A62" }}>{label("summaryMaterial")}</dt>
          <dd style={{ margin: 0 }}>{material.label[language]}</dd>
          <dt style={{ color: "#4A5A62" }}>{label("summaryPrint")}</dt>
          <dd style={{ margin: 0 }}>{label(state.printSide === "outside" ? "printOutside" : "printBoth")}</dd>
          {state.templateId && (
            <>
              <dt style={{ color: "#4A5A62" }}>{label("summaryTemplate")}</dt>
              <dd style={{ margin: 0 }}>{FLOW_TEMPLATES.find((t) => t.id === state.templateId)?.label[language]}</dd>
            </>
          )}
          <dt style={{ color: "#4A5A62" }}>{label("summaryPrice")}</dt>
          <dd style={{ margin: 0 }}>
            {quote.status === "idle" || quote.status === "loading" ? (
              <span>{label("priceLoading")}</span>
            ) : quote.status === "quote" ? (
              <span>{label("quoteOnRequest")}</span>
            ) : quote.status === "error" ? (
              <span>
                <span style={{ color: "#b91c1c" }}>
                  {quote.kind === "belowMoq" && quantityWarning
                    ? quantityWarning[language]
                    : quote.kind === "outOfRange"
                      ? label("sizeOutOfRange")
                      : label("priceUnavailable")}
                </span>{" "}
                <button
                  type="button"
                  onClick={retry}
                  style={{ padding: "2px 10px", borderRadius: "6px", border: "1px solid #F7F5EF", background: "#fff", cursor: "pointer" }}
                >
                  {label("priceRetry")}
                </button>
              </span>
            ) : (
              <span>
                <span>{moneyText(quote.quote.totalPrice, quote.quote.material.currency, language)}</span>
                <span style={{ display: "block", color: "#4A5A62", fontSize: "13px", marginTop: "4px" }}>
                  {label("unitPrice")}: {moneyText(quote.quote.unitPrice, quote.quote.material.currency, language)}
                </span>
                {showVatLine(quote.quote.breakdown.tax) && (
                  <span style={{ display: "block", color: "#4A5A62", fontSize: "13px", marginTop: "4px" }}>
                    {quote.quote.breakdown.taxRate
                      ? formatVatLabel(quote.quote.breakdown.taxRate, language)
                      : label("taxLabel")}
                    : {moneyText(quote.quote.breakdown.tax, quote.quote.material.currency, language)}
                  </span>
                )}
              </span>
            )}
          </dd>
        </dl>
      )}

      {/* T211m (G1): the quote-required summary state is no longer
          a dead-end label — the flow's configuration can be sent
          for a managed-sourcing quote from here. */}
      {stepId === "summary" && quote.status === "quote" && (
        <div style={{ marginTop: "20px", textAlign: "start" }}>
          <RequestQuoteAction buildBody={() => buildFlowQuoteRequestBody(state)} />
        </div>
      )}

      {stepId === "summary" && quote.status === "priced" && (
        <div style={{ marginTop: "20px", textAlign: "start" }}>
          <button
            type="button"
            disabled={adding}
            onClick={() => void addToCart()}
            style={{
              padding: "10px 22px",
              borderRadius: "8px",
              border: "none",
              background: "#142D3B",
              color: "#fff",
              cursor: adding ? "default" : "pointer",
              opacity: adding ? 0.5 : 1,
            }}
          >
            {adding ? label("addingToCart") : label("addToCart")}
          </button>
          {addError && (
            <p role="alert" style={{ color: "#b91c1c", fontSize: "13px" }}>
              {label("addToCartError")}
            </p>
          )}
        </div>
      )}

      <div style={{ display: "flex", justifyContent: "space-between", marginTop: "28px" }}>
        <button
          type="button"
          disabled={step === 0}
          onClick={() => setStep((v) => Math.max(0, v - 1))}
          style={{ padding: "8px 18px", borderRadius: "8px", border: "1px solid #F7F5EF", background: "#fff", cursor: "pointer", opacity: step === 0 ? 0.4 : 1 }}
        >
          {label("back")}
        </button>
        {step < FLOW_STEPS.length - 1 && (
          <button
            type="button"
            onClick={() => setStep((v) => Math.min(FLOW_STEPS.length - 1, v + 1))}
            style={{ padding: "8px 18px", borderRadius: "8px", border: "none", background: "#142D3B", color: "#fff", cursor: "pointer" }}
          >
            {label("next")}
          </button>
        )}
      </div>
    </div>
  )
}
