import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify from 'fastify';
import http from 'node:http';
import { prisma } from '../../lib/prisma';
import { jwtService } from '../auth/services/jwt.service';
import { httpErrorHandler } from '../../utils/http-error-handler';
import { analyticsRoutes } from './analytics.routes';
import { notificationRoutes } from '../notifications/notifications.routes';

// SSE streams authenticate once at connect. Both must re-read the account while open (T53 item 4).
describe.skipIf(process.env.PACKAGEPRO_CONSOLIDATION_DB !== 'yes')('SSE streams re-check the account after connect', () => {
  const app = Fastify();
  let port = 0;
  const tok = (u: any) => ({ authorization: 'Bearer ' + jwtService.generateAccessToken(u.id, u.email, u.role) });
  beforeAll(async () => {
    const u = new URL(process.env.DATABASE_URL || '');
    if (!/^\/packagepro_e2e_consolidation_[a-z0-9]+$/.test(u.pathname) || process.env.NODE_ENV !== 'test') throw Error('disposable DB required');
    app.setErrorHandler(httpErrorHandler);
    await app.register(analyticsRoutes, { prefix: '/api' });
    await app.register(notificationRoutes, { prefix: '/api' });
    await app.listen({ port: 0, host: '127.0.0.1' });
    port = (app.server.address() as any).port;
  });
  afterAll(async () => { await app.close(); await prisma.$disconnect(); });
  const open = (path: string, u: any) => {
    const r = { summaries: [] as number[], ended: false, t0: Date.now(), req: null as any };
    r.req = http.get({ port, host: '127.0.0.1', path, headers: tok(u) }, (res) => {
      res.on('data', (d) => { if (String(d).includes('event: summary')) r.summaries.push(Math.round((Date.now() - r.t0) / 1000)); });
      res.on('end', () => { r.ended = true; }); res.on('close', () => { r.ended = true; });
    });
    r.req.on('error', () => undefined);
    return r;
  };
  it('a demoted admin and a deleted user stop receiving; an untouched admin keeps receiving', async () => {
    const mk = (e: string, role: any) => prisma.user.create({ data: { email: e, passwordHash: 'x', role, emailVerified: true } });
    const demoted = await mk('sse-demoted@t.invalid', 'ADMIN'), kept = await mk('sse-kept@t.invalid', 'ADMIN'), gone = await mk('sse-gone@t.invalid', 'CUSTOMER');
    const a = open('/api/analytics/stream', demoted), b = open('/api/analytics/stream', kept), c = open('/api/notifications/stream', gone);
    await new Promise((r) => setTimeout(r, 2000));
    await prisma.user.update({ where: { id: demoted.id }, data: { role: 'CUSTOMER' } });
    await prisma.user.delete({ where: { id: gone.id } });
    await new Promise((r) => setTimeout(r, 33000));
    const out = { demoted: { summaries: a.summaries, ended: a.ended }, kept: { summaries: b.summaries, ended: b.ended }, deletedNotificationStream: { ended: c.ended } };
    process.stdout.write('SSE ' + JSON.stringify(out) + '\n');
    for (const r of [a, b, c]) r.req.destroy();
    expect(b.summaries.length).toBeGreaterThanOrEqual(2); // control: a still-valid admin gets the 30s refresh
    expect(a.summaries.length).toBe(1);                   // demoted: only the snapshot sent before demotion
    expect(a.ended).toBe(true);
    expect(c.ended).toBe(true);
  }, 60000);
});
