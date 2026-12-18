import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { registerHealthRoutes } from './health';

async function build(deps: Parameters<typeof registerHealthRoutes>[1]) {
  const server = Fastify();
  registerHealthRoutes(server, deps);
  await server.ready();
  return server;
}

describe('health / readiness', () => {
  it('liveness answers ok without touching dependencies', async () => {
    const server = await build({
      checkDatabase: async () => { throw new Error('db down'); },
      checkRedis: async () => { throw new Error('redis down'); },
    });
    const res = await server.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('ok');
    await server.close();
  });

  it('readiness is 200 when database and redis answer', async () => {
    const server = await build({
      checkDatabase: async () => {},
      checkRedis: async () => 'ready',
    });
    const res = await server.inject({ method: 'GET', url: '/health/ready' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ready', checks: { database: 'ok', redis: 'ready' } });
    await server.close();
  });

  it('readiness is 503 without leaking error details when the database fails', async () => {
    const server = await build({
      checkDatabase: async () => { throw new Error('connection to secret-host refused'); },
      checkRedis: async () => 'ready',
    });
    const res = await server.inject({ method: 'GET', url: '/health/ready' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ status: 'not_ready', checks: { database: 'error', redis: 'ready' } });
    expect(res.body).not.toContain('secret-host');
    await server.close();
  });

  it('readiness is 503 when redis fails or a check times out', async () => {
    const server = await build({
      checkDatabase: async () => {},
      checkRedis: async () => { throw new Error('down'); },
    });
    expect((await server.inject({ method: 'GET', url: '/health/ready' })).statusCode).toBe(503);
    await server.close();

    const slow = await build({
      checkDatabase: () => new Promise<void>(() => {}),
      checkRedis: async () => 'ready',
      timeoutMs: 20,
    });
    expect((await slow.inject({ method: 'GET', url: '/health/ready' })).statusCode).toBe(503);
    await slow.close();
  });
});
