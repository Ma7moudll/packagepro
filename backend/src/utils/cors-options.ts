import type { FastifyCorsOptions } from "@fastify/cors";
import { getCorsOrigins, isProduction, normalizeOriginHeader } from "./url-config";

/**
 * CORS allowlist from FRONTEND_URL (comma-separated origins, CORS only).
 * Entries are parsed and normalized as URLs, so trailing slashes and
 * default ports match the browser's serialized Origin. Production
 * requires https public origins; development adds the local frontend
 * origins. A disallowed Origin is never reflected and '*' is never
 * granted with credentials.
 */
function allowedOriginList(): string[] {
  return getCorsOrigins();
}

/**
 * CORS headers for hand-written (hijacked) SSE responses, which bypass the cors plugin. Same allowlist as
 * corsOptions(): an allowed Origin is echoed; any other or missing Origin gets no CORS grant (never a
 * reflected origin, never '*' with credentials).
 */
export function sseCorsHeaders(origin: string | undefined): Record<string, string> {
  const normalized = normalizeOriginHeader(origin);
  if (normalized && allowedOriginList().includes(normalized)) {
    return {
      'Access-Control-Allow-Origin': normalized,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'Cache-Control',
      Vary: 'Origin',
    };
  }
  return { Vary: 'Origin' };
}

export function corsOptions(): FastifyCorsOptions {
  const production = isProduction();
  // Throws in production when FRONTEND_URL is missing or invalid, so a
  // misconfigured deploy fails at startup instead of rejecting (or
  // allowing) browser requests silently.
  const allowedOrigins = allowedOriginList();

  return {
    origin: (origin, cb) => {
      // Requests with no Origin header (server-to-server, webhooks, curl,
      // same-origin navigation) are not subject to CORS. In production we
      // still only allow them through un-reflected (no CORS headers granted).
      if (!origin) {
        cb(null, !production);
        return;
      }

      const normalized = normalizeOriginHeader(origin);
      cb(null, normalized !== null && allowedOrigins.includes(normalized));
    },
    credentials: true,
  };
}
