/**
 * Batch T184 — the contact page English header typo.
 *
 * The page header's English string was mangled:
 *   "Have a question? We'd love to hear from you.r packaging
 *    solutions? Need a custom quote? …"
 * A stray fragment ("r packaging solutions?") was fused onto
 * "hear from you." — the page's own Arabic branch (T167) has
 * no counterpart to that fragment and reads, sentence for
 * sentence: question / hear from you / need a custom quote /
 * here to help. T167 kept the mangled English byte-identical
 * under its translate-only rule and flagged it for this fix.
 *
 * The correction (a SUGGESTION — the smallest edit that makes
 * the sentence read correctly, keeping its evident meaning):
 * remove the mangled fragment so the header reads
 *   "Have a question? We'd love to hear from you. Need a
 *    custom quote? We're here to help you find the perfect
 *    packaging for your needs."
 *
 * SOURCE PINS ONLY (fs reads). Scoped to THIS tree: the page
 * here is English-only (no language ternary, no Arabic branch)
 * and writes apostrophes as &apos;, so the corrected-text pin
 * matches that form and there is no Arabic-branch guard.
 */
import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8")

const contact = read("../app/(marketing)/contact/page.tsx")

const CORRECTED =
  "Have a question? We&apos;d love to hear from you. Need a custom quote? We&apos;re here to help you find the perfect packaging for your needs."
const TYPO_FRAGMENT = "you.r packaging solutions"

test("contact header: the corrected English sentence is the page's header text", () => {
  // The header wraps across two source lines; normalize whitespace.
  const flat = contact.replace(/\s+/g, " ")
  assert.ok(
    flat.includes(CORRECTED),
    `contact: corrected header text not found in the page`,
  )
})

test("contact header: the mangled fragment is absent", () => {
  assert.ok(
    !contact.includes(TYPO_FRAGMENT),
    `contact: the typo fragment "${TYPO_FRAGMENT}" is still present`,
  )
  assert.ok(
    !contact.includes("you.r"),
    `contact: a "you.r" remnant is still present in the page`,
  )
})

