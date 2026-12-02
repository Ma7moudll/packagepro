// Fix 1 tests: /api/files/* needs a login (or a short signed link) and a per-folder access rule.
// Real Postgres only: needs a disposable packagepro_e2e_consolidation_* database.
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import Fastify from 'fastify';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { prisma } from '../../lib/prisma';
import { jwtService } from '../auth/services/jwt.service';
import { httpErrorHandler } from '../../utils/http-error-handler';
import { fileRoutes } from './files.routes';
import { signFileUrl } from './file-access';

const U = (n: string) => `00000000-0000-4000-8000-00000000000${n}`;
describe.skipIf(process.env.PACKAGEPRO_CONSOLIDATION_DB !== 'yes')('files route access', () => {
  const app = Fastify();
  const root = path.resolve(process.cwd(), '.data', 'uploads');
  const made: string[] = [];
  const put = (key: string) => { const f = path.join(root, key); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, '%PDF-1.4 x'); made.push(f); };
  let owner: any, stranger: any, vOwner: any, vOther: any, admin: any, po: any, run: any, design: any, ar: any;
  const tok = (u: any, role?: string) => ({ authorization: 'Bearer ' + jwtService.generateAccessToken(u.id, u.email, (role ?? u.role) as any) });
  const get = (key: string, headers: any = {}) => app.inject({ url: `/api/files/${key}`, headers });
  beforeAll(async () => {
    const u = new URL(process.env.DATABASE_URL || '');
    if (!/^\/packagepro_e2e_consolidation_[a-z0-9]+$/.test(u.pathname) || process.env.NODE_ENV !== 'test') throw Error('disposable DB required');
    app.setErrorHandler(httpErrorHandler);
    await app.register(fileRoutes, { prefix: '/api' });
    await app.ready();
    const cust = (e: string) => prisma.user.create({ data: { email: e, passwordHash: 'x', role: 'CUSTOMER', customer: { create: {} } }, include: { customer: true } });
    const vend = (e: string) => prisma.user.create({ data: { email: e, passwordHash: 'x', role: 'VENDOR', vendor: { create: { companyName: 'v', address: 'a', city: 'c', country: 'EG' } } }, include: { vendor: true } });
    owner = await cust('fo@test.invalid'); stranger = await cust('fs@test.invalid');
    vOwner = await vend('fvo@test.invalid'); vOther = await vend('fvs@test.invalid');
    admin = await prisma.user.create({ data: { email: 'fa@test.invalid', passwordHash: 'x', role: 'ADMIN' } });
    const order = await prisma.order.create({ data: { orderNumber: 'FILES-ACC', customerId: owner.customer.id, status: 'in_production', subtotal: 1, tax: 0, total: 1, shippingCost: 0, shippingAddress: {}, shippingName: 'n', shippingPhone: 'p' } });
    po = await prisma.purchaseOrder.create({ data: { orderId: order.id, vendorId: vOwner.vendor.id, poNumber: 'FILES-PO', vendorCost: 1, status: 'confirmed' } });
    run = await prisma.production.create({ data: { poId: po.id, vendorId: vOwner.vendor.id, status: 'sample_production' } });
    design = await prisma.design.create({ data: { ownerId: owner.id } as any });
    const orderDesign = await prisma.design.create({ data: { ownerId: owner.id, orderId: order.id } as any });
    ar = await prisma.approvalRequest.create({ data: { orderId: order.id, designId: orderDesign.id, contentHash: 'h', designSnapshot: {}, printFileId: 'pf', printSha256: 'x', printSnapshotUrl: `/api/files/approval-snapshots/PLACEHOLDER/${U('5')}.pdf`, expiresAt: new Date(Date.now() + 86400000) } });
    // The PO carries the print file and dieline the vendor needs. The proof is not attached to the PO.
    await prisma.purchaseOrder.update({ where: { id: po.id }, data: { printFileUrl: `/api/files/approval-snapshots/${ar.id}/${U('5')}.pdf`, dielineFileUrl: `/api/files/approval-snapshots/${ar.id}/${U('7')}.pdf` } });
    put(`approval-snapshots/${ar.id}/${U('5')}.pdf`); put(`approval-snapshots/${ar.id}/${U('6')}.pdf`); put(`approval-snapshots/${ar.id}/${U('7')}.pdf`);
    put(`samples/${run.id}/${U('1')}.pdf`); put(`purchase-orders/${po.id}/${U('2')}.pdf`);
    put(`designs/${design.id}/${U('3')}.pdf`); put(`mystery/x/${U('4')}.pdf`);
  });
  afterAll(async () => { for (const f of made) rmSync(f, { force: true }); await app.close(); await prisma.$disconnect(); });

  const sample = () => `samples/${run.id}/${U('1')}.pdf`;
  const poKey = () => `purchase-orders/${po.id}/${U('2')}.pdf`;
  const desKey = () => `designs/${design.id}/${U('3')}.pdf`;
  const printKey = () => `approval-snapshots/${ar.id}/${U('5')}.pdf`;
  const proofKey = () => `approval-snapshots/${ar.id}/${U('6')}.pdf`;
  const dielineKey = () => `approval-snapshots/${ar.id}/${U('7')}.pdf`;

  it('direct access with no login is 401 for every folder', async () => {
    for (const k of [sample(), poKey(), desKey(), `mystery/x/${U('4')}.pdf`]) expect((await get(k)).statusCode).toBe(401);
  });
  it('garbage or forged bearer is 401', async () => {
    expect((await get(sample(), { authorization: 'Bearer nope' })).statusCode).toBe(401);
  });
  it('normal user: owner reads own sample, design, PO file, print file and proof; stranger reads none', async () => {
    for (const k of [sample(), desKey(), poKey(), printKey(), proofKey(), dielineKey()]) expect((await get(k, tok(owner))).statusCode).toBe(200);
    for (const k of [sample(), poKey(), desKey(), printKey(), proofKey(), dielineKey()]) expect((await get(k, tok(stranger))).statusCode).toBe(404);
  });
  it('vendor: assigned vendor reads sample, PO file and the PO-attached print file and dieline only', async () => {
    for (const k of [sample(), poKey(), printKey(), dielineKey()]) expect((await get(k, tok(vOwner))).statusCode).toBe(200);
  });
  it('vendor is FORBIDDEN the customer design files and the proof, even for its own order', async () => {
    expect((await get(desKey(), tok(vOwner))).statusCode).toBe(404);
    expect((await get(proofKey(), tok(vOwner))).statusCode).toBe(404);
  });
  it('another vendor reads nothing of vendor A', async () => {
    for (const k of [sample(), poKey(), desKey(), printKey(), proofKey(), dielineKey()]) expect((await get(k, tok(vOther))).statusCode).toBe(404);
  });
  it('vendor exception is an exact allowlist: altered key, same-folder neighbour, traversal, designer', async () => {
    const other = `approval-snapshots/${ar.id}/${U('8')}.pdf`;
    put(other);
    expect((await get(other, tok(vOwner))).statusCode).toBe(404);
    expect((await get(`approval-snapshots/${ar.id}/${U('5')}.png`, tok(vOwner))).statusCode).toBe(404);
    expect((await get(`approval-snapshots/${ar.id}/../${ar.id}/${U('6')}.pdf`, tok(vOwner))).statusCode).toBe(404);
    expect((await get(`approval-snapshots/${ar.id}/%2e%2e/${U('6')}.pdf`, tok(vOwner))).statusCode).toBe(404);
    // an unrelated non-admin user (UserRole has no DESIGNER value in this schema) with no relation to the order gets no PO, print or design file
    const designer = await prisma.user.create({ data: { email: `dz-${Date.now()}@t.io`, passwordHash: 'x', role: 'ADMIN' } as any });
    await prisma.user.update({ where: { id: designer.id }, data: { role: 'CUSTOMER' } });
    for (const k of [poKey(), printKey(), dielineKey(), desKey(), proofKey()]) expect((await get(k, tok(designer))).statusCode).toBe(404);
  });
  it('role claim in the token does not matter: a vendor token claiming ADMIN is still only a vendor', async () => {
    expect((await get(desKey(), tok(vOwner, 'ADMIN'))).statusCode).toBe(404);
    expect((await get(printKey(), tok(vOwner, 'CUSTOMER'))).statusCode).toBe(200);
  });
  it('admin reads everything, including an unknown folder; a non-admin does not read it', async () => {
    for (const k of [sample(), poKey(), desKey(), printKey(), proofKey(), `mystery/x/${U('4')}.pdf`]) expect((await get(k, tok(admin))).statusCode).toBe(200);
    expect((await get(`mystery/x/${U('4')}.pdf`, tok(owner))).statusCode).toBe(404);
  });
  it('demoted admin: old ADMIN token reads nothing it does not own', async () => {
    await prisma.user.update({ where: { id: admin.id }, data: { role: 'CUSTOMER' } });
    try { expect((await get(poKey(), tok(admin, 'ADMIN'))).statusCode).toBe(404); }
    finally { await prisma.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } }); }
  });
  it('deleted user: token is 401 even for a file it used to own', async () => {
    const tmp = await prisma.user.create({ data: { email: 'fd@test.invalid', passwordHash: 'x', role: 'ADMIN' } });
    expect((await get(sample(), tok(tmp))).statusCode).toBe(200);
    await prisma.user.delete({ where: { id: tmp.id } });
    expect((await get(sample(), tok(tmp))).statusCode).toBe(401);
  });
  it('traversal and malformed keys never read', async () => {
    for (const k of ['../package.json', 'samples/../../package.json', '%2e%2e/package.json']) expect([401, 404]).toContain((await get(k, tok(admin))).statusCode);
  });
  it('sign endpoint: allowed user gets a link that works with no header; stranger gets 404; no login 401', async () => {
    const ok = await app.inject({ method: 'POST', url: '/api/files/sign', headers: tok(owner), payload: { key: sample() } });
    expect(ok.statusCode).toBe(200);
    const url = ok.json().data.url as string;
    const viaLink = await app.inject({ url });
    expect(viaLink.statusCode).toBe(200);
    expect(viaLink.headers['cache-control']).toMatch(/^private/);
    expect((await app.inject({ method: 'POST', url: '/api/files/sign', headers: tok(stranger), payload: { key: sample() } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/api/files/sign', payload: { key: sample() } })).statusCode).toBe(401);
  });
  it('vendor cannot get a signed link for another vendor\'s file, and a link for its own file does not open another file', async () => {
    expect((await app.inject({ method: 'POST', url: '/api/files/sign', headers: tok(vOther), payload: { key: sample() } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/api/files/sign', headers: tok(vOther), payload: { key: poKey() } })).statusCode).toBe(404);
    expect((await app.inject({ method: 'POST', url: '/api/files/sign', headers: tok(vOwner), payload: { key: proofKey() } })).statusCode).toBe(404);
    const mine = await app.inject({ method: 'POST', url: '/api/files/sign', headers: tok(vOwner), payload: { key: poKey() } });
    expect(mine.statusCode).toBe(200);
    const q = mine.json().data.url.split('?')[1];
    expect((await app.inject({ url: `/api/files/${sample()}?${q}` })).statusCode).toBe(401);
  });
  it('sign response carries only the app path and expiry (no disk path, no storage URL)', async () => {
    const r = (await app.inject({ method: 'POST', url: '/api/files/sign', headers: tok(owner), payload: { key: sample() } })).json();
    expect(Object.keys(r.data).sort()).toEqual(['expiresAt', 'url']);
    expect(r.data.url.startsWith('/api/files/')).toBe(true);
    expect(JSON.stringify(r)).not.toMatch(/\.data|uploads|\/tmp|s3\.amazonaws/);
    expect(r.data.expiresAt * 1000 - Date.now()).toBeLessThanOrEqual(300_000);
  });
  it('signed link: tampered, wrong key and expired are 401', async () => {
    const { url } = signFileUrl(sample());
    // flip the first hex digit: replacing it with a fixed '0' was a no-op 1 time in 16
    expect((await app.inject({ url: url.replace(/sig=(.)/, (_m, c) => `sig=${c === '0' ? '1' : '0'}`) })).statusCode).toBe(401);
    const other = signFileUrl(poKey()).url.split('?')[1];
    expect((await app.inject({ url: `/api/files/${sample()}?${other}` })).statusCode).toBe(401);
    const old = signFileUrl(sample(), Date.now() - 3600_000).url;
    expect((await app.inject({ url: old })).statusCode).toBe(401);
  });

  it('T53-1 cache headers: private only; a signed copy never outlives its link; bearer reads revalidate; svg too', async () => {
    const k = desKey();
    const bearer = await get(k, tok(owner));
    expect(bearer.headers['cache-control']).toBe('private, no-cache');
    const s = await app.inject({ method: 'POST', url: '/api/files/sign', headers: tok(owner), payload: { key: k } });
    const link = JSON.parse(s.body).data;
    const viaLink = await app.inject({ url: link.url });
    const m = /^private, max-age=(\d+)$/.exec(String(viaLink.headers['cache-control']));
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBeLessThanOrEqual(300);
    expect(Number(m![1])).toBeLessThanOrEqual(link.expiresAt - Math.floor(Date.now() / 1000));
    expect(String(viaLink.headers['cache-control'])).not.toMatch(/public|immutable/);
    const svgKey = `designs/${design.id}/${U('9')}.svg`; put(svgKey);
    expect(String((await get(svgKey, tok(owner))).headers['cache-control'])).toBe('private, no-cache');
  });
  it('T53-3 no public fallback secret outside test/development; links cannot be signed or forged', async () => {
    const { signFileUrl, verifySignedFile } = await import('./file-access');
    const { createHmac } = await import('node:crypto');
    const key = desKey(); const exp = Math.floor(Date.now() / 1000) + 200;
    // T177: this forgery previously used the former compiled-in default string; that value was
    // removed tree-wide, so an attacker stand-in is used — any key that is not the resolved
    // secret must be rejected, which is the property under test.
    const forged = createHmac('sha256', 'file-url:attacker-known-public-string').update(`${key}\n${exp}`).digest('hex');
    const saved = { s: process.env.JWT_SECRET, e: process.env.NODE_ENV };
    try {
      delete process.env.JWT_SECRET;
      for (const env of ['production', 'staging', undefined]) {
        if (env === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = env;
        expect(() => signFileUrl(key)).toThrow();
        expect(verifySignedFile(key, String(exp), forged)).toBe(false);
      }
    } finally {
      // assigning undefined to process.env stores the string 'undefined'; restore by deleting
      if (saved.s === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = saved.s;
      if (saved.e === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = saved.e;
    }
    expect(verifySignedFile(key, String(exp), forged)).toBe(false); // with a resolved secret in place the attacker-string signature is rejected
  });
});
