import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import { db, writes, audits, flags } from './design-read-guard.mocks';

// Review-mutation authorization (service level, faked Prisma: proves decision logic and "no write on refusal",
// NOT real queries or HTTP). Policy: a normal user cannot
// approve/reject; role from the trusted source; refuse before any change; Admin performs the permitted ops.
vi.mock('../../lib/prisma', async () => (await import('./design-read-guard.mocks')).prismaMock());
vi.mock('../../lib/redis', async () => (await import('./design-read-guard.mocks')).redisMock());
vi.mock('../../services/file-upload/upload.service', () => ({ fileUploadService: {} }));
vi.mock('../../services/pre-press-checker/prepress.service', () => ({ prePressCheckService: {} }));
import { designService } from './design.service';

const A = { userId: 'userA', role: 'CUSTOMER' };
const B = { userId: 'userB', role: 'CUSTOMER' };
const ADMIN = { userId: 'admin1', role: 'ADMIN' };
const VENDOR = { userId: 'vendor1', role: 'VENDOR' };
const reset = () => {
  writes.length = 0; audits.length = 0; flags.failAudit = false;
  db.orders = {};
  db.designs = { dRev: { id: 'dRev', ownerId: 'userA', orderId: null, sessionId: 's', lifecycleStatus: 'IN_REVIEW', designData: {}, files: [] } };
};
const code = (p: Promise<any>, n: number) => expect(p).rejects.toMatchObject({ statusCode: n });

describe('approve / reject / request-changes', () => {
  beforeEach(reset);
  it('owner is refused 403; other customer, vendor, missing role get 404; no write', async () => {
    await code(designService.approveDesignForAdmin('dRev', A as any), 403);
    await code(designService.rejectDesignForAdmin('dRev', A as any, 'r'), 403);
    for (const who of [B, VENDOR, { userId: 'x' }]) {
      await code(designService.approveDesignForAdmin('dRev', who as any), 404);
      await code(designService.rejectDesignForAdmin('dRev', who as any, 'r'), 404);
    }
    expect(writes.length).toBe(0);
    expect(audits.length).toBe(0);
    expect(db.designs.dRev.lifecycleStatus).toBe('IN_REVIEW');
  });
  it('refusal does not depend on design existence (no oracle)', async () => {
    await code(designService.approveDesignForAdmin('nope', B), 404);
  });
  it('ADMIN approve and reject work (positive control)', async () => {
    expect((await designService.approveDesignForAdmin('dRev', ADMIN)).lifecycleStatus).toBe('APPROVED');
    db.designs.dRev.lifecycleStatus = 'IN_REVIEW';
    expect((await designService.rejectDesignForAdmin('dRev', ADMIN, 'r')).lifecycleStatus).toBe('REJECTED');
    db.designs.dRev.lifecycleStatus = 'IN_REVIEW';
    expect((await designService.requestChangesForReader('dRev', ADMIN, ['c'])).status).toBe('IN_REVIEW');
  });
});
describe('audit', () => {
  beforeEach(reset);
  it('ADMIN decision writes one audit row with the real actor and decision', async () => {
    await designService.approveDesignForAdmin('dRev', ADMIN);
    expect(audits.length).toBe(1);
    expect(audits[0].userId).toBe('admin1');
    expect(audits[0].action).toBe('DESIGN_APPROVED');
    expect(audits[0].resource).toBe('design:dRev');
    db.designs.dRev.lifecycleStatus = 'IN_REVIEW';
    await designService.rejectDesignForAdmin('dRev', ADMIN, 'bad');
    expect(audits[1].action).toBe('DESIGN_REJECTED');
    await designService.requestChangesForReader('dRev', ADMIN, ['c']).catch(() => {});
  });
  it('invalid transition (design not in a decidable state) writes no state and no audit', async () => {
    db.designs.dRev.lifecycleStatus = 'DRAFT';
    await code(designService.approveDesignForAdmin('dRev', ADMIN), 400);
    expect(writes.length).toBe(0);
    expect(audits.length).toBe(0);
  });
  it('audit failure rolls the decision back (no unaudited approve)', async () => {
    flags.failAudit = true;
    await designService.approveDesignForAdmin('dRev', ADMIN).catch(() => {});
    expect(db.designs.dRev.lifecycleStatus).toBe('IN_REVIEW');
    expect(audits.length).toBe(0);
  });
  it('request-changes by ADMIN on IN_REVIEW audits; on non-review state refuses with no audit', async () => {
    await designService.requestChangesForReader('dRev', ADMIN, ['c']);
    expect(audits.length).toBe(1);
    expect(audits[0].action).toBe('DESIGN_CHANGES_REQUESTED');
    db.designs.dRev.lifecycleStatus = 'DRAFT';
    await code(designService.requestChangesForReader('dRev', ADMIN, ['c']), 400);
    expect(audits.length).toBe(1);
  });
});
describe('request-changes (VARIANT: owner + ADMIN)', () => {
  beforeEach(reset);
  it('owner and ADMIN succeed with audit rows naming the real actor', async () => {
    await designService.requestChangesForReader('dRev', A, ['c']);
    await designService.requestChangesForReader('dRev', ADMIN, ['c']);
    expect(audits.map((x) => x.userId).join()).toBe('userA,admin1');
  });
  it('other customer, vendor, missing role: 404 identical to a missing design, no audit', async () => {
    for (const who of [B, VENDOR, { userId: 'x' }]) await code(designService.requestChangesForReader('dRev', who as any, ['c']), 404);
    await code(designService.requestChangesForReader('nope', B, ['c']), 404);
    expect(audits.length).toBe(0);
    expect(writes.length).toBe(0);
  });
  it('owner cannot approve or reject (still ADMIN only)', async () => {
    await code(designService.approveDesignForAdmin('dRev', A), 403);
    await code(designService.rejectDesignForAdmin('dRev', A, 'r'), 403);
  });
});
describe('comment', () => {
  beforeEach(reset);
  it('owner and ADMIN may comment; stranger/vendor get 404', async () => {
    expect((await designService.addCommentForReader('dRev', A, { commentText: 'x' })).designId).toBe('dRev');
    expect((await designService.addCommentForReader('dRev', ADMIN, { commentText: 'x' })).userId).toBe('admin1');
    await code(designService.addCommentForReader('dRev', B, { commentText: 'x' }), 404);
    await code(designService.addCommentForReader('dRev', VENDOR, { commentText: 'x' }), 404);
  });
});
describe('controller wiring (source pin only)', () => {
  it('handlers call the guarded methods with the authenticated user object', () => {
    const src = fs.readFileSync(path.join(__dirname, 'design.controller.ts'), 'utf8');
    for (const m of ['approveDesignForAdmin(designId, user,', 'rejectDesignForAdmin(designId, user,', 'requestChangesForReader(designId, user,', 'addCommentForReader(designId, user,'])
      expect(src.includes(m)).toBe(true);
    for (const m of ['designService.approveDesign(', 'designService.rejectDesign(', 'designService.requestChanges(', 'designService.addCommentToDesign('])
      expect(src.includes(m)).toBe(false);
  });
});
