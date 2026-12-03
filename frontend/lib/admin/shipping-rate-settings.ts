// Batch T209m — pure helpers for the admin shipping-rate
// setting. Framework-free and unit-tested. The rates themselves
// are never hardcoded here: they arrive from the backend
// setting, whose fallback (until an admin saves rows) is the
// backend's DEFAULT_SHIPPING_RATES — the pre-T209m constants.
// This module only labels, describes and validates drafts with
// the backend's exact rules.

export interface ShippingRateBand {
  /** Inclusive upper bound in kg of total weight; null = open-ended (last band only). */
  maxWeightKg: number | null
  /** Band price in EGP. */
  priceEgp: number
}

export interface ShippingRateConfig {
  bands: ShippingRateBand[]
  dimensionalDivisor: number
  surchargeThresholdKg: number
  surchargePerKgEgp: number
}

export interface ShippingRateSettingView extends ShippingRateConfig {
  /** 'setting' once an admin has saved a row; 'defaults' before. */
  source: "setting" | "defaults"
}

/**
 * The honest source line: the admin must be able to tell the
 * built-in fallback defaults from rates they saved themselves.
 * Arabic strings are suggestions, not native-reviewed.
 */
export function ratesSourceText(view: ShippingRateSettingView, language: string): string {
  if (language === "ar") {
    return view.source === "defaults"
      ? "أسعار افتراضية مدمجة — لم يُحفظ شيء بعد، فهذه هي الأسعار السارية."
      : "أسعار محفوظة — هذه هي الأسعار السارية."
  }
  return view.source === "defaults"
    ? "Built-in default rates — nothing has been saved yet, so these are the rates in effect."
    : "Saved rates — these are the rates in effect."
}

/** "Up to 2 kg" / "Over 2 kg, up to 5 kg" / "Over 10 kg" / "Any weight". */
export function bandRangeLabel(
  band: ShippingRateBand,
  previousMaxKg: number | null,
  language: string,
): string {
  const kg = (value: number) => (language === "ar" ? `${value} كجم` : `${value} kg`)
  if (band.maxWeightKg === null) {
    if (previousMaxKg === null) return language === "ar" ? "أي وزن" : "Any weight"
    return language === "ar" ? `أكثر من ${kg(previousMaxKg)}` : `Over ${kg(previousMaxKg)}`
  }
  if (previousMaxKg === null) {
    return language === "ar" ? `حتى ${kg(band.maxWeightKg)}` : `Up to ${kg(band.maxWeightKg)}`
  }
  return language === "ar"
    ? `أكثر من ${kg(previousMaxKg)}، حتى ${kg(band.maxWeightKg)}`
    : `Over ${kg(previousMaxKg)}, up to ${kg(band.maxWeightKg)}`
}

/** One-line summary of a rate config, for the confirm dialog. */
export function describeRates(config: ShippingRateConfig, language: string): string {
  const parts: string[] = []
  let previous: number | null = null
  for (const band of config.bands) {
    parts.push(
      `${bandRangeLabel(band, previous, language)}: ${band.priceEgp} ${language === "ar" ? "جنيه" : "EGP"}`,
    )
    previous = band.maxWeightKg
  }
  const surcharge =
    language === "ar"
      ? `الوزن الحجمي ÷ ${config.dimensionalDivisor}؛ زيادة ${config.surchargePerKgEgp} جنيه/كجم فوق ${config.surchargeThresholdKg} كجم`
      : `dimensional weight ÷ ${config.dimensionalDivisor}; surcharge ${config.surchargePerKgEgp} EGP/kg above ${config.surchargeThresholdKg} kg`
  return `${parts.join(" · ")} — ${surcharge}`
}

export type RatesDraftError =
  | "bands-empty"
  | "bands-too-many"
  | "price-invalid"
  | "price-precision"
  | "open-ended-position"
  | "last-band-open"
  | "band-max-invalid"
  | "band-max-precision"
  | "bands-ascending"
  | "divisor-invalid"
  | "divisor-precision"
  | "threshold-invalid"
  | "threshold-precision"
  | "per-kg-invalid"
  | "per-kg-precision"

const isTwoDp = (value: number) => Math.round(value * 100) / 100 === value

/** Validate an editor draft with the backend's exact rules. */
export function validateRatesDraft(
  draft: ShippingRateConfig,
): { ok: true; value: ShippingRateConfig } | { ok: false; error: RatesDraftError } {
  const { bands } = draft
  if (!Array.isArray(bands) || bands.length === 0) return { ok: false, error: "bands-empty" }
  if (bands.length > 20) return { ok: false, error: "bands-too-many" }
  for (let i = 0; i < bands.length; i += 1) {
    const band = bands[i]
    const isLast = i === bands.length - 1
    if (typeof band.priceEgp !== "number" || !Number.isFinite(band.priceEgp) || band.priceEgp < 0) {
      return { ok: false, error: "price-invalid" }
    }
    if (!isTwoDp(band.priceEgp)) return { ok: false, error: "price-precision" }
    if (band.maxWeightKg === null) {
      if (!isLast) return { ok: false, error: "open-ended-position" }
    } else {
      if (isLast) return { ok: false, error: "last-band-open" }
      if (
        typeof band.maxWeightKg !== "number" ||
        !Number.isFinite(band.maxWeightKg) ||
        band.maxWeightKg <= 0
      ) {
        return { ok: false, error: "band-max-invalid" }
      }
      if (!isTwoDp(band.maxWeightKg)) return { ok: false, error: "band-max-precision" }
    }
  }
  for (let i = 1; i < bands.length; i += 1) {
    const prev = bands[i - 1].maxWeightKg
    const curr = bands[i].maxWeightKg
    if (prev !== null && curr !== null && curr <= prev) {
      return { ok: false, error: "bands-ascending" }
    }
  }
  if (
    typeof draft.dimensionalDivisor !== "number" ||
    !Number.isFinite(draft.dimensionalDivisor) ||
    draft.dimensionalDivisor <= 0
  ) {
    return { ok: false, error: "divisor-invalid" }
  }
  if (!isTwoDp(draft.dimensionalDivisor)) return { ok: false, error: "divisor-precision" }
  if (
    typeof draft.surchargeThresholdKg !== "number" ||
    !Number.isFinite(draft.surchargeThresholdKg) ||
    draft.surchargeThresholdKg < 0
  ) {
    return { ok: false, error: "threshold-invalid" }
  }
  if (!isTwoDp(draft.surchargeThresholdKg)) return { ok: false, error: "threshold-precision" }
  if (
    typeof draft.surchargePerKgEgp !== "number" ||
    !Number.isFinite(draft.surchargePerKgEgp) ||
    draft.surchargePerKgEgp < 0
  ) {
    return { ok: false, error: "per-kg-invalid" }
  }
  if (!isTwoDp(draft.surchargePerKgEgp)) return { ok: false, error: "per-kg-precision" }
  return { ok: true, value: draft }
}
