import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { db, redisState } from './design-read-guard.mocks';

// Read guard for GET /designs/session/:sessionId, /designs/:id, /designs/:id/files and /designs/:id/review
// (service level, faked Prisma/Redis: this proves the decision logic, NOT real query shapes or HTTP).
// Policy: owner + ADMIN read; other customers, VENDOR
// and unknown callers get the same 404 as a missing design; ownerless legacy drafts are ADMIN only.
vi.mock('../../lib/prisma', async () => (await import('./design-read-guard.mocks')).prismaMock());
vi.mock('../../lib/redis', async () => (await import('./design-read-guard.mocks')).redisMock());
vi.mock('../../services/file-upload/upload.service', () => ({ fileUploadService: {} }));
vi.mock('../../services/pre-press-checker/prepress.service', () => ({ prePressCheckService: {} }));

import { designService } from './design.service';
import { designController } from './design.controller';

const A = { userId: 'userA', role: 'CUSTOMER' };
const B = { userId: 'userB', role: 'CUSTOMER' };
const ADMIN = { userId: 'admin1', role: 'ADMIN' };
const VENDOR = { userId: 'vendor1', role: 'VENDOR' };
const DESIGNER = { userId: 'designer1', role: 'DESIGNER' };
const SECRET = { model: { type: 'mailer_box' }, secret: 'A-private-artwork' };

const reset = () => {
  db.orders = { 'order-A': { id: 'order-A', customer: { userId: 'userA' } } };
  db.designs = {
    dA: { id: 'dA', ownerId: 'userA', orderId: null, sessionId: 'sA', lifecycleStatus: 'DRAFT', designData: SECRET, files: [{ id: 'f1', fileName: 'a.png', fileUrl: 'designs/dA/a.png' }] },
    dOrd: { id: 'dOrd', ownerId: null, orderId: 'order-A', sessionId: 'sOrd', lifecycleStatus: 'DRAFT', designData: SECRET, files: [] },
    dLegacy: { id: 'dLegacy', ownerId: null, orderId: null, sessionId: 'sLeg', lifecycleStatus: 'DRAFT', designData: SECRET, files: [] },
    dSub: { id: 'dSub', ownerId: 'userA', orderId: null, sessionId: 'sSub', lifecycleStatus: 'SUBMITTED', designData: SECRET, files: [] },
  };
  redisState.store = { 'design:session:redisOnly': JSON.stringify({ sessionId: 'redisOnly', name: 'old', description: 'legacy' }) };
};
const notFound = (p: Promise<any>) => expect(p).rejects.toMatchObject({ statusCode: 404 });

describe('GET /designs/:id', () => {
  beforeEach(reset);
  it('owner and ADMIN read it', async () => {
    expect((await designService.getDesignForReader('dA', A)).designData).toEqual(SECRET);
    expect((await designService.getDesignForReader('dA', ADMIN)).id).toBe('dA');
  });
  it('another customer, VENDOR and DESIGNER get 404 and no data', async () => {
    for (const who of [B, VENDOR, DESIGNER]) await notFound(designService.getDesignForReader('dA', who));
  });
  it('forbidden and missing are indistinguishable (same status, message and code)', async () => {
    const e1: any = await designService.getDesignForReader('dA', B).catch((e) => e);
    const e2: any = await designService.getDesignForReader('nope', B).catch((e) => e);
    expect([e1.statusCode, e1.message, e1.code]).toEqual([e2.statusCode, e2.message, e2.code]);
  });
  it('order-bound legacy design: the order customer reads, others do not', async () => {
    expect((await designService.getDesignForReader('dOrd', A)).id).toBe('dOrd');
    await notFound(designService.getDesignForReader('dOrd', B));
  });
  it('ownerless legacy draft: ADMIN only', async () => {
    await notFound(designService.getDesignForReader('dLegacy', A));
    expect((await designService.getDesignForReader('dLegacy', ADMIN)).id).toBe('dLegacy');
  });
  it('a stale or token-claimed role is not trusted: only the role passed from the DB-resolved user counts', async () => {
    await notFound(designService.getDesignForReader('dA', { userId: 'userB', role: 'CUSTOMER' }));
    await notFound(designService.getDesignForReader('dA', { userId: 'userB' }));
  });
});

describe('GET /designs/:id/files', () => {
  beforeEach(reset);
  it('owner and ADMIN get file metadata; others get 404 (no file names or urls)', async () => {
    expect((await designService.getDesignFilesForReader('dA', A))[0].fileName).toBe('a.png');
    expect((await designService.getDesignFilesForReader('dA', ADMIN)).length).toBe(1);
    for (const who of [B, VENDOR, DESIGNER]) await notFound(designService.getDesignFilesForReader('dA', who));
  });
});

describe('GET /designs/session/:sessionId (DB-first, then Redis)', () => {
  beforeEach(reset);
  it('owner and ADMIN read a DB-backed session; others get 404', async () => {
    expect((await designService.getSessionForReader('sA', A)).designData).toEqual(SECRET);
    expect((await designService.getSessionForReader('sA', ADMIN)).designId).toBe('dA');
    for (const who of [B, VENDOR, DESIGNER]) await notFound(designService.getSessionForReader('sA', who));
  });
  it('Redis-only legacy session has no provable owner: ADMIN only', async () => {
    await notFound(designService.getSessionForReader('redisOnly', A));
    await notFound(designService.getSessionForReader('redisOnly', B));
    expect((await designService.getSessionForReader('redisOnly', ADMIN)).sessionId).toBe('redisOnly');
  });
  it('unknown session is the same 404 for everyone', async () => {
    const e1: any = await designService.getSessionForReader('nope', A).catch((e) => e);
    const e2: any = await designService.getSessionForReader('sA', B).catch((e) => e);
    expect([e1.statusCode, e1.message]).toEqual([e2.statusCode, e2.message]);
  });
});

describe('GET /designs/:id/review', () => {
  beforeEach(reset);
  it('another customer gets 404 and the SUBMITTED design is NOT moved to IN_REVIEW', async () => {
    await notFound(designService.getDesignForReviewForReader('dSub', B));
    expect(db.designs.dSub.lifecycleStatus).toBe('SUBMITTED');
  });
});

describe('review positive path', () => {
  beforeEach(reset);
  it('the owner and ADMIN still reach a non-SUBMITTED design', async () => {
    expect((await designService.getDesignForReviewForReader('dA', A)).id).toBe('dA');
    expect((await designService.getDesignForReviewForReader('dA', ADMIN)).id).toBe('dA');
  });
});

describe('controller wiring: reads pass the authenticated user to the service', () => {
  it('none of the four read handlers calls the unguarded service methods', async () => {
    const src = fs.readFileSync(path.join(__dirname, 'design.controller.ts'), 'utf8');
    expect(/designService\.getSession\(/.test(src)).toBe(false);
    expect(/designService\.getDesign\(/.test(src)).toBe(false);
    expect(/designService\.getDesignFiles\(/.test(src)).toBe(false);
    expect(/designService\.getDesignForReview\(/.test(src)).toBe(false);
    for (const m of ['getSessionForReader', 'getDesignForReader', 'getDesignFilesForReader', 'getDesignForReviewForReader']) {
      expect(src.includes(`designService.${m}(`)).toBe(true);
    }
    expect(typeof designController.getDesign).toBe('function');
  });
});
