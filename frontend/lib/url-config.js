"use strict";

/**
 * URL configuration contract (single source for the frontend).
 *
 * NEXT_PUBLIC_API_URL / NEXT_PUBLIC_APP_URL are ORIGIN ONLY
 * (scheme://host[:port]); code appends paths such as /api itself.
 * Production requires HTTPS public origins: no localhost, loopback,
 * private, link-local, CGNAT or metadata addresses, and no fallback.
 * Development/test may use HTTP localhost origins explicitly.
 * Error messages name the variable and the reason only; values are
 * never printed.
 */

class UrlConfigError extends Error {
  constructor(varName, reason) {
    super(`${varName}: ${reason}`);
    this.name = "UrlConfigError";
    this.varName = varName;
  }
}

function isProduction() {
  return process.env.NODE_ENV === "production";
}

function parseIpv4(host) {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const nums = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    nums.push(n);
  }
  return nums;
}

function isNonPublicIpv4(nums) {
  const [a, b] = nums;
  return (
    a === 0 || // "this network"
    a === 10 || // private
    a === 127 || // loopback
    (a === 169 && b === 254) || // link-local (incl. cloud metadata)
    (a === 172 && b >= 16 && b <= 31) || // private
    (a === 192 && b === 168) || // private
    (a === 100 && b >= 64 && b <= 127) || // CGNAT (incl. some metadata)
    (a === 192 && b === 0) || // IETF special registry / TEST-NET-1-ish
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    (a === 198 && b === 51) || // TEST-NET-2
    (a === 203 && b === 0) || // TEST-NET-3
    a >= 240 // reserved / broadcast
  );
}

function isNonPublicHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host.endsWith(".local") || host.endsWith(".internal")) return true;

  const v4 = parseIpv4(host);
  if (v4) return isNonPublicIpv4(v4);

  if (host.includes(":")) {
    // IPv6 literal (URL.hostname strips the brackets).
    const h = host.toLowerCase();
    if (h === "::1" || h === "::") return true;
    if (/^fe[89ab]/.test(h)) return true; // fe80::/10 link-local
    if (/^f[cd]/.test(h)) return true; // fc00::/7 unique-local
    if (h.startsWith("2001:db8:") || h === "2001:db8::") return true; // documentation
    const mapped = h.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) {
      const inner = parseIpv4(mapped[1]);
      return inner ? isNonPublicIpv4(inner) : true;
    }
    return false;
  }

  return false;
}

function parseUrl(value, varName) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new UrlConfigError(varName, "value is not a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UrlConfigError(varName, "only http/https URLs are allowed");
  }
  if (!url.hostname) {
    throw new UrlConfigError(varName, "URL must include a host");
  }
  if (url.username || url.password) {
    throw new UrlConfigError(varName, "userinfo is not allowed");
  }
  if (url.search || url.hash) {
    throw new UrlConfigError(varName, "query and hash are not allowed");
  }
  return url;
}

function assertProductionPublic(url, varName, production) {
  if (!production) return;
  if (url.protocol !== "https:") {
    throw new UrlConfigError(varName, "production requires an https URL");
  }
  if (isNonPublicHost(url.hostname)) {
    throw new UrlConfigError(
      varName,
      "production requires a public host (no localhost, loopback, private, link-local, CGNAT or metadata addresses)",
    );
  }
}

/**
 * Validate an origin-only URL and return its normalized origin
 * (lowercase host, default port removed, no trailing slash).
 */
function validatePublicOrigin(value, varName, options = {}) {
  const production = options.production ?? isProduction();
  if (value === undefined || value === null || String(value).trim() === "") {
    if (production || options.required) {
      throw new UrlConfigError(varName, "is required and must be an https origin");
    }
    return undefined;
  }
  const url = parseUrl(String(value).trim(), varName);
  if (url.pathname !== "/" && url.pathname !== "") {
    throw new UrlConfigError(
      varName,
      "must be an origin only (scheme://host[:port]) with no path; code appends paths itself",
    );
  }
  assertProductionPublic(url, varName, production);
  return url.origin;
}

/**
 * Validate a base URL that may carry a path (e.g. https://example.com/shop).
 * Returns the URL without trailing slashes.
 */
function validateBaseUrl(value, varName, options = {}) {
  const production = options.production ?? isProduction();
  if (value === undefined || value === null || String(value).trim() === "") {
    if (production || options.required) {
      throw new UrlConfigError(varName, "is required and must be an https base URL");
    }
    return undefined;
  }
  const url = parseUrl(String(value).trim(), varName);
  assertProductionPublic(url, varName, production);
  return url.href.replace(/\/+$/, "");
}

/**
 * Validate a comma-separated origin list (CORS). Returns normalized,
 * de-duplicated origins.
 */
function validateOriginList(value, varName, options = {}) {
  const production = options.production ?? isProduction();
  const entries = String(value ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (entries.length === 0) {
    if (production || options.required) {
      throw new UrlConfigError(
        varName,
        "is required and must list at least one https origin",
      );
    }
    return [];
  }
  const origins = entries.map((entry) =>
    validatePublicOrigin(entry, varName, { production, required: true }),
  );
  return [...new Set(origins)];
}

/**
 * Normalize an incoming Origin header for comparison, or return null
 * when it is not a serialized http/https origin.
 */
function normalizeOriginHeader(origin) {
  if (!origin || typeof origin !== "string") return null;
  try {
    const url = new URL(origin);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

const DEV_API_ORIGIN = "http://localhost:3000";
const DEV_APP_ORIGIN = "http://localhost:3001";

/** Public API origin (no /api). Production: required, no fallback. */
function getPublicApiOrigin() {
  const value = process.env.NEXT_PUBLIC_API_URL;
  // Inline NODE_ENV check so production bundles dead-code-eliminate the
  // development fallback (and its localhost string) entirely.
  if (!value && process.env.NODE_ENV !== "production") return DEV_API_ORIGIN;
  return validatePublicOrigin(value, "NEXT_PUBLIC_API_URL");
}

/** Public API base including /api, appended exactly once. */
function getPublicApiBase() {
  return `${getPublicApiOrigin()}/api`;
}

/** Public app origin. Production: required, no fallback. */
function getPublicAppOrigin() {
  const value = process.env.NEXT_PUBLIC_APP_URL;
  if (!value && process.env.NODE_ENV !== "production") return DEV_APP_ORIGIN;
  return validatePublicOrigin(value, "NEXT_PUBLIC_APP_URL");
}

module.exports = {
  UrlConfigError,
  isProduction,
  isNonPublicHost,
  validatePublicOrigin,
  validateBaseUrl,
  validateOriginList,
  normalizeOriginHeader,
  getPublicApiOrigin,
  getPublicApiBase,
  getPublicAppOrigin,
};
