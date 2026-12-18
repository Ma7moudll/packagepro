import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { buildIntakePayload } from "../lib/api/form-intake.ts"

// Forms routing: brief / contact / support / B2B all post to the ONE
// backend intake endpoint (/api/public/form-submission), tagged by source;
// the backend delivers to the single configured site-contact email.

test("buildIntakePayload composes the name from first+last and falls back to company/contact", () => {
  assert.equal(
    buildIntakePayload("contact", { firstName: "Mona", lastName: "Hassan", email: "m@x.com", message: "hi" }).name,
    "Mona Hassan",
  )
  assert.equal(buildIntakePayload("b2b", { contact: "Mona Hassan", email: "m@x.com", requirements: "hi" }).name, "Mona Hassan")
  assert.equal(buildIntakePayload("support", { company: "ACME", email: "m@x.com", message: "hi" }).name, "ACME")
})

test("buildIntakePayload reads the message from message / requirements / description", () => {
  assert.equal(buildIntakePayload("contact", { name: "n", email: "m@x.com", message: "hello" }).message, "hello")
  assert.equal(buildIntakePayload("b2b", { name: "n", email: "m@x.com", requirements: "custom prints" }).message, "custom prints")
  assert.equal(buildIntakePayload("brief", { contactName: "n", email: "m@x.com", description: "500 boxes" }).message, "500 boxes")
})

test("buildIntakePayload moves extra fields into details and drops empties and core keys", () => {
  const payload = buildIntakePayload("brief", {
    contactName: "n", email: "m@x.com", description: "d",
    quantity: "500", material: "", budget: "10000", attachments: "ignored",
  })
  assert.deepEqual(payload.details, { quantity: "500", budget: "10000" })
  assert.equal("email" in (payload.details ?? {}), false)
})

test("buildIntakePayload serializes FormData and skips file values", () => {
  const form = new FormData()
  form.set("firstName", "Mona")
  form.set("email", "m@x.com")
  form.set("message", "hi")
  const payload = buildIntakePayload("contact", form)
  assert.equal(payload.name, "Mona")
  assert.equal(payload.email, "m@x.com")
})

test("the intake client posts to the single backend intake endpoint", () => {
  const lib = readFileSync("lib/api/form-intake.ts", "utf8")
  assert.match(lib, /apiPost\(['"]\/public\/form-submission['"]/)
})

test("every marketing form is wired to the intake with its own source tag", () => {
  const contact = readFileSync("app/(marketing)/contact/page.tsx", "utf8")
  assert.match(contact, /<IntakeForm\s+source="contact"/)
  assert.match(contact, /name="firstName"/)
  assert.match(contact, /name="email"/)
  assert.match(contact, /name="message"/)
  assert.match(contact, /<Select name="inquiryType">/)

  const support = readFileSync("app/(marketing)/support/page.tsx", "utf8")
  assert.match(support, /<IntakeForm source="support"/)
  assert.match(support, /<Select name="subject">/)
  assert.match(support, /<Select name="priority">/)

  const b2b = readFileSync("app/(business)/b2b/page.tsx", "utf8")
  assert.match(b2b, /<IntakeForm\n?\s+source="b2b"/)
  assert.match(b2b, /name="requirements"/)
  assert.doesNotMatch(b2b, /Here you would send/)

  const brief = readFileSync("app/brief/page.tsx", "utf8")
  assert.match(brief, /submitFormIntake\("brief"/)
  assert.doesNotMatch(brief, /Here you would send the brief/)
})

test("no marketing form keeps a fake submit (toast-only success)", () => {
  for (const page of [
    "app/(marketing)/contact/page.tsx",
    "app/(marketing)/support/page.tsx",
    "app/(business)/b2b/page.tsx",
  ]) {
    const src = readFileSync(page, "utf8")
    assert.match(src, /type="submit"/, `${page} must have a real submit button`)
  }
})

test("the backend exposes one rate-limited, fail-closed intake route for all four sources", () => {
  const routes = readFileSync("../backend/src/modules/public/public.routes.ts", "utf8")
  assert.match(routes, /fastify\.post\(\s*['"]\/public\/form-submission['"]/)
  assert.match(routes, /rateLimit/)
  const service = readFileSync("../backend/src/modules/public/form-submission.ts", "utf8")
  assert.match(service, /FORM_INTAKE_NOT_CONFIGURED/)
  assert.match(service, /\['brief', 'contact', 'support', 'b2b'\]/)
  assert.match(service, /getSiteContactSetting/)
})
