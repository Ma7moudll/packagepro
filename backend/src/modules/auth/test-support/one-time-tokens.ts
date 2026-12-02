import { vi } from 'vitest';
import { authEmailService } from '../services/email.service';

/**
 * Test-only. One-time tokens are stored as digests, so a test can no longer
 * read a usable token from the database. This captures the raw token the
 * service hands to the email layer (the only place it exists) and swallows
 * the send, which the test transport would not deliver anyway.
 */
export function captureOneTimeTokens() {
  const verification = new Map<string, string>();
  const reset = new Map<string, string>();
  vi.spyOn(authEmailService, 'sendEmailVerificationToken').mockImplementation(
    async (email: string, token: string) => { verification.set(email, token); }
  );
  vi.spyOn(authEmailService, 'sendEmailVerificationResend').mockImplementation(
    async (email: string, token: string) => { verification.set(email, token); }
  );
  vi.spyOn(authEmailService, 'sendPasswordResetToken').mockImplementation(
    async (email: string, token: string) => { reset.set(email, token); }
  );
  return {
    verification(email: string): string {
      const t = verification.get(email);
      if (!t) throw new Error(`no verification token captured for ${email}`);
      return t;
    },
    reset(email: string): string {
      const t = reset.get(email);
      if (!t) throw new Error(`no reset token captured for ${email}`);
      return t;
    },
  };
}
