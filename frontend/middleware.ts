import { NextRequest, NextResponse } from 'next/server';

/**
 * Gate for the legacy in-frontend API layer (frontend/app/api/*).
 *
 * Those routes are backed by a mock stack: `frontend/lib/middleware.ts`
 * `withAuth` injects a hardcoded mock user with no token verification, and
 * `frontend/lib/database.ts` is an in-memory mock store. They exist for local
 * UI development only and must never be reachable in a deployed environment.
 * The real API is the Fastify backend (NEXT_PUBLIC_API_URL).
 *
 * Behaviour:
 *  - production: every /api/* request gets 410 Gone (same retirement style as
 *    SEC-03d) unless ENABLE_FRONTEND_MOCK_API=true is set explicitly.
 *  - development: requests pass through so the mock layer keeps working.
 *
 * Single exception: GET /api/stats is allowlisted in production. That route
 * is not mock-backed — it proxies the real backend's GET /api/public/stats
 * (live database aggregates) and the homepage is its real UI consumer.
 * The entry is an exact method + exact path match: no prefix matching, so
 * /api/stats/<anything>, other methods on /api/stats, and every nested
 * legacy path (e.g. /api/payments/webhook) stay 410 in production.
 *
 * Same-origin check (T180, audit F-12): the cookie-authenticated legacy
 * routes — the route files whose identity comes from the `pp_access_token`
 * session cookie via lib/session.ts `auth()` — previously relied on
 * SameSite=Lax as their only CSRF barrier. Where this layer is reachable
 * (every non-production deployment; in production the 410 gate above runs
 * first and the check is unreachable), a state-changing request
 * (POST/PUT/PATCH/DELETE) that presents the session cookie is now rejected
 * with 403 when its Origin header does not match the request's own origin.
 * The check keys on the credential a cross-site request can actually ride
 * on: the ambient session cookie. Requests without that cookie (including
 * Authorization-header requests, whose credential browsers never attach
 * automatically) are untouched, safe methods are untouched, and a request
 * with no Origin header is allowed — non-browser clients send no Origin
 * and are not CSRF vectors, while browsers always send Origin on
 * state-changing requests. Referer is not consulted: Origin is the check.
 */
const PRODUCTION_ALLOWLIST: ReadonlyArray<{ method: string; pathname: string }> = [
  { method: 'GET', pathname: '/api/stats' },
];

const STATE_CHANGING_METHODS: ReadonlySet<string> = new Set([
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
]);

const SESSION_COOKIE_NAME = 'pp_access_token';

function presentsSessionCookie(request: NextRequest): boolean {
  const cookieHeader = request.headers?.get('cookie');
  if (!cookieHeader) return false;
  return cookieHeader
    .split(';')
    .some((part) => part.trim().startsWith(`${SESSION_COOKIE_NAME}=`));
}

function isCrossOriginStateChange(request: NextRequest): boolean {
  if (!STATE_CHANGING_METHODS.has(request.method)) return false;
  if (!presentsSessionCookie(request)) return false;
  const origin = request.headers?.get('origin');
  // No Origin header: not a browser CSRF vector (see header note) — allow.
  if (origin === null || origin === undefined) return false;
  let requestOrigin: string;
  try {
    requestOrigin = new URL(request.url).origin;
  } catch {
    // An Origin was presented but the request's own origin cannot be
    // established — fail closed.
    return true;
  }
  return origin !== requestOrigin;
}

function isProductionAllowlisted(request: NextRequest): boolean {
  return PRODUCTION_ALLOWLIST.some(
    (entry) =>
      entry.method === request.method && entry.pathname === request.nextUrl.pathname
  );
}

export function middleware(request: NextRequest) {
  if (isProductionAllowlisted(request)) {
    return NextResponse.next();
  }

  const mockApiEnabled = process.env.ENABLE_FRONTEND_MOCK_API === 'true';

  if (process.env.NODE_ENV === 'production' && !mockApiEnabled) {
    return NextResponse.json(
      {
        success: false,
        error:
          'This endpoint has been retired. Use the PackagePro API (NEXT_PUBLIC_API_URL) instead.',
      },
      { status: 410 }
    );
  }

  if (isCrossOriginStateChange(request)) {
    return NextResponse.json(
      {
        success: false,
        error: 'Cross-origin requests are not allowed for this endpoint.',
      },
      { status: 403 }
    );
  }

  return NextResponse.next();
}

export const config = {
  matcher: '/api/:path*',
};
