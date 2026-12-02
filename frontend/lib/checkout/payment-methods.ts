/**
 * T116 (revised to the reviewer's contract): the checkout
 * payment methods come from the backend, not a hardcoded
 * list.
 *
 * Contract:
 * - GET /checkout/payment-methods returns a list of
 *   { key, enabled, reason? } with keys bank_transfer,
 *   fawry, instapay. bank_transfer is enabled only if
 *   configured; fawry and instapay are
 *   always enabled:false with reason "not_integrated".
 * - POST /checkout accepts an optional paymentMethod
 *   ("bank_transfer"); an unknown or unavailable
 *   method returns 409 PAYMENT_METHOD_UNAVAILABLE, whose
 *   customer wording lives in the API client's error-code
 *   table (lib/api/client.ts), not here.
 * - Bank-transfer instructions come from the order's
 *   manualPayment projection after placement (T75), so this
 *   module carries no instructions text and no settings read.
 *
 * The selector never preselects a disabled method: the
 * initial selection is bank_transfer when enabled, else the
 * first enabled method, else none.
 */
import { apiClient } from "../api/client.ts"

export type PaymentMethodKey = "bank_transfer" | "fawry" | "instapay"

export interface PaymentMethodOption {
  key: PaymentMethodKey
  enabled: boolean
  reason?: string
}

const KNOWN_KEYS: readonly string[] = ["bank_transfer", "fawry", "instapay"]

/**
 * Normalises the endpoint payload (the bare list, or the
 * API envelope's data field) into options, in the server's
 * order. Unknown keys and malformed entries are dropped;
 * anything that is not a list yields an empty array, which
 * the page treats the same as a failed load.
 */
export function parsePaymentMethods(payload: unknown): PaymentMethodOption[] {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray((payload as { data?: unknown }).data)
      ? (payload as { data: unknown[] }).data
      : null
  if (!list) return []
  const options: PaymentMethodOption[] = []
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue
    const record = entry as Record<string, unknown>
    if (typeof record.key !== "string" || !KNOWN_KEYS.includes(record.key)) continue
    options.push({
      key: record.key as PaymentMethodKey,
      enabled: record.enabled === true,
      reason: typeof record.reason === "string" ? record.reason : undefined,
    })
  }
  return options
}

/** Loads the methods; null on any failure (the page's fallback signal). */
export async function fetchPaymentMethods(): Promise<PaymentMethodOption[] | null> {
  try {
    const payload = await apiClient("/checkout/payment-methods", { method: "GET" })
    const options = parsePaymentMethods(payload)
    return options.length > 0 ? options : null
  } catch {
    return null
  }
}

/**
 * The method selected when the list arrives: bank transfer
 * when it is enabled, otherwise the first enabled method,
 * otherwise null. A disabled method is never preselected.
 */
export function initialPaymentMethod(options: PaymentMethodOption[]): PaymentMethodKey | null {
  const bank = options.find((o) => o.key === "bank_transfer")
  if (bank?.enabled) return "bank_transfer"
  return options.find((o) => o.enabled)?.key ?? null
}

/**
 * Method names reuse the project's existing wording: the
 * bank-transfer pair is the order page's own (T79), Brand names are not
 * translated.
 */
export function paymentMethodName(key: PaymentMethodKey, language: string): string {
  switch (key) {
    case "bank_transfer":
      return language === "ar" ? "تحويل بنكي" : "Bank transfer"
    case "fawry":
      return "Fawry"
    case "instapay":
      return "InstaPay"
  }
}

/**
 * The pill on a disabled entry: the contract's
 * "not_integrated" reason maps to the coming-soon wording;
 * any other disabled entry reads as not available. Arabic
 * strings are suggestions, not native-reviewed (see the
 * T116 report's list).
 */
export function paymentMethodPill(option: PaymentMethodOption, language: string): string | null {
  if (option.enabled) return null
  if (option.reason === "not_integrated") return language === "ar" ? "قريبًا" : "Coming soon"
  return language === "ar" ? "غير متاح" : "Not available"
}
