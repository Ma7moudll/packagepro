import type { ApiResponse } from '@shared/types'

function normalizeApiBase(base: string): string {
  const trimmed = base.replace(/\/+$/, '')
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`
}

const API_BASE = normalizeApiBase(
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000/api',
)

export { API_BASE }

/**
 * T93: customer-facing display text for API errors.
 *
 * The backend error envelope is { success:false, error:
 * <code>, message: <server sentence> }. Pages that render
 * an error should show a mapped, translated sentence —
 * never the raw code token and never the server's own
 * wording (which is English, sometimes internal). This
 * table carries the rows of the T92 proposed mapping
 * that are keyed by the envelope CODE. Rows keyed by
 * message pattern (per-product pricing texts, design
 * save texts, Stripe's own messages) are NOT here: they
 * need per-error backend codes first (T92 report §5).
 *
 * The Arabic is ‡ — Muse is not a native Arabic
 * reviewer.
 */
/**
 * T102+T111: the bank-transfer-unavailable sentence exists
 * ONCE, here, and is referenced by both the code-keyed row
 * (PAYMENT_METHOD_UNAVAILABLE in CUSTOMER_ERROR_MESSAGES —
 * the row T98 added on its line) and the reason-keyed row of
 * the same name below, so the two lookups can never drift
 * apart. (Its text is byte-identical to T98's sentence.)
 */
export const BANK_TRANSFER_UNAVAILABLE_MESSAGE = {
  en: "Bank transfer is not available right now. Please contact us to complete your order.",
  ar: "التحويل البنكي غير متاح الآن. تواصل معنا لإتمام طلبك.",
}

export const CUSTOMER_ERROR_MESSAGES: Record<string, { en: string; ar: string }> = {
  VALIDATION_ERROR: {
    en: "The submitted data was not accepted — check the fields and try again.",
    ar: "لم يتم قبول البيانات المرسلة — راجع الحقول وحاول مرة أخرى.",
  },
  NOT_FOUND: { en: "This item is not available.", ar: "هذا العنصر غير متاح." },
  CONFLICT: {
    en: "Something changed while you were working. Review your order and try again.",
    ar: "حدث تغيير أثناء العمل. راجع طلبك وحاول مرة أخرى.",
  },
  AUTHENTICATION_ERROR: {
    en: "Session expired. Please log in again.",
    ar: "انتهت الجلسة. سجّل الدخول مرة أخرى.",
  },
  AUTHORIZATION_ERROR: {
    en: "You don't have access to do this.",
    ar: "ليس لديك صلاحية لهذا الإجراء.",
  },
  CAPTCHA_UNAVAILABLE: {
    en: "Security verification is unavailable. Try again later or contact support.",
    ar: "تعذّر التحقق الأمني. حاول لاحقًا أو تواصل مع الدعم.",
  },
  PAYMENT_METHOD_UNAVAILABLE: BANK_TRANSFER_UNAVAILABLE_MESSAGE,
  INTERNAL_ERROR: { en: "Something went wrong. Please try again.", ar: "حدث خطأ ما. حاول مرة أخرى." },
  REQUEST_ERROR: { en: "Something went wrong. Please try again.", ar: "حدث خطأ ما. حاول مرة أخرى." },
}

/**
 * T102+T111: rows keyed by the error envelope's `reason`
 * field — the reviewer's backend addition (additive,
 * provisional names; omitted when unset, never present on
 * 5xx). A reason names the SPECIFIC failure where the code
 * only names the class, so it is consulted BEFORE the code
 * table. A reason with no row gets the translated generic,
 * never the raw token. QUOTE_REQUIRED has a
 * row for completeness, but the passthrough in
 * customerErrorMessage pre-empts it whenever the server
 * message carries the signal (the flow consumes that
 * signal; it also reads the reason directly). Every Arabic
 * string is ‡ — Muse is not a native Arabic reviewer;
 * all rows are listed in the T102+T111 report for the
 * T100 review sheet. (RFQ_REQUIRED, added by Mission Stage 3,
 * surfaces to admins on PO creation; its row exists because
 * the contract requires one per backend reason.)
 */
export const REASON_ERROR_MESSAGES: Record<string, { en: string; ar: string }> = {
  CART_QUANTITY_MIN: { en: "Quantity must be at least 1.", ar: "يجب أن تكون الكمية 1 على الأقل." },
  CART_DESIGN_MISMATCH: { en: "This design doesn't match the product in your cart.", ar: "هذا التصميم لا يطابق المنتج في سلتك." },
  CART_DESIGN_NOT_OWNED: { en: "This design belongs to another account.", ar: "هذا التصميم يخص حسابًا آخر." },
  CART_ITEM_NOT_FOUND: { en: "That item is no longer in your cart.", ar: "هذا المنتج لم يعد في سلتك." },
  CART_EMPTY: { en: "Your cart is empty.", ar: "سلتك فارغة." },
  CHECKOUT_KEY_INVALID: { en: "This checkout link is no longer valid. Start again from your cart.", ar: "رابط إتمام الطلب هذا لم يعد صالحًا. ابدأ من جديد من سلتك." },
  CHECKOUT_INTENT_MISMATCH: { en: "Something changed while you were checking out. Review your order and try again.", ar: "حدث تغيير أثناء إتمام الطلب. راجع طلبك وحاول مرة أخرى." },
  CHECKOUT_NEEDS_RECOVERY: { en: "Your checkout needs attention before it can continue. Review your order and try again — you have not been charged twice.", ar: "يحتاج طلبك إلى مراجعة قبل أن يستمر. راجع طلبك وحاول مرة أخرى — لم يتم خصم المبلغ مرتين." },
  CHECKOUT_OUTCOME_UNKNOWN: { en: "We couldn't confirm the outcome of this checkout. Check your orders before trying again — you may already have an order.", ar: "لم نتمكن من تأكيد نتيجة إتمام الطلب. تحقق من طلباتك قبل المحاولة مرة أخرى — ربما يكون لديك طلب بالفعل." },
  CHECKOUT_SAVED_ATTEMPT: { en: "You already have a saved checkout attempt for this cart. Review it before starting a new one.", ar: "لديك محاولة إتمام طلب محفوظة لهذه السلة. راجعها قبل بدء محاولة جديدة." },
  VARIANT_UNAVAILABLE: { en: "This variant is not available.", ar: "هذا الخيار غير متاح." },
  VARIANT_MISMATCH: { en: "This variant doesn't match the selected product.", ar: "هذا الخيار لا يطابق المنتج المختار." },
  PAYMENT_CURRENCY_REVIEW: { en: "This payment needs a currency review before it can continue. Please contact us.", ar: "تحتاج هذه العملية إلى مراجعة العملة قبل أن تستمر. تواصل معنا." },
  PAYMENT_METHOD_UNAVAILABLE: BANK_TRANSFER_UNAVAILABLE_MESSAGE,
  PAYMENT_NOT_CAPTURABLE: { en: "This payment can't be completed in its current state.", ar: "لا يمكن إتمام هذه العملية في حالتها الحالية." },
  PAYMENT_AMOUNT_MISMATCH: { en: "The payment amount doesn't match the order total.", ar: "مبلغ الدفع لا يطابق إجمالي الطلب." },
  PAYMENT_METHOD_UNAVAILABLE: BANK_TRANSFER_UNAVAILABLE_MESSAGE,
  QUANTITY_MIN: { en: "Quantity must be at least 1.", ar: "يجب أن تكون الكمية 1 على الأقل." },
  MOQ_NOT_MET: { en: "This product has a minimum order quantity. Increase the quantity and try again.", ar: "لهذا المنتج حد أدنى لكمية الطلب. زِد الكمية وحاول مرة أخرى." },
  QUOTE_REQUIRED: { en: "This product is priced on request. Contact us for a quote.", ar: "هذا المنتج يُسعَّر عند الطلب. تواصل معنا لطلب عرض سعر." },
  RFQ_REQUIRED: { en: "No approved supplier price exists for this item yet — a supplier RFQ must be run before a purchase order can be created.", ar: "لا يوجد سعر مورّد معتمد لهذا البند بعد — يجب إجراء طلب تسعير من المورّدين قبل إنشاء أمر الشراء." },
  PAYMENT_REFERENCE_DUPLICATE: { en: "This payment reference has already been recorded. Check the payment ledger before recording it again.", ar: "مرجع الدفع هذا مسجل من قبل. راجع سجل المدفوعات قبل تسجيله مرة أخرى." },
  PAYMENT_PROVIDER_TXN_DUPLICATE: { en: "This provider transaction has already been recorded.", ar: "معاملة مقدم الخدمة هذه مسجلة من قبل." },
  PAYMENT_OVERPAYMENT: { en: "This payment would exceed the amount due on the order.", ar: "هذه الدفعة تتجاوز المبلغ المستحق على الطلب." },
  PAYMENT_TERMS_FROZEN: { en: "Payment terms can no longer be changed: payments have already been recorded against this order.", ar: "لا يمكن تغيير شروط الدفع بعد الآن: تم تسجيل دفعات على هذا الطلب بالفعل." },
  PAYMENT_TERMS_AGREEMENT_FROZEN: { en: "Payment terms can no longer be changed: these terms were agreed with the customer when the quote was accepted.", ar: "لا يمكن تغيير شروط الدفع بعد الآن: تم الاتفاق على هذه الشروط مع العميل عند قبول عرض السعر." },
  QUOTE_PAYMENT_TERMS_REQUIRED: { en: "This quote has no payment terms yet. Add payment terms before issuing it.", ar: "عرض السعر هذا ليس له شروط دفع بعد. أضف شروط الدفع قبل إصداره." },
  QUOTE_MATERIAL_REQUIRED: { en: "This quote has no recorded material yet. Record a material before issuing it.", ar: "عرض السعر هذا ليس له خامة مسجلة بعد. سجّل خامة قبل إصداره." },
  QUOTE_MATERIAL_UNKNOWN: { en: "The recorded material isn't in the material catalogue. Choose a catalogue material and try again.", ar: "الخامة المسجلة غير موجودة في كتالوج الخامات. اختر خامة من الكتالوج وحاول مرة أخرى." },
  QUOTE_MATERIAL_INACTIVE: { en: "This material is no longer active. Choose an active material and try again.", ar: "هذه الخامة لم تعد نشطة. اختر خامة نشطة وحاول مرة أخرى." },
  DEPOSIT_NOT_SATISFIED: { en: "The required deposit for this order has not been received yet, so the purchase order cannot be sent to the supplier.", ar: "لم يتم استلام العربون المطلوب لهذا الطلب بعد، لذلك لا يمكن إرسال أمر الشراء إلى المورّد." },
  PO_NOT_SENDABLE: { en: "This purchase order cannot be sent in its current state.", ar: "لا يمكن إرسال أمر الشراء هذا في حالته الحالية." },
  // Arabic wording supplied by Mahmoud (Phase C / F3, DEC-4).
  PO_CANCELLATION_BLOCKED: { en: "This purchase order can no longer be cancelled: production has already started, quality work is open, or the order has shipped.", ar: "لا يمكن إلغاء أمر الشراء هذا بعد الآن: فقد بدأ الإنتاج بالفعل، أو توجد فحوصات جودة أو إعادة شغل مفتوحة، أو تم شحن الطلب." },
  IDEMPOTENCY_KEY_CONFLICT: { en: "This order request was already submitted with different details. Please review and try again.", ar: "‡ تم إرسال طلب الشراء هذا من قبل بتفاصيل مختلفة. يرجى المراجعة والمحاولة مرة أخرى." },
  PO_CLOSED_FOR_PRODUCTION: { en: "This purchase order is closed, so production cannot continue on it.", ar: "‡ أمر الشراء هذا مغلق، فلا يمكن متابعة الإنتاج عليه." },
  PO_REJECTION_REASON_REQUIRED: { en: "A reason is required when rejecting a purchase order.", ar: "يجب ذكر سبب عند رفض أمر الشراء." },
  SPEC_SNAPSHOT_MISSING: { en: "Production can't start yet: no approved specification snapshot is bound to this purchase order. This needs an admin review.", ar: "لا يمكن بدء الإنتاج بعد: لا توجد لقطة مواصفات معتمدة مرتبطة بأمر الشراء هذا. يتطلب ذلك مراجعة إدارية." },
  SPEC_SNAPSHOT_MISMATCH: { en: "Production can't start: the approved specification or design files no longer match what was approved. This needs an admin review.", ar: "لا يمكن بدء الإنتاج: المواصفات المعتمدة أو ملفات التصميم لم تعد مطابقة لما تمت الموافقة عليه. يتطلب ذلك مراجعة إدارية." },
  QA_INSPECTION_INCOMPLETE: { en: "The quality inspection is incomplete: every required checklist item needs a recorded result first.", ar: "فحص الجودة غير مكتمل: كل بند إلزامي في قائمة الفحص يحتاج نتيجة مسجلة أولًا." },
  QA_DECISION_REQUIRED: { en: "This step needs a recorded quality decision that allows it. The inspection may still be awaiting its decision.", ar: "هذه الخطوة تحتاج قرار جودة مسجلًا يسمح بها. قد يكون الفحص ما زال بانتظار قراره." },
  QA_CUSTOMER_APPROVAL_REQUIRED: { en: "A condition that affects your delivered product still needs your recorded approval before the order can proceed.", ar: "شرط يؤثر على المنتج الذي ستستلمه ما زال يحتاج موافقتك المسجلة قبل أن يستمر الطلب." },
  SAMPLE_SUPERSEDED: { en: "This sample was replaced by a newer submission. Review the current submission instead.", ar: "تم استبدال هذه العينة بتسليم أحدث. راجع التسليم الحالي بدلًا منها." },
  REWORK_INVALID_TRANSITION: { en: "This rework step is not allowed from the rework record's current state.", ar: "خطوة إعادة العمل هذه غير مسموحة من الحالة الحالية لسجل إعادة العمل." },
  REWORK_QUANTITY_INVALID: { en: "A rework quantity is not valid: quantities can't be negative, can't exceed what was produced, and reworking more than required needs a recorded justification.", ar: "كمية إعادة عمل غير صالحة: الكميات لا يمكن أن تكون سالبة ولا تتجاوز المنتج، وإعادة عمل أكثر من المطلوب تحتاج مبررًا مسجلًا." },
  REWORK_REINSPECTION_REQUIRED: { en: "This rework can't be closed yet: a re-inspection and a new quality decision are required first.", ar: "لا يمكن إغلاق إعادة العمل هذه بعد: يلزم إعادة فحص وقرار جودة جديد أولًا." },
  QA_REWORK_OPEN: { en: "Production can't complete while a rework cycle is still open for this run.", ar: "لا يمكن إكمال الإنتاج بينما دورة إعادة عمل ما زالت مفتوحة لهذه التشغيلة." },
  DESIGN_CLAIM_CONFLICT: { en: "The design linked to this quote can't be claimed for a new order — it may already belong to another order, no longer be a draft, or no longer be held by you.", ar: "لا يمكن ربط التصميم المرتبط بعرض السعر هذا بطلب جديد — فقد يكون مرتبطًا بطلب آخر، أو لم يعد مسودة، أو لم يعد بحوزتك." },
  PRODUCT_UNAVAILABLE: { en: "This product is not available.", ar: "هذا المنتج غير متاح." },
  PRODUCT_NOT_FOUND: { en: "This product is not available.", ar: "هذا المنتج غير متاح." },
  OPTION_REQUIRED: { en: "A required option is missing for this product. Choose all required options and try again.", ar: "هناك خيار مطلوب ناقص لهذا المنتج. اختر كل الخيارات المطلوبة وحاول مرة أخرى." },
  OPTION_INVALID: { en: "One of the selected options is not valid for this product.", ar: "أحد الخيارات المحددة غير صالح لهذا المنتج." },
  SIZE_UNKNOWN: { en: "This size is not recognised for this product.", ar: "هذا المقاس غير معروف لهذا المنتج." },
  SIZE_REQUIRED: { en: "Choose a size for this product.", ar: "اختر مقاسًا لهذا المنتج." },
  DIMENSIONS_INVALID: { en: "These dimensions are not valid for this product.", ar: "هذه الأبعاد غير صالحة لهذا المنتج." },
  DIMENSIONS_OUT_OF_RANGE: { en: "These dimensions are outside the allowed range for this product.", ar: "هذه الأبعاد خارج النطاق المسموح لهذا المنتج." },
}

export const GENERIC_ERROR_MESSAGE = {
  en: "Something went wrong. Please try again.",
  ar: "حدث خطأ ما. حاول مرة أخرى.",
}

/**
 * The display message for a failed API call. It is always a mapped, translated sentence, never the
 * server's text. A quote-required answer is recognised from the structured `reason`
 * (QUOTE_REQUIRED, which the backend sets in assertSpecificationPriced and the pricing service);
 * for a backend that predates the reason it is recognised from the server sentence's fixed
 * "QUOTE_REQUIRED:" prefix. Either way the customer sees the existing translated QUOTE_REQUIRED
 * row. Consumers that need the machine signal read `.reason` / `.serverMessage`, not `.message`.
 */
export function customerErrorMessage(
  code: string,
  serverMessage: string | undefined,
  language: string,
  reason?: string,
): string {
  if (!reason && serverMessage && serverMessage.startsWith("QUOTE_REQUIRED:")) reason = "QUOTE_REQUIRED"
  // T102+T111: when the backend sent a reason, the reason
  // channel owns the outcome — a known reason's row, or the
  // translated generic for an unknown one (reason names are
  // provisional; an unrecognised one must not surface as a
  // token, and the brief's rule gives it the generic rather
  // than the coarser code row). With NO reason, the outcome
  // is exactly the T93 behaviour.
  if (reason) {
    const reasonRow = REASON_ERROR_MESSAGES[reason]
    if (reasonRow) return language === "ar" ? reasonRow.ar : reasonRow.en
    return language === "ar" ? GENERIC_ERROR_MESSAGE.ar : GENERIC_ERROR_MESSAGE.en
  }
  const row = CUSTOMER_ERROR_MESSAGES[code]
  if (row) return language === "ar" ? row.ar : row.en
  return language === "ar" ? GENERIC_ERROR_MESSAGE.ar : GENERIC_ERROR_MESSAGE.en
}

/**
 * The language for error text. The API client is not a
 * component, so this reads the same store the language
 * provider itself persists (localStorage "language",
 * written by LanguageProvider.setLanguage). Outside the
 * browser (server-side rendering, tests) there is no
 * store: the safe default is English — the same initial
 * language the provider itself starts from.
 */
/**
 * The display text for a caught error of unknown
 * shape (T133). An ApiClientError already carries
 * the mapped sentence in its message. Anything else
 * — above all a network failure, whose message is
 * the browser's own ("Failed to fetch") — maps to
 * the translated generic sentence, in the language
 * the error hook itself would use. Callers that
 * render a store's or a panel's error verbatim use
 * this instead of a hard-coded English fallback, so
 * raw browser text never reaches the customer.
 */
export function mappedErrorText(err: unknown): string {
  if (err instanceof ApiClientError) return err.message
  return currentErrorLanguage() === "ar" ? GENERIC_ERROR_MESSAGE.ar : GENERIC_ERROR_MESSAGE.en
}

export function currentErrorLanguage(): string {
  try {
    if (typeof localStorage !== "undefined") {
      const saved = localStorage.getItem("language")
      if (saved === "ar" || saved === "en") return saved
    }
  } catch {
    /* no storage available — fall through to the default */
  }
  return "en"
}

export class ApiClientError extends Error {
  status: number
  code: string
  /**
   * T93: the backend's own sentence from the error
   * envelope, preserved for logs and for admin/developer
   * surfaces that should keep showing the specific text
   * (e.g. the admin pending-transfers refusal dialog).
   * `.message` is the customer display text instead.
   */
  serverMessage?: string
  /**
   * T102+T111: the envelope's provisional `reason`, when the
   * backend sent one. Consumers that classify errors (the
   * flow quote machine) read this instead of matching on
   * message text.
   */
  reason?: string

  constructor(status: number, code: string, message: string, serverMessage?: string, reason?: string) {
    super(message)
    this.name = 'ApiClientError'
    this.status = status
    this.code = code
    this.serverMessage = serverMessage
    this.reason = reason
  }
}

function getTokens() {
  if (typeof window === 'undefined') return { accessToken: null, refreshToken: null }
  return {
    accessToken: localStorage.getItem('accessToken'),
    refreshToken: localStorage.getItem('refreshToken'),
  }
}

function setTokens(accessToken: string, refreshToken: string) {
  localStorage.setItem('accessToken', accessToken)
  localStorage.setItem('refreshToken', refreshToken)
}

function clearTokens() {
  localStorage.removeItem('accessToken')
  localStorage.removeItem('refreshToken')
  localStorage.removeItem('user')
  localStorage.removeItem('token')
}

async function refreshAccessToken(): Promise<string | null> {
  const { refreshToken: rt } = getTokens()
  if (!rt) return null

  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: rt }),
    })

    if (!res.ok) {
      clearTokens()
      return null
    }

    const json: ApiResponse<{ accessToken: string; refreshToken: string }> = await res.json()
    if (!json.success || !json.data) {
      clearTokens()
      return null
    }

    setTokens(json.data.accessToken, json.data.refreshToken)
    return json.data.accessToken
  } catch {
    clearTokens()
    return null
  }
}

export async function apiClient<T>(
  path: string,
  options: RequestInit & { params?: Record<string, string> } = {},
): Promise<ApiResponse<T>> {
  const { accessToken } = getTokens()

  let url = `${API_BASE}${path}`

  if (options.params) {
    const searchParams = new URLSearchParams(options.params)
    url += `?${searchParams.toString()}`
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }

  if (accessToken) {
    headers['Authorization'] = `Bearer ${accessToken}`
  }

  const fetchOptions: RequestInit = {
    ...options,
    headers: { ...headers, ...(options.headers as Record<string, string>) },
  }

  delete (fetchOptions as any).params

  let res = await fetch(url, fetchOptions)

  if (res.status === 401 && accessToken) {
    const newToken = await refreshAccessToken()
    if (newToken) {
      headers['Authorization'] = `Bearer ${newToken}`
      res = await fetch(url, { ...fetchOptions, headers: { ...(fetchOptions.headers as Record<string,string>), Authorization: `Bearer ${newToken}` } })
    } else {
      if (typeof window !== 'undefined') {
        window.location.href = '/login'
      }
      throw new ApiClientError(401, 'AUTHENTICATION_ERROR', customerErrorMessage('AUTHENTICATION_ERROR', undefined, currentErrorLanguage()))
    }
  }

  const json = await res.json()

  if (!res.ok) {
    // T93: the envelope carries the code in `error` (the
    // old read of json.code made every code UNKNOWN_ERROR)
    // and the human sentence in `message`. The display
    // message is the mapped customer text; the server's
    // sentence is preserved on .serverMessage.
    const code = json.error || json.code || 'UNKNOWN_ERROR'
    const serverMessage = typeof json.message === 'string' ? json.message : undefined
    const reason = typeof json.reason === 'string' ? json.reason : undefined
    throw new ApiClientError(
      res.status,
      code,
      customerErrorMessage(code, serverMessage, currentErrorLanguage(), reason),
      serverMessage,
      reason,
    )
  }

  return json as ApiResponse<T>
}

export async function apiGet<T>(path: string, params?: Record<string, string>) {
  return apiClient<T>(path, { method: 'GET', params })
}

export async function apiPost<T>(path: string, body?: unknown) {
  return apiClient<T>(path, {
    method: 'POST',
    body: body ? JSON.stringify(body) : undefined,
  })
}

export async function apiPatch<T>(path: string, body?: unknown) {
  return apiClient<T>(path, {
    method: 'PATCH',
    body: body ? JSON.stringify(body) : undefined,
  })
}

export async function apiDelete<T>(path: string) {
  return apiClient<T>(path, { method: 'DELETE' })
}

export function apiMutation<TBody, TResponse>(
  method: 'POST' | 'PATCH' | 'DELETE',
  path: string,
) {
  return async (body: TBody) => {
    const res = await apiClient<TResponse>(path, {
      method,
      body: body ? JSON.stringify(body) : undefined,
    })
    return res.data
  }
}
