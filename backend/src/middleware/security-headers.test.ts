import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { registerSecurityHeaders } from './security-headers';

async function build(production: boolean, trustProxy = false) {
  const server = Fastify({ trustProxy });
  registerSecurityHeaders(server, { production });
  server.get('/probe', async () => ({ ok: true }));
  await server.ready();
  return server;
}

describe('security headers', () => {
  it('sets headers and preserves the response body in production', async () => {
    const server = await build(true);
    const res = await server.inject({ method: 'GET', url: '/probe' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    // Plain HTTP: no HSTS pinning.
    expect(res.headers['strict-transport-security']).toBeUndefined();
    await server.close();
  });

  it('sends HSTS in production only when the request is HTTPS via trusted proxy', async () => {
    const server = await build(true, true);
    const res = await server.inject({
      method: 'GET',
      url: '/probe',
      headers: { 'x-forwarded-proto': 'https' },
    });
    expect(res.headers['strict-transport-security']).toBe('max-age=31536000; includeSubDomains');
    await server.close();
  });

  it('never sends HSTS outside production', async () => {
    const server = await build(false, true);
    const res = await server.inject({
      method: 'GET',
      url: '/probe',
      headers: { 'x-forwarded-proto': 'https' },
    });
    expect(res.headers['strict-transport-security']).toBeUndefined();
    await server.close();
  });
});
