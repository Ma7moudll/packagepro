/**
 * JWT secret resolution (T177 — T160 finding F-07).
 *
 * JWT_SECRET and JWT_REFRESH_SECRET come from the environment. There is
 * deliberately NO general fallback: a compiled-in default lets anyone who
 * can read this source mint valid tokens, so outside the two explicit
 * modes below an unset variable is a startup error, never a silent
 * default. (Production already refused to start; this extends the same
 * fail-closed rule to every non-test, non-development mode.)
 *
 * The only fallbacks are the scoped, labelled constants in this file:
 *  - TEST_ONLY_*: used only when NODE_ENV === 'test'. The backend test
 *    suite runs with no JWT secrets in its environment and resolves
 *    these; they are fixtures, not credentials.
 *  - DEV_ONLY_*: used only when NODE_ENV === 'development', with a loud
 *    warning on every resolution, so a local dev server can run without
 *    real secrets. Never deploy with these: anyone can read them here.
 * Neither fallback is reachable in production, staging, or any other
 * mode, and neither is reachable when NODE_ENV is unset.
 */

export type JwtSecretEnvName = 'JWT_SECRET' | 'JWT_REFRESH_SECRET';

const TEST_ONLY_SECRETS: Record<JwtSecretEnvName, string> = {
  JWT_SECRET: 'test-only-jwt-secret-do-not-use-outside-tests',
  JWT_REFRESH_SECRET: 'test-only-jwt-refresh-secret-do-not-use-outside-tests',
};

const DEV_ONLY_SECRETS: Record<JwtSecretEnvName, string> = {
  JWT_SECRET: 'dev-only-jwt-secret-do-not-deploy',
  JWT_REFRESH_SECRET: 'dev-only-jwt-refresh-secret-do-not-deploy',
};

/**
 * The configured secret for `envName`, or the explicit test/development
 * fallback in those modes, or null when neither applies. Never returns a
 * general-purpose default.
 */
export function lookupJwtSecret(envName: JwtSecretEnvName): string | null {
  const fromEnv = process.env[envName];
  if (fromEnv) return fromEnv;

  const mode = process.env.NODE_ENV;
  if (mode === 'test') return TEST_ONLY_SECRETS[envName];
  if (mode === 'development') return DEV_ONLY_SECRETS[envName];
  return null;
}

/**
 * The configured secret for `envName`. Throws — naming the missing
 * variable, never any value — when the variable is unset outside the
 * explicit test/development modes, so the process refuses to start
 * instead of signing tokens with a public string.
 */
export function resolveJwtSecret(envName: JwtSecretEnvName): string {
  const secret = lookupJwtSecret(envName);
  if (secret) {
    if (!process.env[envName] && process.env.NODE_ENV === 'development') {
      console.warn(
        `⚠️  ${envName} is not set. Using the development-only fallback secret (never deploy this).`
      );
    }
    return secret;
  }

  const mode = process.env.NODE_ENV;
  throw new Error(
    `${envName} must be set when NODE_ENV is ${mode ? `"${mode}"` : 'unset'}. Refusing to start.`
  );
}
