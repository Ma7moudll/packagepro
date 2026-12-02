// Batch T101 — the footer contact block (phone, email,
// address), editable from the admin page (the business
// user's decision, 2026-11-29). Framework-free and
// unit-tested. No phone, address or email exists in code:
// the values arrive from the backend setting, and a field
// with no saved value renders NO row in the footer (Dec 2
// change: the dummy US placeholder fallback was removed;
// showing invented contact data is worse than showing
// none). The real values are entered in the admin page.

export interface SiteContact {
  phone: string | null
  email: string | null
  addressEn: string | null
  addressAr: string | null
}

export interface SiteContactView {
  saved: SiteContact
}

/** Mirrors of the backend validation rules (stated in the T101 report). */
export const PHONE_MIN_LENGTH = 5
export const PHONE_MAX_LENGTH = 32
export const EMAIL_MAX_LENGTH = 254
export const ADDRESS_MAX_LENGTH = 300
const PHONE_CHARS = /^[0-9+().\-\s]+$/
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function clean(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim()
  return trimmed ? trimmed : null
}

/**
 * What the footer renders: each saved field wins; an
 * unsaved field is null and its footer row is not
 * rendered. The address is bilingual: the page language's
 * saved address first, then the other language's.
 */
export function resolveSiteContact(
  saved: SiteContact | null,
  language: string,
): { phone: string | null; email: string | null; address: string | null } {
  const phone = clean(saved?.phone)
  const email = clean(saved?.email)
  const addressEn = clean(saved?.addressEn)
  const addressAr = clean(saved?.addressAr)
  // Bilingual address: prefer the page language's address,
  // then the other language's saved one, then no row at all.
  const address =
    language === "ar"
      ? addressAr ?? addressEn
      : addressEn ?? addressAr
  return { phone, email, address }
}

/** Client-side mirror of the backend's per-field rules. An empty field is valid (it clears back to the placeholder). */
export function validateContactDraft(draft: {
  phone?: string
  email?: string
  addressEn?: string
  addressAr?: string
}): { ok: true } | { ok: false; error: "phone" | "email" | "address" } {
  const phone = clean(draft.phone)
  if (phone !== null && (phone.length < PHONE_MIN_LENGTH || phone.length > PHONE_MAX_LENGTH || !PHONE_CHARS.test(phone)))
    return { ok: false, error: "phone" }
  const email = clean(draft.email)
  if (email !== null && (email.length > EMAIL_MAX_LENGTH || !EMAIL_SHAPE.test(email)))
    return { ok: false, error: "email" }
  for (const address of [clean(draft.addressEn), clean(draft.addressAr)]) {
    if (address !== null && address.length > ADDRESS_MAX_LENGTH) return { ok: false, error: "address" }
  }
  return { ok: true }
}
