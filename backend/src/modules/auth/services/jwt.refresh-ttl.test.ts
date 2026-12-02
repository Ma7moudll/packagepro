import { describe, it, expect, afterEach } from 'vitest';
import { JWTService, parseExpirySeconds } from './jwt.service';

describe('refresh token lifetime from JWT_REFRESH_EXPIRES_IN', () => {
  const saved = process.env.JWT_REFRESH_EXPIRES_IN;
  afterEach(() => {
    if (saved === undefined) delete process.env.JWT_REFRESH_EXPIRES_IN;
    else process.env.JWT_REFRESH_EXPIRES_IN = saved;
  });

  it('defaults to 7 days', () => {
    delete process.env.JWT_REFRESH_EXPIRES_IN;
    expect(new JWTService().getRefreshTokenTtlSeconds()).toBe(7 * 86400);
  });

  it('follows the configured value', () => {
    process.env.JWT_REFRESH_EXPIRES_IN = '30d';
    expect(new JWTService().getRefreshTokenTtlSeconds()).toBe(30 * 86400);
    process.env.JWT_REFRESH_EXPIRES_IN = '12h';
    expect(new JWTService().getRefreshTokenTtlSeconds()).toBe(12 * 3600);
  });

  it('parses units and plain seconds, and rejects anything else', () => {
    expect(parseExpirySeconds('90')).toBe(90);
    expect(parseExpirySeconds('45s')).toBe(45);
    expect(parseExpirySeconds('15m')).toBe(900);
    expect(parseExpirySeconds('2w')).toBe(14 * 86400);
    for (const bad of ['', 'abc', '7 days', '-1d', '0', '1.5d']) {
      expect(() => parseExpirySeconds(bad)).toThrow();
    }
  });
});
