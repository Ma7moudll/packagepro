import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import Fastify from 'fastify';
import fs from 'fs';
import { prisma } from '../lib/prisma';
import { jwtService } from '../modules/auth/services/jwt.service';

const MODS: Array<[string, string, string]> = [
  ['auth', '../modules/auth/auth.routes', 'authRoutes'], ['pricing', '../modules/pricing/pricing.routes', 'pricingRoutes'],
  ['design', '../modules/designs/design.routes', 'designRoutes'], ['order', '../modules/orders/order.routes', 'orderRoutes'],
  ['payment', '../modules/payments/payment.routes', 'paymentRoutes'], ['prepress', '../modules/prepress/prepress.routes', 'prePressRoutes'],
  ['po', '../modules/purchase-orders/po.routes', 'poRoutes'], ['production', '../modules/production/production.routes', 'productionRoutes'],
  ['consolidation', '../modules/consolidation/consolidation.routes', 'consolidationRoutes'], ['sample', '../modules/samples/sample.routes', 'sampleRoutes'],
  ['shipment', '../modules/shipments/shipment.routes', 'shipmentRoutes'], ['review', '../modules/reviews/review.routes', 'reviewRoutes'],
  ['settlement', '../modules/settlements/settlement.routes', 'settlementRoutes'], ['finance', '../modules/finance/finance.routes', 'financeRoutes'],
  ['handshake', '../modules/handshakes/handshake.routes', 'handshakeRoutes'], ['vendor', '../modules/vendors/vendor.routes', 'vendorRoutes'],
  ['analytics', '../modules/analytics/analytics.routes', 'analyticsRoutes'], ['template', '../modules/templates/template.routes', 'templateRoutes'],
  ['notification', '../modules/notifications/notifications.routes', 'notificationRoutes'], ['cart', '../modules/cart/cart.routes', 'cartRoutes'],
  ['catalog', '../modules/catalog/catalog.routes', 'catalogRoutes'], ['checkout', '../modules/checkout/checkout.routes', 'checkoutRoutes'],
  ['public', '../modules/public/public.routes', 'publicRoutes'], ['file', '../modules/files/files.routes', 'fileRoutes'], ['admin', '../modules/admin/admin.routes', 'adminRoutes'],
];
describe('route sweep (anonymous / deleted-user token / valid token)', () => {
  const rows: any[] = [];
  const registerErrors: string[] = [];
  let ghost: any, real: any;
  beforeAll(async () => {
    const sfx = Date.now() + '' + Math.floor(Math.random() * 1e6);
    real = await prisma.user.create({ data: { email: `rs-real-${sfx}@t.io`, passwordHash: 'x', role: 'CUSTOMER', customer: { create: {} } } as any });
    ghost = await prisma.user.create({ data: { email: `rs-ghost-${sfx}@t.io`, passwordHash: 'x', role: 'ADMIN' } as any });
  });
  it('sweeps', async () => {
    const tok = (u: any) => ({ authorization: 'Bearer ' + jwtService.generateAccessToken(u.id, u.email, u.role) });
    const ghostTok = tok(ghost); const realTok = tok(real);
    await prisma.user.delete({ where: { id: ghost.id } });
    for (const [name, path, exp] of MODS) {
      fs.appendFileSync('/tmp/sweep.prog', name + ' ' + new Date().toISOString() + '\n');
      const app = Fastify({ logger: false });
      const routes: Array<{ method: string; url: string }> = [];
      app.addHook('onRoute', (r) => { for (const m of ([] as string[]).concat(r.method as any)) if (m !== 'HEAD' && m !== 'OPTIONS') routes.push({ method: m, url: r.url }); });
      try { const mod: any = await import(path); await app.register(mod[exp], { prefix: '/api' }); await app.ready(); }
      catch (e: any) { registerErrors.push(`${name}: ${String(e.message).slice(0, 120)}`); await app.close().catch(() => {}); continue; }
      for (const r of routes) {
        const url = r.url.replace(/:[A-Za-z]+/g, '00000000-0000-4000-8000-000000000000').replace(/\*/g, 'x/y');
        const call = async (h: any) => { try { return await Promise.race([app.inject({ method: r.method as any, url, headers: h, payload: ['POST', 'PUT', 'PATCH'].includes(r.method) ? {} : undefined }).then((x) => x.statusCode), new Promise<number>((res) => setTimeout(() => res(-2), 2500))]); } catch { return -1; } };
        rows.push({ module: name, method: r.method, url: r.url, anon: await call({}), ghost: await call(ghostTok), real: await call(realTok) });
      }
      await Promise.race([app.close(), new Promise((r) => setTimeout(r, 2000))]);
    }
    fs.writeFileSync('/tmp/route-sweep.json', JSON.stringify({ rows, registerErrors }, null, 1));
    expect(rows.length).toBeGreaterThan(50);
  }, 280000);
  afterAll(async () => { await prisma.user.deleteMany({ where: { id: real?.id } }).catch(() => {}); });
});
