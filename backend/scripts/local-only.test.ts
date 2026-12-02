import { describe, it, expect } from 'vitest';
import { assertLocalSeedTarget as g } from './local-only';
const bad = (e: any) => { try { g(e); return false; } catch { return true; } };
describe('seed-smoke target guard', () => {
  it('refuses production env, remote hosts, missing or bad URL', () => {
    expect(bad({ NODE_ENV: 'production', DATABASE_URL: 'postgresql://u:p@localhost:5432/d' })).toBe(true);
    expect(bad({ DATABASE_URL: 'postgresql://u:p@db.example.com:5432/d' })).toBe(true);
    expect(bad({ DATABASE_URL: 'postgresql://u:p@localhost.evil.com/d' })).toBe(true);
    expect(bad({})).toBe(true);
    expect(bad({ DATABASE_URL: 'not a url' })).toBe(true);
  });
  it('allows local targets', () => {
    expect(bad({ DATABASE_URL: 'postgresql://u:p@localhost:5432/d' })).toBe(false);
    expect(bad({ NODE_ENV: 'development', DATABASE_URL: 'postgresql://u:p@postgres:5432/d' })).toBe(false);
    expect(bad({ DATABASE_URL: 'postgresql://u:p@127.0.0.1/d' })).toBe(false);
  });
});
