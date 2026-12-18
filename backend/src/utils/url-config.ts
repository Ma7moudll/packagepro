/**
 * URL configuration contract (backend mirror of frontend/lib/url-config.js;
 * keep the rules in sync).
 *
 * FRONTEND_URL is a comma-separated list of CORS origins only.
 * FRONTEND_BASE_URL is the single base for email/approval/marketing links
 * and may carry a path (e.g. https://example.com/shop). The first CORS
 * entry is never used as the base.
 * Production requires HTTPS public hosts: no localhost, loopback, private,
 * link-local, CGNAT or metadata addresses, and no fallback.
 * Development/test may use HTTP localhost origins explicitly.
 * Error messages name the variable and the reason only; values are
 * never printed.
 */

export class UrlConfigError extends Error {
  readonly varName: string;
  constructor(varName: string, reason: string) {
    super(`${varName}: ${reason}`);
    this.name = "UrlConfigError";
    this.varName = varName;
  }
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

function parseIpv4(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    nums.push(n);
  }
  return nums;
}

function isNonPublicIpv4(nums: number[]): boolean {
  const [a, b] = nums;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51) ||
    (a === 203 && b === 0) ||
    a >= 240
  );
}

export function isNonPublicHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) return true;
  if (host === "localhost" || host.endsWith(".localhost")) return true;
  if (host.endsWith(".local") || host.endsWith(".internal")) return true;

  const v4 = parseIpv4(host);
  if (v4) return isNonPublicIpv4(v4);

  if (host.includes(":")) {
    const h = host.toLowerCase();
    if (h === "::1" || h === "::") return true;
    if (/^fe[89ab]/.test(h)) return true;
    if (/^f[cd]/.test(h)) return true;
    if (h.startsWith("2001:db8:") || h === "2001:db8::") return true;
    const mapped = h.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) {
      const inner = parseIpv4(mapped[1]);
      return inner ? isNonPublicIpv4(inner) : true;
    }
    return false;
  }

  return false;
}

function parseUrl(value: string, varName: string): URL {
  let url: URL;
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

function assertProductionPublic(
  url: URL,
  varName: string,
  production: boolean,
): void {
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

export interface UrlValidationOptions {
  production?: boolean;
  required?: boolean;
}

export function validatePublicOrigin(
  value: string | undefined | null,
  varName: string,
  options: UrlValidationOptions = {},
): string | undefined {
  const production = options.production ?? isProduction();
  if (value === undefined || value === null || String(value).trim() === "") {
    if (production || options.required) {
      throw new UrlConfigError(
        varName,
        "is required and must be an https origin",
      );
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

export function validateBaseUrl(
  value: string | undefined | null,
  varName: string,
  options: UrlValidationOptions = {},
): string | undefined {
  const production = options.production ?? isProduction();
  if (value === undefined || value === null || String(value).trim() === "") {
    if (production || options.required) {
      throw new UrlConfigError(
        varName,
        "is required and must be an https base URL",
      );
    }
    return undefined;
  }
  const url = parseUrl(String(value).trim(), varName);
  assertProductionPublic(url, varName, production);
  return url.href.replace(/\/+$/, "");
}

export function validateOriginList(
  value: string | undefined | null,
  varName: string,
  options: UrlValidationOptions = {},
): string[] {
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
  ) as string[];
  return [...new Set(origins)];
}

export function normalizeOriginHeader(
  origin: string | undefined | null,
): string | null {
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

const DEV_FRONTEND_BASE = "http://localhost:3001";

/**
 * Single base for email/approval/marketing links. Production: required
 * FRONTEND_BASE_URL, no fallback and never derived from the CORS list.
 * Development/test: explicit value or the local frontend default.
 */
export function getFrontendBaseUrl(
  value: string | undefined = process.env.FRONTEND_BASE_URL,
  production: boolean = isProduction(),
): string {
  if (!value && !production) return DEV_FRONTEND_BASE;
  return validateBaseUrl(value, "FRONTEND_BASE_URL", {
    production,
    required: production,
  }) as string;
}

/** Validated CORS origin list from FRONTEND_URL (origins only). */
export function getCorsOrigins(
  value: string | undefined = process.env.FRONTEND_URL,
  production: boolean = isProduction(),
): string[] {
  const origins = validateOriginList(value, "FRONTEND_URL", { production });
  if (!production) {
    for (const devOrigin of ["http://localhost:3001", "http://localhost:3003"]) {
      if (!origins.includes(devOrigin)) origins.push(devOrigin);
    }
  }
  return origins;
}

/**
 * Fail backend startup clearly when production URL configuration is
 * missing or invalid. Development/test values are validated when set,
 * with HTTP localhost allowed.
 */
export function assertBackendUrlConfig(): void {
  const production = isProduction();
  validateOriginList(process.env.FRONTEND_URL, "FRONTEND_URL", { production });
  validateBaseUrl(process.env.FRONTEND_BASE_URL, "FRONTEND_BASE_URL", {
    production,
  });
}
