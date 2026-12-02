import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import { prisma } from '../../lib/prisma';
import { httpErrorHandler } from '../../utils/http-error-handler';
import { jwtService } from '../auth/services/jwt.service';
import { settingsRoutes } from './settings.routes';
import { clearTaxSettingCache } from './tax-settings.service';
import { clearBankTransferSettingCache } from './bank-transfer-settings.service';
import { clearSiteContactSettingCache } from './site-contact-settings.service';

// Real HTTP admin gate (real Fastify, real auth middleware, real JWT, real
// Postgres): both settings routes accept an ADMIN and refuse everyone else
// without writing. The role comes from the database, not the token claim.
describe('settings routes admin gate over HTTP', () => {
  const app = Fastify();
  const tag = `gate-${Date.now()}`;
  const users: Record<string, { id: string; email: string; role: string }> = {};
  const auth = (u: { id: string; email: string }, claimedRole: string) => ({
    authorization: 'Bearer ' + jwtService.generateAccessToken(u.id, u.email, claimedRole as any),
  });

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL || '');
    if (!['127.0.0.1', 'localhost'].includes(url.hostname) || process.env.NODE_ENV !== 'test') {
      throw new Error('settings gate fixtures require a local isolated test database');
    }
    app.setErrorHandler(httpErrorHandler);
    await app.register(settingsRoutes, { prefix: '/api' });
    await app.ready();
    for (const role of ['ADMIN', 'CUSTOMER', 'VENDOR'] as const) {
      const email = `${tag}-${role.toLowerCase()}@example.test`;
      const u = await prisma.user.create({ data: { email, passwordHash: 'x', role } });
      users[role] = { id: u.id, email, role };
    }
    await prisma.taxSetting.deleteMany({});
    await prisma.bankTransferSetting.deleteMany({});
    await prisma.siteContactSetting.deleteMany({});
    clearSiteContactSettingCache();
    clearTaxSettingCache();
    clearBankTransferSettingCache();
  });
  afterAll(async () => {
    await prisma.taxSetting.deleteMany({});
    await prisma.bankTransferSetting.deleteMany({});
    await prisma.siteContactSetting.deleteMany({});
    await prisma.auditLog.deleteMany({ where: { userId: { in: Object.values(users).map((u) => u.id) } } });
    await prisma.user.deleteMany({ where: { email: { startsWith: tag } } });
    await app.close();
  });

  const routes = [
    { name: 'tax', url: '/api/admin/settings/tax', body: { enabled: true, ratePercent: 10, taxShipping: true } },
    { name: 'bank-transfer', url: '/api/admin/settings/bank-transfer', body: { details: 'TEST-ONLY details' } },
    { name: 'site-contact', url: '/api/admin/settings/site-contact', body: { phone: '+20 100 000 0000', addressEn: 'TEST ONLY address' } },
  ];

  for (const r of routes) {
    it(`${r.name}: no token is 401, customer and vendor are 403, nothing is written`, async () => {
      const none = await app.inject({ method: 'PATCH', url: r.url, payload: r.body });
      expect(none.statusCode).toBe(401);
      const bad = await app.inject({ method: 'PATCH', url: r.url, headers: { authorization: 'Bearer nope' }, payload: r.body });
      expect(bad.statusCode).toBe(401);
      for (const role of ['CUSTOMER', 'VENDOR']) {
        const w = await app.inject({ method: 'PATCH', url: r.url, headers: auth(users[role], role), payload: r.body });
        expect(w.statusCode, `${role} write`).toBe(403);
        const g = await app.inject({ method: 'GET', url: r.url, headers: auth(users[role], role) });
        expect(g.statusCode, `${role} read`).toBe(403);
      }
      expect(await prisma.taxSetting.count()).toBe(0);
      expect(await prisma.bankTransferSetting.count()).toBe(0);
      expect(await prisma.siteContactSetting.count()).toBe(0);
    });

    it(`${r.name}: a customer whose token CLAIMS ADMIN is still refused (role comes from the DB)`, async () => {
      const w = await app.inject({ method: 'PATCH', url: r.url, headers: auth(users.CUSTOMER, 'ADMIN'), payload: r.body });
      expect(w.statusCode).toBe(403);
      expect(await prisma.taxSetting.count()).toBe(0);
      expect(await prisma.bankTransferSetting.count()).toBe(0);
      expect(await prisma.siteContactSetting.count()).toBe(0);
    });
  }

  it('an admin can write both settings, and each write leaves an audit row with the real admin id', async () => {
    for (const r of routes) {
      const w = await app.inject({ method: 'PATCH', url: r.url, headers: auth(users.ADMIN, 'ADMIN'), payload: r.body });
      expect(w.statusCode, w.body).toBe(200);
      const g = await app.inject({ method: 'GET', url: r.url, headers: auth(users.ADMIN, 'ADMIN') });
      expect(g.statusCode).toBe(200);
    }
    expect((await prisma.taxSetting.findUnique({ where: { id: 'singleton' } }))?.taxShipping).toBe(true);
    expect((await prisma.bankTransferSetting.findUnique({ where: { id: 'singleton' } }))?.details).toBe('TEST-ONLY details');
    const actions = (await prisma.auditLog.findMany({ where: { userId: users.ADMIN.id } })).map((a) => a.action).sort();
    expect((await prisma.siteContactSetting.findUnique({ where: { id: 'singleton' } }))?.phone).toBe('+20 100 000 0000');
    expect(actions).toEqual(['BANK_TRANSFER_DETAILS_CHANGED', 'SITE_CONTACT_CHANGED', 'TAX_SETTING_CHANGED']);
  });

  it('the public site-contact read needs no token and returns only the saved contact fields', async () => {
    clearSiteContactSettingCache();
    const g = await app.inject({ method: 'GET', url: '/api/settings/site-contact' });
    expect(g.statusCode, g.body).toBe(200);
    const data = g.json().data;
    expect(Object.keys(data).sort()).toEqual(['addressAr', 'addressEn', 'email', 'phone']);
    expect(data.phone).toBe('+20 100 000 0000');
  });
});
