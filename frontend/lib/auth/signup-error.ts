// Signup failure text (T133 + follow-up). The signup page posts to /api/auth/signup (a Next proxy
// for the backend /auth/register). The failure body carries the backend's machine-readable `error`
// CODE (the proxy forwards it); this file maps that code to a translated sentence. The raw server
// `message` is never rendered. It is used only to tell a password problem from an email problem
// when the backend reports both under PASSWORD_INVALID (see below).
//
// Grounded in the backend (auth.controller.ts + utils/password.validator.ts):
// - EMAIL_ALREADY_EXISTS: 409 on a duplicate email.
// - PASSWORD_WEAK: the password policy failed. The policy is a length of PASSWORD_MIN_LENGTH to
//   PASSWORD_MAX_LENGTH (env, defaults 8 and 128) and no leading or trailing whitespace. The page
//   already blocks under 8 characters, so over-long or edge-whitespace passwords are what reach this.
// - PASSWORD_INVALID: the register request failed zod validation. The backend reuses this code for
//   every zod issue, including "Invalid email format", so the message text picks the sentence.
// The backend limits are environment-configurable (PASSWORD_MIN_LENGTH / PASSWORD_MAX_LENGTH), so the
// sentences deliberately state no numbers: the deployed policy is not known to the client. The Arabic
// sentences are suggestions for review.

export const PASSWORD_RULE_TEXT = {
  en: "This password was not accepted. Use a password that is not too short or too long, with no space at the start or end.",
  ar: "لم يتم قبول كلمة المرور. استخدم كلمة مرور ليست قصيرة جدًا ولا طويلة جدًا، دون مسافة في بدايتها أو نهايتها.",
} as const

export function signupErrorText(
  errorCode: string | undefined | null,
  language: string,
  serverMessage?: string | null,
): string {
  const ar = language === "ar"
  if (errorCode === "EMAIL_ALREADY_EXISTS") {
    return ar ? "هذا البريد الإلكتروني مسجل مسبقًا" : "Email address is already registered"
  }
  if (errorCode === "PASSWORD_WEAK") return ar ? PASSWORD_RULE_TEXT.ar : PASSWORD_RULE_TEXT.en
  if (errorCode === "PASSWORD_INVALID") {
    if (typeof serverMessage === "string" && /email/i.test(serverMessage)) {
      return ar ? "يرجى إدخال بريد إلكتروني صالح" : "Please enter a valid email address"
    }
    if (typeof serverMessage === "string" && /password/i.test(serverMessage)) {
      return ar ? PASSWORD_RULE_TEXT.ar : PASSWORD_RULE_TEXT.en
    }
  }
  return ar ? "فشل إنشاء الحساب" : "Failed to create account"
}

// Body the Next proxy returns on a backend failure: the message plus the backend's machine-readable
// code, forwarded only when it has the code shape (so arbitrary text never reaches the page as a code).
export function signupFailureBody(data: unknown): { message: string; error?: string } {
  const d = (data && typeof data === "object" ? data : {}) as { message?: unknown; error?: unknown }
  const message = typeof d.message === "string" && d.message ? d.message : "Registration failed"
  const code = typeof d.error === "string" && /^[A-Z][A-Z0-9_]{2,59}$/.test(d.error) ? d.error : undefined
  return code ? { message, error: code } : { message }
}
