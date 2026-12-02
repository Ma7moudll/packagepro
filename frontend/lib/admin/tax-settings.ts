// Batch T81 — pure helpers for the admin VAT setting and the
// customer-facing VAT line. Framework-free and unit-tested;
// the rate itself is never hardcoded anywhere — it arrives
// from the backend setting (admin) or from the priced
// breakdown (customer surfaces).

export interface TaxSettingView {
  enabled: boolean
  /** Percentage, 0–100, at most 2 decimal places. */
  ratePercent: number
  /** Batch T99: whether VAT also applies to shipping. Default off. */
  taxShipping: boolean
  source: "setting" | "env-default"
}

export type RateInputError = "empty" | "nan" | "range" | "precision"

/** Parse the admin rate field with the backend's exact rules. */
export function parseRateInput(
  text: string,
): { ok: true; value: number } | { ok: false; error: RateInputError } {
  const trimmed = text.trim()
  if (trimmed === "") return { ok: false, error: "empty" }
  const value = Number(trimmed)
  if (!Number.isFinite(value)) return { ok: false, error: "nan" }
  if (value < 0 || value > 100) return { ok: false, error: "range" }
  if (Math.round(value * 100) / 100 !== value) return { ok: false, error: "precision" }
  return { ok: true, value }
}

/** "14" for 0.14, "14.25" for 0.1425 — no trailing zeros. */
export function formatPercent(rateDecimal: number): string {
  const pct = Math.round(rateDecimal * 10000) / 100
  return String(pct)
}

/**
 * The customer-facing VAT label with its rate, e.g.
 * "VAT (14%)" / "ضريبة القيمة المضافة (14٪)".
 * Arabic strings are suggestions, not native-reviewed.
 *
 * Unit edge (kept deliberately — documented in T115b): the
 * normaliser accepts both units, so a rate of exactly 1
 * reads as the decimal 1.0 → 100%, and a percent below 1
 * (0.5 meaning 0.5%) is unavoidably read as the decimal
 * 0.5 → 50%. Below 1 the two units cannot be told apart;
 * rates of 1 percent and above are unambiguous.
 */
export function normaliseVatRatePercent(rate: number): number {
  const value = Number(rate)
  if (!Number.isFinite(value)) return 0
  const percent = Math.abs(value) <= 1 ? value * 100 : value
  return Math.min(100, Math.max(0, Math.round(percent * 100) / 100))
}

export function formatVatLabel(rate: number, language: string): string {
  const pct = formatPercent(normaliseVatRatePercent(rate) / 100)
  return language === "ar" ? `ضريبة القيمة المضافة (${pct}٪)` : `VAT (${pct}%)`
}

/** The VAT line is shown only when a tax was actually charged. */
export function showVatLine(tax: number): boolean {
  return tax > 0
}

/**
 * Batch T99 — the shipping VAT switch's label and hint for the
 * admin VAT block. The user's decision (2026-11-29): shipping
 * carries NO VAT by default; this switch is the only way it
 * does. Arabic strings are ‡ suggestions, not native-reviewed.
 */
export function describeTaxShipping(
  taxShipping: boolean,
  language: string,
): { label: string; hint: string } {
  if (language === "ar") {
    return {
      label: "تطبيق ضريبة القيمة المضافة على الشحن ‡",
      hint: taxShipping
        ? "مفتوح: تُحسب الضريبة على المنتجات والشحن معًا. ‡"
        : "مغلق: تُحسب الضريبة على المنتجات فقط، ويُضاف الشحن دون ضريبة. ‡",
    }
  }
  return {
    label: "Apply VAT to shipping",
    hint: taxShipping
      ? "On: VAT is charged on items and shipping together."
      : "Off: VAT is charged on items only; shipping is added untaxed.",
  }
}
