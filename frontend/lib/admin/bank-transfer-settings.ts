// Batch T98 — pure helpers for the admin bank-transfer
// details setting. Framework-free and unit-tested. The
// details text itself is never in code: it arrives from
// the backend setting (admin-saved) or the server's env
// fallback, and the business enters the real text in the
// admin page.

export interface BankTransferSettingView {
  savedDetails: string | null
  effectiveDetails: string | null
  source: "setting" | "env" | "none"
}

/** Mirrors the backend's BANK_TRANSFER_DETAILS_MAX_LENGTH. */
export const DETAILS_MAX_LENGTH = 2000

/** Client-side mirror of the backend's draft rules. */
export function validateDetailsDraft(
  text: string,
): { ok: true } | { ok: false; error: "too-long" } {
  if (text.length > DETAILS_MAX_LENGTH) return { ok: false, error: "too-long" }
  return { ok: true }
}

/**
 * The line that tells the admin where the customers'
 * transfer instructions currently come from.
 * Arabic strings are suggestions, not native-reviewed.
 */
export function detailsSourceText(view: BankTransferSettingView, language: string): string {
  if (view.source === "setting")
    return language === "ar"
      ? "محفوظة هنا — هذا النص هو ما يراه العملاء."
      : "Saved here — this text is what customers see."
  if (view.source === "env")
    return language === "ar"
      ? "غير محفوظة هنا بعد — يُطبق حاليًا النص المُعدّ في الخادم."
      : "Not saved here yet — the server's configured text currently applies."
  return language === "ar"
    ? "لا توجد بيانات مُعدّة في أي مكان — التحويل البنكي غير متاح للعملاء."
    : "No details configured anywhere — bank transfer is unavailable to customers."
}
