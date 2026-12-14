import type { FastifyCorsOptions } from "@fastify/cors";
function allowedOriginList(): string[] {
  const isProduction = process.env.NODE_ENV === "production";
  return [
    ...(process.env.FRONTEND_URL ?? "").split(",").map((o) => o.trim()),
    ...(isProduction ? [] : ["http://localhost:3001", "http://localhost:3003"]),
  ].filter((origin): origin is string => Boolean(origin));
}

/**
 * CORS headers for hand-written (hijacked) SSE responses, which bypass the cors plugin. Same allowlist as
 * corsOptions(): an allowed Origin is echoed; any other or missing Origin gets no CORS grant (never a
 * reflected origin, never '*' with credentials).
 */
export function sseCorsHeaders(origin: string | undefined): Record<string, string> {
  if (origin && allowedOriginList().includes(origin)) {
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'Cache-Control',
      Vary: 'Origin',
    };
  }
  return { Vary: 'Origin' };
}

export function corsOptions(): FastifyCorsOptions {
  const isProduction = process.env.NODE_ENV === "production";
  const allowedOrigins = [
    ...(process.env.FRONTEND_URL ?? "").split(",").map((o) => o.trim()),
    ...(isProduction ? [] : ["http://localhost:3001", "http://localhost:3003"]),
  ].filter((origin): origin is string => Boolean(origin));

  if (isProduction && !process.env.FRONTEND_URL) {
    console.warn(
      "⚠️  FRONTEND_URL is not set: all cross-origin browser requests will be rejected.",
    );
  }

  return {
    origin: (origin, cb) => {
      // Requests with no Origin header (server-to-server, webhooks, curl,
      // same-origin navigation) are not subject to CORS. In production we
      // still only allow them through un-reflected (no CORS headers granted).
      if (!origin) {
        cb(null, !isProduction);
        return;
      }

      if (allowedOrigins.includes(origin)) {
        cb(null, true);
      } else {
        // No CORS grant for an unlisted origin; the browser blocks it. An Error here made every such request a 500.
        cb(null, false);
      }
    },
    credentials: true,
  };
}
