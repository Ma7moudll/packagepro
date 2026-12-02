import { describe, it, expect, afterAll } from 'vitest';
import { prisma } from '../../lib/prisma';
import { clearSiteContactSettingCache, getSiteContactSetting, updateSiteContactSetting } from './site-contact-settings.service';

// Real Postgres: the migration creates the table and audit enum value; a save
// persists and writes one audit row; a failed audit insert rolls the save back.
describe('site contact setting on a real database', () => {
  const email = `t101-db-${Date.now()}@example.test`;
  let userId = '';
  afterAll(async () => {
    await prisma.siteContactSetting.deleteMany({});
    if (userId) {
      await prisma.auditLog.deleteMany({ where: { userId } });
      await prisma.user.delete({ where: { id: userId } });
    }
  });

  it('starts empty, saves, audits the change', async () => {
    await prisma.siteContactSetting.deleteMany({});
    clearSiteContactSettingCache();
    expect((await getSiteContactSetting()).saved.phone).toBeNull();
    const user = await prisma.user.create({ data: { email, passwordHash: 'x', role: 'ADMIN' } });
    userId = user.id;
    const view = await updateSiteContactSetting(userId, { phone: '+20 100 000 0000', email: 'test@example.test', addressEn: 'TEST ONLY address', addressAr: 'عنوان تجريبي' });
    expect(view.saved.phone).toBe('+20 100 000 0000');
    const audits = await prisma.auditLog.findMany({ where: { userId, action: 'SITE_CONTACT_CHANGED' } });
    expect(audits).toHaveLength(1);
    clearSiteContactSettingCache();
    expect((await getSiteContactSetting()).saved.addressAr).toBe('عنوان تجريبي');
  });

  it('a failed audit insert rolls the saved contact back', async () => {
    clearSiteContactSettingCache();
    // A non-existent actor makes the audit row violate its user foreign key.
    await expect(updateSiteContactSetting('no-such-user', { phone: '+20 111 111 1111' })).rejects.toBeTruthy();
    const row = await prisma.siteContactSetting.findUnique({ where: { id: 'singleton' } });
    expect(row?.phone).toBe('+20 100 000 0000');
  });
});
