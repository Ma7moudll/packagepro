/**
 * Batch T101 — the footer contact block is editable from
 * the admin page (the business user's decision, 2026-11-29):
 * the footer reads the saved values. Dec 2 change: the dummy
 * US placeholder fallback was removed — an unset field
 * resolves to null and its footer row is not rendered;
 * showing invented contact data is worse than showing none.
 *
 * The behavioural tests import the resolver dynamically so
 * a missing module fails them individually, not the file.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8")

test("T101: with nothing saved, every contact field is null (no placeholder data)", async () => {
  const { resolveSiteContact } = await import("../lib/site-contact.ts")
  for (const language of ["en", "ar"]) {
    assert.deepEqual(resolveSiteContact(null, language), { phone: null, email: null, address: null })
  }
  // An all-null saved record is the same as nothing saved.
  assert.deepEqual(
    resolveSiteContact({ phone: null, email: null, addressEn: null, addressAr: null }, "en"),
    { phone: null, email: null, address: null },
  )
})

test("T101: saved fields win per field; unset fields are null", async () => {
  const { resolveSiteContact } = await import("../lib/site-contact.ts")
  const saved = { phone: "+20 100 000 0000", email: null, addressEn: "1 Nile St, Cairo", addressAr: null }
  const en = resolveSiteContact(saved, "en")
  assert.equal(en.phone, "+20 100 000 0000")
  assert.equal(en.email, null)
  assert.equal(en.address, "1 Nile St, Cairo")
  // Arabic with no Arabic address saved falls back to the
  // saved English address, not to nothing.
  assert.equal(resolveSiteContact(saved, "ar").address, "1 Nile St, Cairo")
})

test("T101: a saved Arabic address is used on Arabic pages only", async () => {
  const { resolveSiteContact } = await import("../lib/site-contact.ts")
  const saved = { phone: null, email: null, addressEn: "1 Nile St, Cairo", addressAr: "١ شارع النيل، القاهرة" }
  assert.equal(resolveSiteContact(saved, "ar").address, "١ شارع النيل، القاهرة")
  assert.equal(resolveSiteContact(saved, "en").address, "1 Nile St, Cairo")
})

test("T101: the draft validation mirror matches the backend rules", async () => {
  const { validateContactDraft } = await import("../lib/site-contact.ts")
  assert.deepEqual(validateContactDraft({ phone: "", email: "", addressEn: "", addressAr: "" }), { ok: true })
  assert.deepEqual(validateContactDraft({ phone: "+20 (100) 000-0000", email: "shop@example.com", addressEn: "1 Nile St", addressAr: "" }), { ok: true })
  assert.equal(validateContactDraft({ email: "not-an-email" }).ok, false)
  assert.equal(validateContactDraft({ email: "a@b" }).ok, false)
  assert.equal(validateContactDraft({ phone: "call me" }).ok, false)
  assert.equal(validateContactDraft({ phone: "12" }).ok, false)
  assert.equal(validateContactDraft({ addressEn: "x".repeat(301) }).ok, false)
  assert.equal(validateContactDraft({ addressAr: "x".repeat(301) }).ok, false)
})

test("T101: the footer renders the resolver's contact and keeps the phone left-to-right", () => {
  const footer = read("../components/layout/footer.tsx")
  assert.match(footer, /resolveSiteContact\(/)
  assert.match(footer, /dir="ltr"/)
  assert.doesNotMatch(footer, /\{SITE_CONTACT\.phone\}/)
  const api = read("../lib/api/site-contact-settings.ts")
  assert.match(api, /"\/admin\/settings\/site-contact"/)
  assert.match(api, /"\/settings\/site-contact"/)
  const finance = read("../app/admin/finance/page.tsx")
  assert.match(finance, /<SiteContactSettings/)
})
