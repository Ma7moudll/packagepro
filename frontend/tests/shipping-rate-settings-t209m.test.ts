// Batch T209m — the admin shipping-rate setting: the pure
// helpers (behaviour) and the wiring (source pins). The rates
// shown by the finance-page section arrive from the backend
// setting; the fallback bands (55 / 75 / 100 / 150 EGP) live in
// exactly one place — the backend's DEFAULT_SHIPPING_RATES —
// and this file pins that the admin UI never restates them.
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import {
  bandRangeLabel,
  ratesSourceText,
  validateRatesDraft,
  type ShippingRateSettingView,
} from "../lib/admin/shipping-rate-settings.ts"

const defaultsView: ShippingRateSettingView = {
  bands: [
    { maxWeightKg: 2, priceEgp: 55 },
    { maxWeightKg: 5, priceEgp: 75 },
    { maxWeightKg: 10, priceEgp: 100 },
    { maxWeightKg: null, priceEgp: 150 },
  ],
  dimensionalDivisor: 5000,
  surchargeThresholdKg: 5,
  surchargePerKgEgp: 10,
  source: "defaults",
}

const savedView: ShippingRateSettingView = {
  ...defaultsView,
  bands: [{ maxWeightKg: null, priceEgp: 80 }],
  source: "setting",
}

test("the source line tells built-in defaults from saved rates, in both languages", () => {
  assert.equal(
    ratesSourceText(defaultsView, "en"),
    "Built-in default rates — nothing has been saved yet, so these are the rates in effect.",
  )
  assert.equal(
    ratesSourceText(savedView, "en"),
    "Saved rates — these are the rates in effect.",
  )
  assert.equal(
    ratesSourceText(defaultsView, "ar"),
    "أسعار افتراضية مدمجة — لم يُحفظ شيء بعد، فهذه هي الأسعار السارية.",
  )
  assert.equal(ratesSourceText(savedView, "ar"), "أسعار محفوظة — هذه هي الأسعار السارية.")
})

test("band labels name the weight range each band covers", () => {
  assert.equal(bandRangeLabel({ maxWeightKg: 2, priceEgp: 55 }, null, "en"), "Up to 2 kg")
  assert.equal(bandRangeLabel({ maxWeightKg: 5, priceEgp: 75 }, 2, "en"), "Over 2 kg, up to 5 kg")
  assert.equal(bandRangeLabel({ maxWeightKg: null, priceEgp: 150 }, 10, "en"), "Over 10 kg")
  assert.equal(bandRangeLabel({ maxWeightKg: null, priceEgp: 80 }, null, "en"), "Any weight")
})

test("the draft validation mirrors the backend rules", () => {
  const good = validateRatesDraft({
    bands: defaultsView.bands,
    dimensionalDivisor: 5000,
    surchargeThresholdKg: 5,
    surchargePerKgEgp: 10,
  })
  assert.equal(good.ok, true)

  const cases: Array<[any, string]> = [
    [{ bands: [] }, "bands-empty"],
    [{ bands: [{ maxWeightKg: 5, priceEgp: 50 }] }, "last-band-open"],
    [
      {
        bands: [
          { maxWeightKg: null, priceEgp: 50 },
          { maxWeightKg: null, priceEgp: 60 },
        ],
      },
      "open-ended-position",
    ],
    [
      {
        bands: [
          { maxWeightKg: 5, priceEgp: 50 },
          { maxWeightKg: 5, priceEgp: 60 },
          { maxWeightKg: null, priceEgp: 70 },
        ],
      },
      "bands-ascending",
    ],
    [{ bands: [{ maxWeightKg: null, priceEgp: -1 }] }, "price-invalid"],
    [{ bands: [{ maxWeightKg: null, priceEgp: 10.005 }] }, "price-precision"],
    [{ dimensionalDivisor: 0 }, "divisor-invalid"],
    [{ surchargeThresholdKg: -1 }, "threshold-invalid"],
    [{ surchargePerKgEgp: -5 }, "per-kg-invalid"],
  ]
  for (const [partial, error] of cases) {
    const base = {
      bands: defaultsView.bands,
      dimensionalDivisor: 5000,
      surchargeThresholdKg: 5,
      surchargePerKgEgp: 10,
    }
    const result = validateRatesDraft({ ...base, ...partial })
    assert.equal(result.ok, false, JSON.stringify(partial))
    if (!result.ok) assert.equal(result.error, error)
  }
})

test("wiring: the finance page mounts the section and the API module names the real routes", () => {
  const page = readFileSync(new URL("../app/admin/finance/page.tsx", import.meta.url), "utf8")
  assert.match(page, /ShippingRateSettings/)
  const api = readFileSync(new URL("../lib/api/shipping-rate-settings.ts", import.meta.url), "utf8")
  assert.match(api, /"\/admin\/settings\/shipping-rates"/)
  assert.match(api, /apiGet/)
  assert.match(api, /apiPatch/)
})

test("the admin component renders rates from the setting and never restates the fallback bands", () => {
  const component = readFileSync(
    new URL("../components/admin/shipping-rate-settings.tsx", import.meta.url),
    "utf8",
  )
  assert.match(component, /shippingRateSettingsApi/)
  assert.match(component, /ratesSourceText/)
  // The fallback numbers must not be duplicated into the UI:
  // the section displays whatever the backend view returns.
  assert.doesNotMatch(component, /priceEgp:\s*(55|75|100|150)\b/)
  assert.doesNotMatch(component, /maxWeightKg:\s*(2|5|10)\b/)
})
