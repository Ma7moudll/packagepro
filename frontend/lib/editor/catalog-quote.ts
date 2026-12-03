import type { CatalogProductDetail, CatalogQuote, CatalogQuoteRequest } from "../../../shared/types/index.ts"
import type { DesignCoreState } from "./state/types.ts"
import { editorRequiresQuote } from "./quote-policy.ts"
import {
  PRINT_MODE_BY_COLOUR,
  PresetQuoteRequired,
  normalizePresetQuote,
  preparePresetQuote,
  type EditorPresetQuote,
  type PreparedPresetQuote,
} from "./preset-catalog-quote.ts"
import { apiGet, apiPost } from "../api/client.ts"

// The catalogue reads go through the shared client directly —
// the exact requests catalogApi.detail/quote issue
// (lib/api/catalog.ts) — so this framework-free module loads
// anywhere the client does (the flow quote machine's pattern).

// Q2 — the general catalogue quote: the editor surface's second
// resolution stage, behind the strict preset bridge.
//
// The business rule (T205m model map): the real pricing path
// (POST /catalog/:slug/quote -> quoteCatalog) prices instantly
// ONLY for configurations that have a configured price basis.
// This module asks that path to price the CURRENT configuration —
// the designed dimensions and the option selections the editor
// state honestly maps — and displays the server's own figures.
// It never widens the priced set:
//  - the quote policy gate (editorRequiresQuote) and the detail's
//    own pricing readiness refuse before any request is built;
//  - editor selections the catalogue cannot represent (advanced
//    controls that map to no catalogue option, an unmapped print
//    mode, a material the product does not offer) refuse locally
//    rather than being silently dropped from the request — the
//    same honesty rule the preset bridge applies;
//  - a server QUOTE_REQUIRED answer maps back to the same
//    PresetQuoteRequired refusal the surface already renders;
//  - every other failure (validation, transport) stays an error:
//    the unavailable state, never a number and never the refusal.
// No price is computed client-side: totals, unit and the VAT line
// are the response's own breakdown fields (the server rate comes
// from the configured tax settings inside the path).

const requireQuote = (): never => {
  throw new PresetQuoteRequired("This configuration requires a quote; it does not match a configuration the pricing path can price.")
}

// Coalesce only concurrent reads — the same pattern (and the same
// no-persistent-cache rule) as the preset hook's in-flight map.
const inFlight = new Map<string, Promise<unknown>>()
function together<T>(key: string, run: () => Promise<T>): Promise<T> {
  const found = inFlight.get(key) as Promise<T> | undefined
  if (found) return found
  const pending = run()
  inFlight.set(key, pending)
  pending.then(
    () => inFlight.delete(key),
    () => inFlight.delete(key),
  )
  return pending
}

export interface PreparedCatalogQuote {
  slug: string
  productId: string
  /** Filled by normalize from the response's own variant identity:
   *  a custom configuration has no variant id; its sku is the
   *  server-synthesized one. The cart handoff re-quotes server-side
   *  from productId + dimensions + config, so these are identity
   *  only — never a price source. */
  variantId?: string
  sku?: string
  body: CatalogQuoteRequest & { config: Record<string, string> }
}

/** Build the real-path request for the current configuration, or
 *  refuse (PresetQuoteRequired) when the configuration has no
 *  configured price basis the path can price as designed. */
export function prepareCatalogQuote(
  core: DesignCoreState,
  detail: CatalogProductDetail,
  quantity: number,
): PreparedCatalogQuote {
  const { model, product, productConfig: selected } = core
  if (editorRequiresQuote(core) || !product) return requireQuote()
  if (detail.id !== product.id || detail.slug !== product.slug || detail.readiness?.pricing === "quote_required") return requireQuote()
  // The editor's advanced controls do not map to catalogue options
  // (the preset bridge's rule, preset-catalog-quote.ts): a design
  // carrying them must not be priced as if it did not.
  if (model.finishing !== "none" || model.lamination !== "none" || model.adhesiveStrip !== "none" || (model.fluteType !== undefined && model.fluteType !== "E")) return requireQuote()
  if (!Number.isInteger(quantity) || quantity < detail.moq) throw new Error("Quantity is below the minimum or is not a whole number.")
  const { length, width, height } = model.dimensions ?? ({} as DesignCoreState["model"]["dimensions"])
  if (!Number.isFinite(length) || length <= 0 || !Number.isFinite(width) || width <= 0) return requireQuote()
  // Geometry travels as dimensions (unit mm, the editor's own
  // unit). Height rides only when it is a real positive value —
  // the endpoint's schema takes it as optional-positive. No
  // variantId is ever sent: with one, the server would price the
  // variant's preset dimensions instead of the designed size.
  const dimensions: CatalogQuoteRequest["dimensions"] = {
    length,
    width,
    ...(Number.isFinite(height) && height > 0 ? { height } : {}),
    unit: "mm",
  }
  // The config the backend was built to resolve from an editor
  // design: canonical keys for the axes the editor state maps,
  // plus the designConfig alias keys (selectedMaterial /
  // selectedFinish / selectedSize) the pricing service resolves
  // explicitly. The canonical 'size' key is never sent — with no
  // variant it would make the server price a base size instead of
  // the designed dimensions.
  const config: Record<string, string> = {}
  if (selected?.selectedMaterial) config.selectedMaterial = selected.selectedMaterial
  if (selected?.selectedFinish) config.selectedFinish = selected.selectedFinish
  if (selected?.selectedSize) config.selectedSize = selected.selectedSize
  const editorValues: Record<string, string | undefined> = {
    material: selected?.selectedMaterial ?? model.material,
    printColors: PRINT_MODE_BY_COLOUR[model.colorVariant],
    printSides: model.printCoverage === "outside" ? "outside_only" : undefined,
    finish: selected?.selectedFinish,
  }
  for (const option of detail.options) {
    if (option.key === "size") continue
    const known = option.key in editorValues
    const value = known ? editorValues[option.key] : undefined
    if (value !== undefined) {
      // An editor selection the product does not offer must refuse,
      // never be dropped so a different configuration gets priced.
      if (!option.values.some((v) => v.value === value)) return requireQuote()
      config[option.key] = value
      continue
    }
    // Axes the editor state itself carries must resolve: an
    // unmapped print mode or print side is a refusal, not a silent
    // fall back to the catalogue default.
    if (option.key === "material" || option.key === "printColors" || option.key === "printSides") return requireQuote()
    // 'finish' with no selection, and option families the editor
    // has no axis for: the server resolves its own default when
    // one exists; a required axis with no default cannot be priced
    // from this design's state.
    if (option.required && !option.values.some((v) => v.isDefault)) return requireQuote()
  }
  return { slug: product.slug, productId: product.id, body: { quantity, dimensions, config } }
}

/** Validate the response is THIS configuration's price and shape
 *  the display fields the editor surfaces already render. Unlike
 *  the preset bridge there is no tax refusal here: the bridge's
 *  nonzero-tax rule guards its own cart-parity handoff for mailer
 *  presets; the general path displays the server's totals with
 *  the VAT line exactly as returned. */
export function normalizeCatalogQuote(prepared: PreparedCatalogQuote, data: CatalogQuote) {
  const { body } = prepared
  if (data.product.id !== prepared.productId || data.quantity !== body.quantity) return requireQuote()
  // The resolved config must echo the priced axes this request
  //  actually sent (the bridge's rule): a response pricing
  //  different options is not this configuration's price. Axes the
  //  server resolved from its own defaults (not sent) are its own.
  for (const option of data.config) {
    const sent = body.config[option.key]
    if (sent !== undefined && sent !== option.value) return requireQuote()
  }
  for (const key of ["material", "printColors", "printSides", "finish"]) {
    const sent = body.config[key]
    if (sent !== undefined && !data.config.some((o) => o.key === key && o.value === sent)) return requireQuote()
  }
  const { total, subtotal, tax, shippingEstimate } = data.breakdown
  if (![total, subtotal, tax, shippingEstimate].every((n) => Number.isFinite(n) && n >= 0) || data.material.currency !== "EGP") throw new Error("Price unavailable")
  const merchandiseTotal = Math.round((subtotal + tax) * 100) / 100
  if (Math.round((merchandiseTotal + shippingEstimate) * 100) / 100 !== total) return requireQuote()
  return {
    ...data,
    totalPrice: total,
    total,
    unit: total / data.quantity,
    currency: data.material.currency,
    merchandiseTotal,
    merchandiseUnit: Math.round((merchandiseTotal / data.quantity) * 100) / 100,
    prepared: { ...prepared, variantId: data.variant.id ?? undefined, sku: data.variant.sku },
  }
}
export type EditorCatalogQuote = ReturnType<typeof normalizeCatalogQuote>

/** A server answer means QUOTE_REQUIRED only through the structured
 *  reason the client carries, or the fixed "QUOTE_REQUIRED:"
 *  prefix of the server's own sentence (the flow quote machine's
 *  rule, flow-quote-machine.ts) — a plain error's text is never a
 *  quote signal. */
export function isQuoteRequiredError(error: unknown): boolean {
  const reason = (error as { reason?: unknown } | null)?.reason
  if (reason === "QUOTE_REQUIRED") return true
  const serverMessage = (error as { serverMessage?: unknown } | null)?.serverMessage
  return typeof serverMessage === "string" && serverMessage.startsWith("QUOTE_REQUIRED:")
}

/** Ask the real pricing path for the current configuration.
 *  Throws PresetQuoteRequired for every refusal (local or the
 *  server's own QUOTE_REQUIRED) so the surface renders the same
 *  refusal state as today; any other failure propagates as an
 *  error (the unavailable state). */
export async function requestCatalogQuote(
  core: DesignCoreState,
  detail: CatalogProductDetail,
  quantity: number,
): Promise<EditorCatalogQuote> {
  const prepared = prepareCatalogQuote(core, detail, quantity)
  let data: CatalogQuote
  try {
    const response = await together(
      "catalog-quote:" + prepared.slug + ":" + JSON.stringify(prepared.body),
      () => apiPost<CatalogQuote>(`/catalog/${encodeURIComponent(prepared.slug)}/quote`, prepared.body),
    )
    if (!response.success || !response.data) throw new Error("Price unavailable")
    data = response.data
  } catch (error) {
    if (isQuoteRequiredError(error)) throw new PresetQuoteRequired("Quote required")
    throw error
  }
  return normalizeCatalogQuote(prepared, data)
}

/** The editor surface's price: a strict preset quote when the
 *  configuration IS a catalogue preset, otherwise the real pricing
 *  path's quote for the configuration as designed. Both carry the
 *  same display fields; only the preset's `prepared` pins a
 *  variant identity. */
export type EditorPriceQuote = EditorPresetQuote | EditorCatalogQuote

/** The editor surface's full price resolution (the preset hook's
 *  request function delegates here). */
export async function requestEditorPriceQuote(
  core: DesignCoreState,
  quantity: number,
): Promise<EditorPriceQuote> {
  if (editorRequiresQuote(core) || !core.product) throw new PresetQuoteRequired("Quote required")
  const detail = await together("detail:" + core.product.slug, () =>
    apiGet<CatalogProductDetail>(`/catalog/${encodeURIComponent(core.product!.slug)}`),
  )
  if (!detail.success || !detail.data) throw new Error("Price unavailable")
  // Stage 1 — the strict preset bridge, exactly as before. Only its
  // structural refusal (this configuration is not a catalogue
  // preset) falls through to stage 2; its other errors, and every
  // outcome once a preset is prepared (the quote call and the
  // response normalization, including the nonzero-tax refusal),
  // keep the previous behaviour untouched.
  let prepared: PreparedPresetQuote | null = null
  try {
    prepared = preparePresetQuote(core, detail.data, quantity)
  } catch (error) {
    if (!(error instanceof PresetQuoteRequired)) throw error
  }
  if (!prepared) {
    // Stage 2 (Q2) — widen the SURFACE to the real pricing path
    // for configurations that already have a configured price
    // basis. The priced SET is unchanged: prepareCatalogQuote
    // refuses locally what the path cannot price as designed, and
    // the server's own QUOTE_REQUIRED maps back to the refusal.
    return requestCatalogQuote(core, detail.data, quantity)
  }
  const response = await together(
    "quote:" + prepared.slug + ":" + JSON.stringify(prepared.body),
    () => apiPost<CatalogQuote>(`/catalog/${encodeURIComponent(prepared.slug)}/quote`, prepared.body),
  )
  if (!response.success || !response.data) throw new Error("Price unavailable")
  return normalizePresetQuote(prepared, response.data)
}
