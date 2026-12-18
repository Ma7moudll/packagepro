import { getPublicApiOrigin, UrlConfigError } from "../url-config.js";

/**
 * Server-side only backend origin for route handlers.
 *
 * BACKEND_INTERNAL_URL (e.g. http://backend:3000 inside Docker) is read
 * at runtime and must never be imported by client code or exposed as a
 * NEXT_PUBLIC_* value. When it is unset, server routes fall back to the
 * validated public API origin (development: http://localhost:3000).
 * Internal/private hosts are allowed here by design, except link-local
 * and cloud-metadata addresses, which are never a backend.
 */
export function getBackendInternalOrigin(): string {
  const value = process.env.BACKEND_INTERNAL_URL;
  if (!value) return getPublicApiOrigin();

  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw new UrlConfigError("BACKEND_INTERNAL_URL", "value is not a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UrlConfigError(
      "BACKEND_INTERNAL_URL",
      "only http/https URLs are allowed",
    );
  }
  if (!url.hostname) {
    throw new UrlConfigError("BACKEND_INTERNAL_URL", "URL must include a host");
  }
  if (url.username || url.password) {
    throw new UrlConfigError("BACKEND_INTERNAL_URL", "userinfo is not allowed");
  }
  if (url.search || url.hash) {
    throw new UrlConfigError(
      "BACKEND_INTERNAL_URL",
      "query and hash are not allowed",
    );
  }
  if (url.pathname !== "/" && url.pathname !== "") {
    throw new UrlConfigError(
      "BACKEND_INTERNAL_URL",
      "must be an origin only (scheme://host[:port]) with no path; code appends paths itself",
    );
  }
  const host = url.hostname.toLowerCase();
  if (
    host.startsWith("169.254.") ||
    /^fe[89ab]/.test(host) ||
    host === "metadata.google.internal"
  ) {
    throw new UrlConfigError(
      "BACKEND_INTERNAL_URL",
      "link-local/metadata addresses are not allowed",
    );
  }
  return url.origin;
}
