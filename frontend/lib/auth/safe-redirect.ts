// Batch T78 — the redirect sanitiser. The auth pages thread a
// `redirect`/`callbackUrl` parameter from page to page (login →
// signup → verify-email → login, T74) and the login page finally
// pushes it. Unsanitised, that is an open redirect: anyone can
// send a victim a /login?redirect=https://evil.example link on
// the real domain.
//
// THE RULE — a value is accepted only if, after one
// decodeURIComponent pass (a decode failure keeps the raw
// value), it is a same-site relative path:
//   * starts with "/"          (kills schemes: javascript:,
//                               data:, https:, and bare hosts)
//   * does not start with "//" (kills protocol-relative URLs)
//   * contains no backslash    (browsers treat \ as /, so
//                               /\evil and \\evil are off-site)
//   * contains no control characters (kills whitespace and
//                               newline smuggling)
// Anything else returns the fallback ("/" at the login page;
// "" at the threading hops, where a bad value is simply dropped
// rather than replaced). Valid in-site paths — including the
// T74 return path /simple-editor — pass through unchanged.

export function safeRedirectPath(
  value: string | null | undefined,
  fallback = "/",
): string {
  if (!value) return fallback
  let candidate = value
  try {
    candidate = decodeURIComponent(value)
  } catch {
    // Not valid percent-encoding: judge the raw value as-is.
  }
  if (!candidate.startsWith("/")) return fallback
  if (candidate.startsWith("//")) return fallback
  if (candidate.includes("\\")) return fallback
  if (/[\u0000-\u001f\u007f]/.test(candidate)) return fallback
  return candidate
}
