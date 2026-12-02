/**
 * Form intake for the marketing forms (brief / contact / support / B2B).
 * Every form posts to the ONE backend intake endpoint, which delivers to the
 * single configured site-contact email, tagged with the form's source.
 */

export type FormIntakeSource = 'brief' | 'contact' | 'support' | 'b2b'

export interface IntakePayload {
  source: FormIntakeSource
  name: string
  email: string
  message: string
  phone?: string
  subject?: string
  details?: Record<string, string>
}

const NAME_KEYS = ['name', 'contact', 'contactName', 'company', 'companyName']
const MESSAGE_KEYS = ['message', 'requirements', 'description']
const CORE_KEYS = new Set([...NAME_KEYS, ...MESSAGE_KEYS, 'firstName', 'lastName', 'email', 'phone', 'subject', 'attachments'])

type Fields = Record<string, string> | FormData

function toRecord(fields: Fields): Record<string, string> {
  if (typeof FormData !== 'undefined' && fields instanceof FormData) {
    const record: Record<string, string> = {}
    fields.forEach((value, key) => {
      if (typeof value === 'string') record[key] = value
    })
    return record
  }
  return fields as Record<string, string>
}

export function buildIntakePayload(source: FormIntakeSource, fields: Fields): IntakePayload {
  const record = toRecord(fields)
  const first = (keys: string[]) => {
    for (const key of keys) {
      const value = record[key]?.trim()
      if (value) return value
    }
    return ''
  }
  const fullName = [record.firstName?.trim(), record.lastName?.trim()].filter(Boolean).join(' ')
  const details: Record<string, string> = {}
  for (const [key, value] of Object.entries(record)) {
    const trimmed = value?.trim()
    if (!trimmed || CORE_KEYS.has(key)) continue
    details[key] = trimmed
  }
  return {
    source,
    name: fullName || first(NAME_KEYS),
    email: first(['email']),
    message: first(MESSAGE_KEYS),
    ...(record.phone?.trim() ? { phone: record.phone.trim() } : {}),
    ...(record.subject?.trim() ? { subject: record.subject.trim() } : {}),
    ...(Object.keys(details).length ? { details } : {}),
  }
}

export async function submitFormIntake(source: FormIntakeSource, fields: Fields): Promise<void> {
  // Lazy import: keeps this module loadable in plain Node tests (the API
  // client pulls in fetch/env wiring that only exists in the app runtime).
  const { apiPost } = await import('./client')
  await apiPost('/public/form-submission', buildIntakePayload(source, fields))
}
