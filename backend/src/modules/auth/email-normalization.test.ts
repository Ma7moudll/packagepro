import { describe, it, expect } from 'vitest';
import { emailField } from './utils/email-field';

// Schema-only test: the zod field is exercised directly.
describe('auth email normalization', () => {
  it('trims and lowercases, still rejects bad emails', () => {
    expect(emailField.parse('  Bob@Example.COM ')).toBe('bob@example.com');
    expect(emailField.safeParse('not-an-email').success).toBe(false);
    expect(emailField.safeParse('a b@x.com').success).toBe(false);
  });
});
