/**
 * The one money formatter for the customer surfaces (cart,
 * checkout, orders, billing). Language-independent by
 * design: Latin digits, two decimals, no thousands
 * grouping, amount first and the currency code after —
 * "5750.00 EGP" — the same string in Arabic and English;
 * only the surrounding labels change language.
 *
 * A non-finite amount renders as an em dash rather than
 * "NaN", matching how the catalogue surfaces show a missing
 * price.
 */
export function formatMoneyPlain(amount: number, currency: string = "EGP"): string {
  if (typeof amount !== "number" || !Number.isFinite(amount)) return "—"
  return `${amount.toFixed(2)} ${currency}`
}

/**
 * The rendering form of the money string: the plain string
 * wrapped in a LEFT-TO-RIGHT ISOLATE (U+2066) … POP
 * DIRECTIONAL ISOLATE (U+2069) pair. Inside a right-to-left
 * line the bidi algorithm otherwise flips the amount and
 * its code, so an Arabic screen visually reads
 * "EGP 7155.00"; the isolate pins the run's direction and
 * it reads "7155.00 EGP", as in English.
 *
 * The wrap lives here, in the formatter, not at the render
 * sites: this one function is the only path by which every
 * customer and admin surface prints money (the admin
 * moneyText delegates to it), so one wrap covers all of
 * them and any future caller. Places that need text only
 * use formatMoneyPlain — today those are the contract
 * tests; no production caller composes the string outside
 * the DOM (documents and emails have their own formatters).
 * The missing-amount dash is direction-neutral and stays
 * bare, byte-identical in both forms.
 */
export function formatMoney(amount: number, currency: string = "EGP"): string {
  const plain = formatMoneyPlain(amount, currency)
  if (plain === "—") return plain
  return `\u2066${plain}\u2069`
}
