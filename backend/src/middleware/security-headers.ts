import type { FastifyInstance } from 'fastify';

/**
 * Security Headers Plugin.
 *
 * Registered only in production (see registerPlugins in index.ts).
 * This adds the hook directly instead of via server.register(): an
 * encapsulated plugin context would scope onSend to routes declared
 * inside the plugin, and no application route would ever see it.
 * HSTS is sent only when the request actually arrived over HTTPS:
 * `request.protocol` reflects the socket, or X-Forwarded-Proto when
 * TRUST_PROXY is explicitly enabled behind a trusted reverse proxy.
 * Sending HSTS over plain HTTP or in development would pin browsers to
 * an HTTPS endpoint that may not exist yet. `preload` is deliberately
 * omitted: it requires a separate submission and is hard to undo.
 */
export function registerSecurityHeaders(
  server: FastifyInstance,
  opts: { production?: boolean } = {},
) {
  const production = opts.production ?? process.env.NODE_ENV === 'production';
  server.addHook('onSend', async (request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    reply.header('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');

    if (production && request.protocol === 'https') {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }

    const csp = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https:",
      "font-src 'self' data:",
      "connect-src 'self' https:",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ');
    reply.header('Content-Security-Policy', csp);

    // onSend must return the payload; returning undefined would replace
    // every response body.
    return payload;
  });
}
