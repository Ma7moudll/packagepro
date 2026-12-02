// Batch T32 — the admin template manager (logic
// layer, prototype). Pins:
// - the seeded records are the simple flow's
//   templates, active;
// - create / update / duplicate / archive behave as
//   named, in memory only, with unique ids;
// - archived templates leave the default list and
//   stay visible on request;
// - the admin gate: only the ADMIN role can manage
//   templates — and the customer flow module exposes
//   none of the managing operations (customers can
//   only apply a template, pinned in batch T31 and
//   re-pinned here by name).

import { test } from "node:test"
import assert from "node:assert/strict"

import * as admin from "../lib/editor/admin-templates.ts"
import * as flow from "../lib/editor/simple-flow.ts"

const DRAFT = {
  label: { en: "Cafe cup sleeve", ar: "غلاف كوب" },
  productId: "sleeve",
  dimensions: { length: 120, width: 60, height: 90 },
  materialCode: "cardboard-kraft",
}

test("the seed records are the flow templates, all active", () => {
  const seed = admin.seedTemplateRecords()
  assert.equal(seed.length, flow.FLOW_TEMPLATES.length)
  for (const [i, record] of seed.entries()) {
    assert.equal(record.id, flow.FLOW_TEMPLATES[i].id)
    assert.equal(record.productId, flow.FLOW_TEMPLATES[i].productId)
    assert.deepEqual(record.dimensions, flow.FLOW_TEMPLATES[i].dimensions)
    assert.equal(record.status, "active")
  }
})

test("create adds an active record with a fresh unique id", () => {
  const seed = admin.seedTemplateRecords()
  const next = admin.createTemplate(seed, DRAFT)
  assert.equal(next.length, seed.length + 1)
  const created = next[next.length - 1]
  assert.equal(created.status, "active")
  assert.equal(created.productId, "sleeve")
  assert.ok(!seed.some((r) => r.id === created.id), "the id is new")
  const again = admin.createTemplate(next, DRAFT)
  assert.equal(new Set(again.map((r) => r.id)).size, again.length, "ids stay unique")
})

test("update changes fields, never the id; an unknown id changes nothing", () => {
  const seed = admin.seedTemplateRecords()
  const target = seed[0]
  const next = admin.updateTemplate(seed, target.id, { label: { en: "Renamed", ar: "اسم جديد" } })
  assert.equal(next[0].label.en, "Renamed")
  assert.equal(next[0].id, target.id)
  assert.deepEqual(admin.updateTemplate(seed, "nope", { label: { en: "X", ar: "X" } }), seed)
})

test("duplicate copies with a new id and a copy suffix, active even from an archived source", () => {
  const seed = admin.seedTemplateRecords()
  const archived = admin.archiveTemplate(seed, seed[1].id)
  const next = admin.duplicateTemplate(archived, seed[1].id)
  const copy = next[next.length - 1]
  assert.notEqual(copy.id, seed[1].id)
  assert.match(copy.label.en, /\(copy\)$/)
  assert.match(copy.label.ar, /\(نسخة\)$/)
  assert.equal(copy.status, "active")
  assert.deepEqual(copy.dimensions, seed[1].dimensions)
})

test("archive hides a template from the default list but keeps the record", () => {
  const seed = admin.seedTemplateRecords()
  const next = admin.archiveTemplate(seed, seed[0].id)
  assert.equal(admin.listTemplates(next).length, seed.length - 1)
  assert.equal(admin.listTemplates(next, { includeArchived: true }).length, seed.length)
  assert.deepEqual(admin.archiveTemplate(next, seed[0].id), next, "archiving twice is a no-op")
})

test("the admin gate admits only the ADMIN role", () => {
  assert.equal(admin.canManageTemplates("ADMIN"), true)
  for (const role of ["CUSTOMER", "VENDOR", "MANUFACTURER", "", undefined, null]) {
    assert.equal(admin.canManageTemplates(role), false, String(role))
  }
})

test("the customer flow exposes none of the managing operations", () => {
  for (const name of ["createTemplate", "updateTemplate", "duplicateTemplate", "archiveTemplate", "seedTemplateRecords"]) {
    assert.equal((flow as Record<string, unknown>)[name], undefined, `simple-flow must not export ${name}`)
  }
  assert.equal(typeof flow.applyTemplate, "function", "customers can apply a template")
})

test("every manager label exists in both languages, including the prototype notice", () => {
  for (const [key, label] of Object.entries(admin.ADMIN_TEMPLATE_LABELS)) {
    assert.ok(label.en.length > 0 && label.ar.length > 0, key)
  }
  assert.match(admin.ADMIN_TEMPLATE_LABELS.notice.en, /not wired to the backend/)
})
