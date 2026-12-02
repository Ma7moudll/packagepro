import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import { db } from './authz-sweep.mocks';

// P3 reviews read, P4 templates visibility (faked Prisma: decision logic
// only, NOT real queries or HTTP). Policy: the order owner and ADMIN read a review; non-public templates are
// ADMIN only.
vi.mock('../../lib/prisma', async () => (await import('./authz-sweep.mocks')).prismaMock());
vi.mock('../auth/auth.service', () => ({ authService: {} }));
vi.mock('../auth/services/audit-log.service', () => ({
  auditLogService: {
    getUserAuditLogs: async (_u: string, limit: number, offset: number) => { db.auditArgs = [limit, offset]; return []; },
  },
}));
const redisEval = vi.hoisted(() => ({ calls: [] as any[] }));
vi.mock('../../lib/redis', () => ({
  getRedisClient: () => ({ eval: async (...a: any[]) => { redisEval.calls.push(a); return 1; } }),
  isRedisEnabled: () => true,
  connectRedis: async () => {},
  disconnectRedis: async () => {},
}));

import { reviewService } from '../reviews/review.service';
import { templateService } from '../templates/template.service';
import { authController } from '../auth/auth.controller';
import { authRedisService } from '../auth/services/redis.service';

const OWNER = { userId: 'cust', role: 'CUSTOMER' };
const OTHER = { userId: 'other', role: 'CUSTOMER' };
const VENDOR = { userId: 'vendorA', role: 'VENDOR' };
const ADMIN = { userId: 'admin', role: 'ADMIN' };
const nf = (p: Promise<any>) => expect(p).rejects.toMatchObject({ statusCode: 404 });

describe('GET /reviews/order/:orderId reader guard', () => {
  beforeEach(() => {
    db.orders = { o1: { customer: { userId: 'cust' } } };
    db.reviews = { o1: { id: 'r1', comment: 'private', isPublic: false, customer: { user: { firstName: 'F' } } } };
  });
  it('owner and ADMIN read it (including a non-public review)', async () => {
    expect((await reviewService.getReviewByOrderForReader('o1', OWNER)).comment).toBe('private');
    expect((await reviewService.getReviewByOrderForReader('o1', ADMIN)).id).toBe('r1');
  });
  it('other customer and vendor get 404, no data', async () => {
    await nf(reviewService.getReviewByOrderForReader('o1', OTHER));
    await nf(reviewService.getReviewByOrderForReader('o1', VENDOR));
  });
  it('forbidden and missing are the same 404; admin on a review-less order also 404', async () => {
    const a: any = await reviewService.getReviewByOrderForReader('o1', OTHER).catch((e) => e);
    const b: any = await reviewService.getReviewByOrderForReader('nope', OTHER).catch((e) => e);
    expect([a.statusCode, a.message]).toEqual([b.statusCode, b.message]);
    db.reviews = {};
    await nf(reviewService.getReviewByOrderForReader('o1', ADMIN));
  });
  it('controller wiring (source pin only)', () => {
    const src = fs.readFileSync(path.join(__dirname, '../reviews/review.controller.ts'), 'utf8');
    expect(src.includes('getReviewByOrderForReader(orderId, user)')).toBe(true);
    expect(src.includes('reviewService.getReviewByOrder(orderId)')).toBe(false);
  });
});

describe('templates viewer scope', () => {
  beforeEach(() => {
    db.templateUpdates = [];
    db.templates = { pub: { id: 'pub', isPublic: true, designData: {} }, priv: { id: 'priv', isPublic: false, designData: { s: 'x' } } };
  });
  it('anonymous and customer list only public; ADMIN lists all', async () => {
    expect((await templateService.listTemplatesForViewer({}, null)).map((t: any) => t.id).join()).toBe('pub');
    expect((await templateService.listTemplatesForViewer({}, OWNER)).map((t: any) => t.id).join()).toBe('pub');
    expect((await templateService.listTemplatesForViewer({}, ADMIN)).length).toBe(2);
  });
  it('a caller cannot widen via the isPublic filter; ADMIN can narrow to private', async () => {
    expect((await templateService.listTemplatesForViewer({ isPublic: false }, null)).map((t: any) => t.id).join()).toBe('pub');
    expect((await templateService.listTemplatesForViewer({ isPublic: false }, ADMIN)).map((t: any) => t.id).join()).toBe('priv');
  });
  it('private template by id: 404 for anonymous/customer (same as missing, no usage bump), ADMIN reads', async () => {
    await nf(templateService.getTemplateForViewer('priv', null));
    await nf(templateService.getTemplateForViewer('priv', OWNER));
    await nf(templateService.getTemplateForViewer('missing', null));
    expect(db.templateUpdates.length).toBe(0);
    expect(((await templateService.getTemplateForViewer('priv', ADMIN)) as any).id).toBe('priv');
    expect(((await templateService.getTemplateForViewer('pub', null)) as any).id).toBe('pub');
  });
  it('controller wiring (source pin only)', () => {
    const src = fs.readFileSync(path.join(__dirname, '../templates/template.controller.ts'), 'utf8');
    expect(src.includes('getTemplateForViewer(id, await optionalViewer(request))')).toBe(true);
    expect(src.includes('listTemplatesForViewer(query, await optionalViewer(request))')).toBe(true);
  });
});

describe('GET /vendors/:vendorId/reviews projection', () => {
  beforeEach(() => {
    db.reviewList = [{ id: 'rv1', rating: 5 }];
    db.reviewListArgs = null;
  });
  it('the public list selects the reviewer first name only, never the last name', async () => {
    await reviewService.getVendorReviews('v1');
    const userSelect = db.reviewListArgs?.include?.customer?.include?.user?.select ?? {};
    expect(userSelect.firstName).toBe(true);
    expect('lastName' in userSelect).toBe(false);
    // Only public reviews are listed.
    expect(db.reviewListArgs?.where?.isPublic).toBe(true);
  });
});

describe('GET /auth/audit-logs paging', () => {
  const mkReq = (query: any) => ({ user: { userId: 'u' }, query });
  const mkReply = () => { const r: any = { code: 0, body: null }; r.status = (c: number) => { r.code = c; return r; }; r.send = (b: any) => { r.body = b; return r; }; return r; };
  it('NaN, negative and huge limit/offset fall back to safe ranges, never a 500', async () => {
    let r = mkReply();
    await authController.getAuditLogs(mkReq({ limit: 'abc', offset: 'x' }) as any, r);
    expect(r.code).toBe(200);
    expect(db.auditArgs).toEqual([50, 0]);
    r = mkReply();
    await authController.getAuditLogs(mkReq({ limit: '100000', offset: '-9' }) as any, r);
    expect(r.code).toBe(200);
    expect(db.auditArgs).toEqual([100, 0]);
    r = mkReply();
    await authController.getAuditLogs(mkReq({}) as any, r);
    expect(r.code).toBe(200);
    expect(db.auditArgs).toEqual([50, 0]);
  });
});

describe('auth rate-limit counters', () => {
  it('incr and expiry are one atomic redis EVAL (a crash cannot leave a TTL-less lockout key)', async () => {
    redisEval.calls.length = 0;
    await authRedisService.recordFailedLoginAttempt('a@b.c', '1.2.3.4');
    expect(redisEval.calls.length).toBe(1);
    const [script, numKeys, key] = redisEval.calls[0];
    expect(script).toContain('INCR');
    expect(script).toContain('EXPIRE');
    expect(numKeys).toBe(1);
    expect(key).toContain('a@b.c');
  });
});
