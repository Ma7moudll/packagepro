/**
 * Batch T102+T111 tests: the error envelope's `reason` field.
 *
 * The reviewer's backend now adds a provisional `reason` next to
 * the unchanged `error` code and `message` (omitted when unset,
 * never on 5xx). The client reads reason FIRST, then the T93
 * code rows, then the translated generic. The flow quote machine
 * classifies belowMoq / outOfRange from the reason, falling back
 * to the original server sentence for older backends.
 *
 * Behaviour is asserted through the REAL client with a stubbed
 * fetch (the T93 pattern) and through the real flow machine with
 * an injected quote function. The Arabic is ‡ — Muse is not a
 * native Arabic reviewer; every row is listed in the report for
 * the T100 review sheet.
 */
import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ApiClientError, apiGet, customerErrorMessage } from "../lib/api/client.ts"
import { createFlowQuoteMachine } from "../lib/editor/flow-quote-machine.ts"
import { createFlowState } from "../lib/editor/simple-flow.ts"

function stubFetch(status: number, body: unknown) {
  const original = globalThis.fetch
  globalThis.fetch = (async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  })) as unknown as typeof fetch
  return () => {
    globalThis.fetch = original
  }
}

function stubLanguage(lang: string | null) {
  const g = globalThis as Record<string, unknown>
  const had = "localStorage" in g
  const prev = g.localStorage
  g.localStorage = { getItem: () => lang }
  return () => {
    if (had) g.localStorage = prev
    else delete g.localStorage
  }
}

async function thrown(body: unknown, status = 400): Promise<ApiClientError> {
  const restore = stubFetch(status, body)
  try {
    await apiGet("/anything")
  } catch (e) {
    assert.ok(e instanceof ApiClientError, "throws ApiClientError")
    return e
  } finally {
    restore()
  }
  throw new Error("apiGet did not throw")
}

// The 27 provisional reasons with their exact customer sentences.
const REASON_ROWS: Array<[string, string, string]> = [
  ["CART_QUANTITY_MIN", "Quantity must be at least 1.", "يجب أن تكون الكمية 1 على الأقل."],
  ["CART_DESIGN_MISMATCH", "This design doesn't match the product in your cart.", "هذا التصميم لا يطابق المنتج في سلتك."],
  ["CART_DESIGN_NOT_OWNED", "This design belongs to another account.", "هذا التصميم يخص حسابًا آخر."],
  ["CART_ITEM_NOT_FOUND", "That item is no longer in your cart.", "هذا المنتج لم يعد في سلتك."],
  ["CART_EMPTY", "Your cart is empty.", "سلتك فارغة."],
  ["CHECKOUT_KEY_INVALID", "This checkout link is no longer valid. Start again from your cart.", "رابط إتمام الطلب هذا لم يعد صالحًا. ابدأ من جديد من سلتك."],
  ["CHECKOUT_INTENT_MISMATCH", "Something changed while you were checking out. Review your order and try again.", "حدث تغيير أثناء إتمام الطلب. راجع طلبك وحاول مرة أخرى."],
  ["CHECKOUT_NEEDS_RECOVERY", "Your checkout needs attention before it can continue. Review your order and try again — you have not been charged twice.", "يحتاج طلبك إلى مراجعة قبل أن يستمر. راجع طلبك وحاول مرة أخرى — لم يتم خصم المبلغ مرتين."],
  ["CHECKOUT_OUTCOME_UNKNOWN", "We couldn't confirm the outcome of this checkout. Check your orders before trying again — you may already have an order.", "لم نتمكن من تأكيد نتيجة إتمام الطلب. تحقق من طلباتك قبل المحاولة مرة أخرى — ربما يكون لديك طلب بالفعل."],
  ["CHECKOUT_SAVED_ATTEMPT", "You already have a saved checkout attempt for this cart. Review it before starting a new one.", "لديك محاولة إتمام طلب محفوظة لهذه السلة. راجعها قبل بدء محاولة جديدة."],
  ["VARIANT_UNAVAILABLE", "This variant is not available.", "هذا الخيار غير متاح."],
  ["VARIANT_MISMATCH", "This variant doesn't match the selected product.", "هذا الخيار لا يطابق المنتج المختار."],
  ["PAYMENT_CURRENCY_REVIEW", "This payment needs a currency review before it can continue. Please contact us.", "تحتاج هذه العملية إلى مراجعة العملة قبل أن تستمر. تواصل معنا."],
  ["PAYMENT_NOT_CAPTURABLE", "This payment can't be completed in its current state.", "لا يمكن إتمام هذه العملية في حالتها الحالية."],
  ["PAYMENT_AMOUNT_MISMATCH", "The payment amount doesn't match the order total.", "مبلغ الدفع لا يطابق إجمالي الطلب."],
  ["PAYMENT_METHOD_UNAVAILABLE", "Bank transfer is not available right now. Please contact us to complete your order.", "التحويل البنكي غير متاح الآن. تواصل معنا لإتمام طلبك."],
  ["QUANTITY_MIN", "Quantity must be at least 1.", "يجب أن تكون الكمية 1 على الأقل."],
  ["MOQ_NOT_MET", "This product has a minimum order quantity. Increase the quantity and try again.", "لهذا المنتج حد أدنى لكمية الطلب. زِد الكمية وحاول مرة أخرى."],
  ["QUOTE_REQUIRED", "This product is priced on request. Contact us for a quote.", "هذا المنتج يُسعَّر عند الطلب. تواصل معنا لطلب عرض سعر."],
  ["PRODUCT_UNAVAILABLE", "This product is not available.", "هذا المنتج غير متاح."],
  ["PRODUCT_NOT_FOUND", "This product is not available.", "هذا المنتج غير متاح."],
  ["OPTION_REQUIRED", "A required option is missing for this product. Choose all required options and try again.", "هناك خيار مطلوب ناقص لهذا المنتج. اختر كل الخيارات المطلوبة وحاول مرة أخرى."],
  ["OPTION_INVALID", "One of the selected options is not valid for this product.", "أحد الخيارات المحددة غير صالح لهذا المنتج."],
  ["SIZE_UNKNOWN", "This size is not recognised for this product.", "هذا المقاس غير معروف لهذا المنتج."],
  ["SIZE_REQUIRED", "Choose a size for this product.", "اختر مقاسًا لهذا المنتج."],
  ["DIMENSIONS_INVALID", "These dimensions are not valid for this product.", "هذه الأبعاد غير صالحة لهذا المنتج."],
  ["DIMENSIONS_OUT_OF_RANGE", "These dimensions are outside the allowed range for this product.", "هذه الأبعاد خارج النطاق المسموح لهذا المنتج."],
]

test("T111: all 27 reasons map to their exact EN and AR sentences, never a token", () => {
  assert.equal(REASON_ROWS.length, 27)
  for (const [reason, en, ar] of REASON_ROWS) {
    assert.equal(customerErrorMessage("VALIDATION_ERROR", "server sentence", "en", reason), en, `${reason} EN`)
    assert.equal(customerErrorMessage("VALIDATION_ERROR", "server sentence", "ar", reason), ar, `${reason} AR`)
    assert.ok(!en.includes(reason) && !ar.includes(reason), `${reason} never surfaces as a token`)
  }
})

test("T111: through the real client, reason beats code and is carried on the error", async () => {
  const restoreLang = stubLanguage(null)
  try {
    const e = await thrown(
      { success: false, error: "VALIDATION_ERROR", reason: "MOQ_NOT_MET", message: "Minimum order quantity for this product is 100" },
      400,
    )
    assert.equal(e.code, "VALIDATION_ERROR")
    assert.equal(e.reason, "MOQ_NOT_MET")
    assert.equal(e.message, "This product has a minimum order quantity. Increase the quantity and try again.")
    assert.equal(e.serverMessage, "Minimum order quantity for this product is 100")
  } finally {
    restoreLang()
  }
})

test("T111: an Arabic session gets the Arabic reason sentence through the client", async () => {
  const restoreLang = stubLanguage("ar")
  try {
    const e = await thrown(
      { success: false, error: "NOT_FOUND", reason: "CART_ITEM_NOT_FOUND", message: "Cart item not found" },
      404,
    )
    assert.equal(e.message, "هذا المنتج لم يعد في سلتك.")
  } finally {
    restoreLang()
  }
})

test("T111: no reason falls back to T93 behaviour exactly; an unknown reason gets the generic", async () => {
  const restoreLang = stubLanguage(null)
  try {
    const noReason = await thrown({ success: false, error: "CONFLICT", message: "server sentence" }, 409)
    assert.equal(noReason.reason, undefined)
    assert.equal(noReason.message, "Something changed while you were working. Review your order and try again.")
    const unknown = await thrown(
      { success: false, error: "VALIDATION_ERROR", reason: "SOME_FUTURE_REASON", message: "server sentence" },
      400,
    )
    assert.equal(unknown.reason, "SOME_FUTURE_REASON")
    assert.equal(unknown.message, "Something went wrong. Please try again.")
  } finally {
    restoreLang()
  }
})

test("T111: PAYMENT_METHOD_UNAVAILABLE has ONE source sentence for the code row and the reason row", () => {
  const en = "Bank transfer is not available right now. Please contact us to complete your order."
  const ar = "التحويل البنكي غير متاح الآن. تواصل معنا لإتمام طلبك."
  assert.equal(customerErrorMessage("PAYMENT_METHOD_UNAVAILABLE", "server sentence", "en"), en, "code-keyed lookup")
  assert.equal(customerErrorMessage("PAYMENT_METHOD_UNAVAILABLE", "server sentence", "ar"), ar, "code-keyed lookup AR")
  assert.equal(customerErrorMessage("VALIDATION_ERROR", "server sentence", "en", "PAYMENT_METHOD_UNAVAILABLE"), en, "reason-keyed lookup")
  assert.equal(customerErrorMessage("VALIDATION_ERROR", "server sentence", "ar", "PAYMENT_METHOD_UNAVAILABLE"), ar, "reason-keyed lookup AR")
  const client = readFileSync(new URL("../lib/api/client.ts", import.meta.url), "utf8")
  assert.equal(client.split(en).length - 1, 1, "the sentence literal appears exactly once in client.ts")
})

test("QUOTE_REQUIRED: the display message is the translated row, never the raw server sentence; the signal stays on .reason/.serverMessage", async () => {
  const e = await thrown(
    { success: false, error: "VALIDATION_ERROR", reason: "QUOTE_REQUIRED", message: "QUOTE_REQUIRED: No product-specific rates exist for this product" },
    400,
  )
  assert.equal(e.message, "This product is priced on request. Contact us for a quote.")
  assert.ok(!e.message.includes("QUOTE_REQUIRED"))
  assert.equal(e.reason, "QUOTE_REQUIRED")
  assert.equal(e.serverMessage, "QUOTE_REQUIRED: No product-specific rates exist for this product")
})

function flowState() {
  return createFlowState({ id: "mailer_box", defaultDimensions: { length: 265, width: 195, height: 60 } })
}

function machineThrowing(error: unknown) {
  return createFlowQuoteMachine({
    quote: async () => {
      throw error
    },
  })
}

test("T102: the flow machine classifies from the reason, even when the message is reworded", async () => {
  const state = flowState()
  const errWithReason = (reason: string, message: string, serverMessage?: string) => {
    const e = new ApiClientError(400, "VALIDATION_ERROR", message, serverMessage)
    ;(e as { reason?: string }).reason = reason
    return e
  }
  const m1 = machineThrowing(errWithReason("MOQ_NOT_MET", "This product has a minimum order quantity. Increase the quantity and try again.", "Pricing check failed"))
  await m1.request(state, state.quantity)
  assert.deepEqual(m1.state(), { status: "error", kind: "belowMoq" })
  const m2 = machineThrowing(errWithReason("DIMENSIONS_OUT_OF_RANGE", "These dimensions are outside the allowed range for this product.", "Size check failed"))
  await m2.request(state, state.quantity)
  assert.deepEqual(m2.state(), { status: "error", kind: "outOfRange" })
  const m3 = machineThrowing(errWithReason("QUOTE_REQUIRED", "This product is priced on request. Contact us for a quote.", "Pricing check failed"))
  await m3.request(state, state.quantity)
  assert.deepEqual(m3.state(), { status: "quote" })
})

test("T102: without a reason, the machine falls back to the original server sentence (older backend)", async () => {
  const state = flowState()
  const old = new ApiClientError(400, "VALIDATION_ERROR", "The submitted data was not accepted — check the fields and try again.", "Minimum order quantity for this product is 100")
  const m1 = machineThrowing(old)
  await m1.request(state, state.quantity)
  assert.deepEqual(m1.state(), { status: "error", kind: "belowMoq" })
  const oldRange = new ApiClientError(400, "VALIDATION_ERROR", "The submitted data was not accepted — check the fields and try again.", "Dimensions outside the allowed range for this product")
  const m2 = machineThrowing(oldRange)
  await m2.request(state, state.quantity)
  assert.deepEqual(m2.state(), { status: "error", kind: "outOfRange" })
  const plain = machineThrowing(new Error("Minimum order quantity for this product is 100"))
  await plain.request(state, state.quantity)
  assert.deepEqual(plain.state(), { status: "error", kind: "belowMoq" })
})
