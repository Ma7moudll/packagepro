import { AppError } from '../../../utils/errors';
import { getRedisClient, isRedisEnabled } from '../../../lib/redis';

/**
 * Redis key patterns for auth operations
 */
const KEY_PATTERNS = {
  // Login attempt tracking: failed_login:{email}:{ip}
  failedLogin: (email: string, ip: string) => `failed_login:${email}:${ip}`,
  
  // CAPTCHA required flag: failed_login_cap:{email}:{ip}
  captchaRequired: (email: string, ip: string) => `failed_login_cap:${email}:${ip}`,
  
  // Refresh token blacklist: blacklist:refreshToken:{jti}
  refreshTokenBlacklist: (jti: string) => `blacklist:refreshToken:${jti}`,
  
  // Per-user refresh cut-off (password reset): refresh_revoked_before:{userId}
  refreshRevokedBefore: (userId: string) => `refresh_revoked_before:${userId}`,

  // Email verification attempt rate limit: verification_attempts:{email}
  verificationAttempts: (email: string) => `verification_attempts:${email}`,
  
  // Password reset attempt rate limit: password_reset_attempt:{email}
  passwordResetAttempts: (email: string) => `password_reset_attempt:${email}`,
};

/**
 * Auth Redis Service - Manages temporary auth state in Redis
 * Used for: login attempts, token blacklist, rate limiting
 */
export class AuthRedisService {
  /**
   * INCR + EXPIRE as one atomic step: a crash between the two commands must not leave a
   * rate-limit key without a TTL, which would lock the account out indefinitely.
   */
  private async incrWithExpiry(key: string, expirySeconds: number): Promise<number> {
    const redis = getRedisClient();
    if (!redis || !isRedisEnabled()) {
      throw new AppError(503, 'Authentication security storage is unavailable', 'AUTH_STORAGE_UNAVAILABLE');
    }
    return (await redis.eval(
      "local n = redis.call('INCR', KEYS[1]); if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end; return n",
      1,
      key,
      expirySeconds
    )) as number;
  }

  /**
   * Record a failed login attempt
   * @param email User email
   * @param ip Client IP address
   * @param windowMs Sliding window in milliseconds
   * @returns Updated attempt count
   */
  async recordFailedLoginAttempt(
    email: string,
    ip: string,
    windowMs: number = 3600000 // 1 hour default
  ): Promise<number> {
    const redis = getRedisClient();
    if (!redis || !isRedisEnabled()) {
      throw new AppError(503, 'Authentication security storage is unavailable', 'AUTH_STORAGE_UNAVAILABLE');
    }

    const key = KEY_PATTERNS.failedLogin(email, ip);
    const expirySeconds = Math.ceil(windowMs / 1000);

    return this.incrWithExpiry(key, expirySeconds);
  }

  /**
   * Get current failed login attempt count
   * @param email User email
   * @param ip Client IP address
   * @returns Current attempt count (0 if not tracking)
   */
  async getFailedLoginAttempts(email: string, ip: string): Promise<number> {
    const redis = getRedisClient();
    if (!redis || !isRedisEnabled()) {
      throw new AppError(503, 'Authentication security storage is unavailable', 'AUTH_STORAGE_UNAVAILABLE');
    }

    const key = KEY_PATTERNS.failedLogin(email, ip);
    const count = await redis.get(key);
    return count ? parseInt(count, 10) : 0;
  }

  /**
   * Clear failed login attempts for a user+ip
   * @param email User email
   * @param ip Client IP address
   */
  async clearFailedLoginAttempts(email: string, ip: string): Promise<void> {
    const redis = getRedisClient();
    if (!redis || !isRedisEnabled()) {
      throw new AppError(503, 'Authentication security storage is unavailable', 'AUTH_STORAGE_UNAVAILABLE');
    }

    const key = KEY_PATTERNS.failedLogin(email, ip);
    await redis.del(key);
  }

  /**
   * Mark that CAPTCHA is required for this email+ip
   * @param email User email
   * @param ip Client IP address
   * @param durationMs How long to require CAPTCHA (milliseconds)
   */
  async requireCaptcha(
    email: string,
    ip: string,
    durationMs: number = 86400000 // 24 hours default
  ): Promise<void> {
    const redis = getRedisClient();
    if (!redis || !isRedisEnabled()) {
      throw new AppError(503, 'Authentication security storage is unavailable', 'AUTH_STORAGE_UNAVAILABLE');
    }

    const key = KEY_PATTERNS.captchaRequired(email, ip);
    const expirySeconds = Math.ceil(durationMs / 1000);
    await redis.setex(key, expirySeconds, '1');
  }

  /**
   * Check if CAPTCHA is required for this email+ip
   * @param email User email
   * @param ip Client IP address
   * @returns true if CAPTCHA required
   */
  async isCaptchaRequired(email: string, ip: string): Promise<boolean> {
    const redis = getRedisClient();
    if (!redis || !isRedisEnabled()) {
      throw new AppError(503, 'Authentication security storage is unavailable', 'AUTH_STORAGE_UNAVAILABLE');
    }

    const key = KEY_PATTERNS.captchaRequired(email, ip);
    const required = await redis.exists(key);
    return required === 1;
  }

  /**
   * Clear CAPTCHA requirement for this email+ip
   * @param email User email
   * @param ip Client IP address
   */
  async clearCaptchaRequirement(email: string, ip: string): Promise<void> {
    const redis = getRedisClient();
    if (!redis || !isRedisEnabled()) {
      throw new AppError(503, 'Authentication security storage is unavailable', 'AUTH_STORAGE_UNAVAILABLE');
    }

    const key = KEY_PATTERNS.captchaRequired(email, ip);
    await redis.del(key);
  }

  /**
   * Add a refresh token JTI to the blacklist (for logout)
   * @param jti JWT ID (from token)
   * @param expiresInSeconds Token expiry time in seconds (we blacklist until expiry)
   */
  async blacklistRefreshToken(jti: string, expiresInSeconds: number): Promise<void> {
    const redis = getRedisClient();
    if (!redis || !isRedisEnabled()) {
      throw new AppError(503, 'Authentication security storage is unavailable', 'AUTH_STORAGE_UNAVAILABLE');
    }

    const key = KEY_PATTERNS.refreshTokenBlacklist(jti);
    await redis.setex(key, expiresInSeconds, '1');
  }

  /**
   * Revoke all of a user's refresh tokens issued at or before `cutoffEpochSeconds`.
   * Fail-closed: throws 503 when the security store is unavailable.
   */
  async revokeRefreshTokensIssuedBefore(userId: string, cutoffEpochSeconds: number, ttlSeconds: number): Promise<void> {
    const redis = getRedisClient();
    if (!redis || !isRedisEnabled()) {
      throw new AppError(503, 'Authentication security storage is unavailable', 'AUTH_STORAGE_UNAVAILABLE');
    }
    await redis.setex(KEY_PATTERNS.refreshRevokedBefore(userId), ttlSeconds, String(cutoffEpochSeconds));
  }

  /**
   * The user's refresh cut-off (epoch seconds), or null when none is set.
   * Fail-closed: throws 503 when the security store is unavailable.
   */
  async getRefreshRevokedBefore(userId: string): Promise<number | null> {
    const redis = getRedisClient();
    if (!redis || !isRedisEnabled()) {
      throw new AppError(503, 'Authentication security storage is unavailable', 'AUTH_STORAGE_UNAVAILABLE');
    }
    const value = await redis.get(KEY_PATTERNS.refreshRevokedBefore(userId));
    if (value === null || value === undefined) return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  /**
   * Check if a refresh token JTI is blacklisted
   * @param jti JWT ID (from token)
   * @returns true if blacklisted (i.e., logged out)
   */
  async isRefreshTokenBlacklisted(jti: string): Promise<boolean> {
    const redis = getRedisClient();
    if (!redis || !isRedisEnabled()) {
      throw new AppError(503, 'Authentication security storage is unavailable', 'AUTH_STORAGE_UNAVAILABLE');
    }

    const key = KEY_PATTERNS.refreshTokenBlacklist(jti);
    const isBlacklisted = await redis.exists(key);
    return isBlacklisted === 1;
  }

  /**
   * Record an email verification attempt (for rate limiting)
   * @param email User email
   * @param windowMs Sliding window in milliseconds
   * @param maxAttempts Max allowed attempts in window
   * @returns { attempts: number, allowedUntil?: Date } - attempts count and when next attempt allowed
   */
  async recordEmailVerificationAttempt(
    email: string,
    windowMs: number = 3600000 // 1 hour
  ): Promise<number> {
    const redis = getRedisClient();
    if (!redis || !isRedisEnabled()) {
      throw new AppError(503, 'Authentication security storage is unavailable', 'AUTH_STORAGE_UNAVAILABLE');
    }

    const key = KEY_PATTERNS.verificationAttempts(email);
    const expirySeconds = Math.ceil(windowMs / 1000);

    return this.incrWithExpiry(key, expirySeconds);
  }

  /**
   * Get email verification attempts
   * @param email User email
   * @returns Current attempt count
   */
  async getEmailVerificationAttempts(email: string): Promise<number> {
    const redis = getRedisClient();
    if (!redis || !isRedisEnabled()) {
      throw new AppError(503, 'Authentication security storage is unavailable', 'AUTH_STORAGE_UNAVAILABLE');
    }

    const key = KEY_PATTERNS.verificationAttempts(email);
    const count = await redis.get(key);
    return count ? parseInt(count, 10) : 0;
  }

  /**
   * Clear email verification attempts
   * @param email User email
   */
  async clearEmailVerificationAttempts(email: string): Promise<void> {
    const redis = getRedisClient();
    if (!redis || !isRedisEnabled()) {
      throw new AppError(503, 'Authentication security storage is unavailable', 'AUTH_STORAGE_UNAVAILABLE');
    }

    const key = KEY_PATTERNS.verificationAttempts(email);
    await redis.del(key);
  }

  /**
   * Record a password reset attempt (for rate limiting)
   * @param email User email
   * @param windowMs Sliding window in milliseconds
   * @returns Attempt count
   */
  async recordPasswordResetAttempt(
    email: string,
    windowMs: number = 3600000 // 1 hour
  ): Promise<number> {
    const redis = getRedisClient();
    if (!redis || !isRedisEnabled()) {
      throw new AppError(503, 'Authentication security storage is unavailable', 'AUTH_STORAGE_UNAVAILABLE');
    }

    const key = KEY_PATTERNS.passwordResetAttempts(email);
    const expirySeconds = Math.ceil(windowMs / 1000);

    return this.incrWithExpiry(key, expirySeconds);
  }

  /**
   * Get password reset attempts
   * @param email User email
   * @returns Current attempt count
   */
  async getPasswordResetAttempts(email: string): Promise<number> {
    const redis = getRedisClient();
    if (!redis || !isRedisEnabled()) {
      throw new AppError(503, 'Authentication security storage is unavailable', 'AUTH_STORAGE_UNAVAILABLE');
    }

    const key = KEY_PATTERNS.passwordResetAttempts(email);
    const count = await redis.get(key);
    return count ? parseInt(count, 10) : 0;
  }

  /**
   * Clear password reset attempts
   * @param email User email
   */
  async clearPasswordResetAttempts(email: string): Promise<void> {
    const redis = getRedisClient();
    if (!redis || !isRedisEnabled()) {
      throw new AppError(503, 'Authentication security storage is unavailable', 'AUTH_STORAGE_UNAVAILABLE');
    }

    const key = KEY_PATTERNS.passwordResetAttempts(email);
    await redis.del(key);
  }
}

// Export singleton instance
export const authRedisService = new AuthRedisService();
