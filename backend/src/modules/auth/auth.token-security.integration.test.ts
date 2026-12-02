// Two auth hardening changes, tested against a real database and the
// project's Redis-backed security store:
//   (b) email-verification and password-reset tokens are stored only as a
//       SHA-256 digest; the raw token exists only in the email call.
//   (a) a password reset revokes every refresh session issued before it;
//       other users and sessions issued after the reset are unaffected.
import { describe, it, expect, afterAll, vi } from 'vitest';
import { createHash } from 'crypto';
import { prisma } from '../../lib/prisma';
import { authService } from './auth.service';
import { jwtService } from './services/jwt.service';
import { authRedisService } from './services/redis.service';
import { captureOneTimeTokens } from './test-support/one-time-tokens';

const sha256 = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('auth one-time token storage and refresh revocation', () => {
  const sent = captureOneTimeTokens();
  const marker = `tokensec-${Date.now().toString(36)}`;
  const emails: string[] = [];
  const mail = (label: string) => {
    const e = `${marker}-${label}@test.local`;
    emails.push(e);
    return e;
  };
  const PW = 'SecurePassword123!';

  afterAll(async () => {
    const owners = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
    const ids = owners.map((u) => u.id);
    await prisma.emailVerificationToken.deleteMany({ where: { userId: { in: ids } } });
    await prisma.passwordResetToken.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { email: { in: emails } } });
  });

  const registerVerified = async (email: string) => {
    await authService.register({ email, password: PW, name: 'T', role: 'CUSTOMER' });
    await authService.verifyEmail({ token: sent.verification(email) });
  };

  it('stores the verification token as a digest and accepts only the raw token', async () => {
    const email = mail('verify');
    await authService.register({ email, password: PW, name: 'T', role: 'CUSTOMER' });
    const raw = sent.verification(email);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    const row = await prisma.emailVerificationToken.findFirstOrThrow({ where: { userId: user.id } });
    expect(row.token).toBe(sha256(raw));
    expect(row.token).not.toBe(raw);
    // the stored digest is not a working token
    await expect(authService.verifyEmail({ token: row.token })).rejects.toThrow();
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).emailVerified).toBe(false);
    await authService.verifyEmail({ token: raw });
    expect((await prisma.user.findUniqueOrThrow({ where: { email } })).emailVerified).toBe(true);
  });

  it('stores the resend token as a digest too', async () => {
    const email = mail('resend');
    await authService.register({ email, password: PW, name: 'T', role: 'CUSTOMER' });
    await authService.resendVerificationEmail({ email });
    const raw = sent.verification(email);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    const rows = await prisma.emailVerificationToken.findMany({ where: { userId: user.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0].token).toBe(sha256(raw));
  });

  it('stores the reset token as a digest and accepts only the raw token', async () => {
    const email = mail('reset');
    await registerVerified(email);
    await authService.forgotPassword({ email });
    const raw = sent.reset(email);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    const row = await prisma.passwordResetToken.findFirstOrThrow({ where: { userId: user.id } });
    expect(row.token).toBe(sha256(raw));
    await expect(authService.resetPassword({ token: row.token, newPassword: 'NewPassword456!' })).rejects.toThrow();
    await authService.resetPassword({ token: raw, newPassword: 'NewPassword456!' });
    await expect(authService.resetPassword({ token: raw, newPassword: 'Another789Pass!' })).rejects.toThrow();
  });

  it('password reset revokes earlier refresh sessions, not other users or later logins', async () => {
    const a = mail('sessA');
    const b = mail('sessB');
    await registerVerified(a);
    await registerVerified(b);
    const loginA = await authService.login({ email: a, password: PW });
    const loginB = await authService.login({ email: b, password: PW });
    const oldRefreshA = loginA.tokens.refreshToken;

    // before the reset the session refreshes
    await authService.refreshAccessToken(oldRefreshA);

    await sleep(1100); // iat has one-second resolution
    await authService.forgotPassword({ email: a });
    await authService.resetPassword({ token: sent.reset(a), newPassword: 'NewPassword456!' });

    await expect(authService.refreshAccessToken(oldRefreshA)).rejects.toThrow('TOKEN_REVOKED');
    // user B is untouched
    await authService.refreshAccessToken(loginB.tokens.refreshToken);
    // a login after the reset gets a session that works
    await sleep(1100);
    const fresh = await authService.login({ email: a, password: 'NewPassword456!' });
    await authService.refreshAccessToken(fresh.tokens.refreshToken);
    // and the cut-off was recorded for user A only
    const userA = await prisma.user.findUniqueOrThrow({ where: { email: a } });
    const userB = await prisma.user.findUniqueOrThrow({ where: { email: b } });
    expect(await authRedisService.getRefreshRevokedBefore(userA.id)).not.toBeNull();
    expect(await authRedisService.getRefreshRevokedBefore(userB.id)).toBeNull();
  });

  it('a failed reset (bad token) does not revoke sessions', async () => {
    const email = mail('badreset');
    await registerVerified(email);
    const login = await authService.login({ email, password: PW });
    await expect(authService.resetPassword({ token: 'not-a-real-token', newPassword: 'NewPassword456!' })).rejects.toThrow();
    await authService.refreshAccessToken(login.tokens.refreshToken);
    expect(jwtService.decodeToken(login.tokens.refreshToken)?.jti).toBeTruthy();
  });

  it('records the cut-off for as long as refresh tokens live (configured lifetime plus a minute)', async () => {
    const email = mail('ttl');
    await registerVerified(email);
    await authService.forgotPassword({ email });
    const lifetime = vi.spyOn(jwtService, 'getRefreshTokenTtlSeconds').mockReturnValue(30 * 24 * 3600);
    const revoke = vi.spyOn(authRedisService, 'revokeRefreshTokensIssuedBefore');
    try {
      await authService.resetPassword({ token: sent.reset(email), newPassword: 'NewPassword456!' });
      expect(revoke).toHaveBeenCalledTimes(1);
      expect(revoke.mock.calls[0][2]).toBe(30 * 24 * 3600 + 60);
    } finally {
      lifetime.mockRestore();
      revoke.mockRestore();
    }
  });

  it('logout blacklists the refresh token for the configured lifetime plus a minute', async () => {
    const email = mail('logoutttl');
    await registerVerified(email);
    const login = await authService.login({ email, password: PW });
    const userId = (await prisma.user.findUniqueOrThrow({ where: { email } })).id;
    const lifetime = vi.spyOn(jwtService, 'getRefreshTokenTtlSeconds').mockReturnValue(30 * 24 * 3600);
    const blacklist = vi.spyOn(authRedisService, 'blacklistRefreshToken');
    try {
      await authService.logout(userId, login.tokens.refreshToken);
      expect(blacklist).toHaveBeenCalledTimes(1);
      expect(blacklist.mock.calls[0][1]).toBe(30 * 24 * 3600 + 60);
    } finally {
      lifetime.mockRestore();
      blacklist.mockRestore();
    }
  });
});
