/** Smoke seeding creates accounts (including an ADMIN) with passwords that are in the repo. Never against a shared or production database. */
export function assertLocalSeedTarget(env: Record<string, string | undefined>): void {
  if (env.NODE_ENV === 'production') throw new Error('Refusing: seed-smoke must not run with NODE_ENV=production.');
  let host = '';
  try { host = new URL(env.DATABASE_URL || '').hostname.toLowerCase(); } catch { /* unparsable -> refuse below */ }
  if (!['localhost', '127.0.0.1', '::1', '[::1]', 'postgres'].includes(host))
    throw new Error('Refusing: seed-smoke only runs against a local database (localhost, 127.0.0.1 or the compose "postgres" host).');
}
