// Batch T32 — the admin template manager flag.
// Default off. When off, the template manager page
// renders its disabled note.

let testOverride: boolean | null = null

export function adminTemplatesEnabled(): boolean {
  if (testOverride !== null) return testOverride
  return typeof process !== "undefined" && process.env?.NEXT_PUBLIC_ADMIN_TEMPLATES === "1"
}

export function setAdminTemplatesForTests(value: boolean | null): void {
  testOverride = value
}
