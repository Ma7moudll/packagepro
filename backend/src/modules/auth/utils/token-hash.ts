import { createHash } from 'crypto';

/**
 * One-time email tokens (verification, password reset) are stored only as a
 * SHA-256 digest. The raw token goes into the email and is never written to
 * the database, so a database read cannot be replayed as a working link.
 * Tokens are random UUIDs (122 bits), so an unsalted fast hash is enough here.
 */
export function hashOneTimeToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}
