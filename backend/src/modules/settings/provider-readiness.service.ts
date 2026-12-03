import {
  REQUIRED_ENV as PAYMENT_REQUIRED_ENV,
} from '../../integrations/payments/egyptian.providers';
import {
  REQUIRED_ENV as CARRIER_REQUIRED_ENV,
} from '../../integrations/shipping/providers';
import {
  isPlaceholder,
} from '../../services/file-upload/upload.service';

/**
 * Batch T207m — the admin provider-readiness report.
 *
 * Working assumption (the reviewer's, pending confirmation):
 * Option 2 — provider secrets stay in env / the secret store
 * and never enter the settings database; this report is the
 * admin visibility for them. It is READ-ONLY and LEAK-PROOF
 * BY CONSTRUCTION: the computation maps over variable NAMES
 * and filters them by presence predicates. No code path in
 * this module copies an env value into the result — the only
 * strings returned are compile-time constants (keys, labels,
 * statuses, notes) and variable names drawn from the constant
 * required-name lists. Env is read at CALL time, never at
 * module load (the same discipline the DHL webhook path uses,
 * dhl.service.ts fetchVerifiedShipmentState).
 *
 * Status vocabulary:
 *   configured     — a real integration whose own required
 *                    variables are all present.
 *   not_configured — a real integration with variables
 *                    missing; missingEnv names them.
 *   not_integrated — a registered stub whose methods throw
 *                    regardless of env (or, for PayPal, a
 *                    provider with no backend implementation
 *                    at all). A stub NEVER reads configured:
 *                    env presence cannot make it ready.
 *
 * Scope boundary: JWT and other core secrets are excluded —
 * they are fail-closed at startup (jwt-secrets.ts) and are
 * not provider configuration. Bank transfer is excluded: it
 * is a working provider whose details are admin-managed
 * content with its own settings surface, not env config.
 */
export type ProviderReadinessStatus =
  | 'configured'
  | 'not_configured'
  | 'not_integrated';

export interface ProviderReadinessEntry {
  key: string;
  label: string;
  category: 'email' | 'shipping' | 'storage' | 'payments';
  status: ProviderReadinessStatus;
  /** Variable NAMES the provider's own code requires. */
  requiredEnv: string[];
  /** The subset of requiredEnv that is absent (names only). */
  missingEnv: string[];
  /** Static explanation where a bare status would mislead. */
  note?: string;
}

export interface ProviderReadinessReport {
  providers: ProviderReadinessEntry[];
}

/** Presence exactly as the stub providers' own filter reads
 *  it (egyptian.providers.ts fail(), shipping/providers.ts
 *  fail()): unset or empty string is missing. */
function missingByPresence(
  env: NodeJS.ProcessEnv,
  required: string[],
): string[] {
  return required.filter((name) => !env[name]);
}

/** DHL's required set, from dhl.service.ts itself: the module
 *  reads DHL_API_KEY / DHL_API_SECRET / DHL_ACCOUNT_NUMBER at
 *  :6-9; the credential check throws when key or secret is
 *  empty (:268-275); the account number is sent as the account
 *  `number` in every shipment request (:112). DHL_BASE_URL is
 *  NOT required — it has a compiled-in default (:8). */
const DHL_REQUIRED_ENV = ['DHL_API_KEY', 'DHL_API_SECRET', 'DHL_ACCOUNT_NUMBER'];

/** The email transport's branch structure, replicated from
 *  email.service.ts createTransporter (:9-47) — that module
 *  builds a transporter at import time, so it cannot be
 *  imported here; the branch selection is reproduced exactly:
 *  EMAIL_PROVIDER unset or 'sendgrid' → the SendGrid branch
 *  (auth password = SENDGRID_API_KEY); 'test' → the
 *  non-delivering test transport; ANY other value → the SES
 *  branch (host and auth from the three AWS_SES_* variables).
 *  EMAIL_FROM / EMAIL_FROM_NAME have compiled-in defaults
 *  (:105-106) and are not required. */
function emailEntry(env: NodeJS.ProcessEnv): ProviderReadinessEntry {
  const provider = env.EMAIL_PROVIDER || 'sendgrid';
  if (provider === 'test') {
    return {
      key: 'email',
      label: 'Email (SMTP)',
      category: 'email',
      status: 'not_configured',
      requiredEnv: [],
      missingEnv: [],
      note: 'EMAIL_PROVIDER=test selects the non-delivering test transport, which email.service.ts refuses outside NODE_ENV=test.',
    };
  }
  const required =
    provider === 'sendgrid'
      ? ['SENDGRID_API_KEY']
      : ['AWS_SES_REGION', 'AWS_SES_ACCESS_KEY_ID', 'AWS_SES_SECRET_ACCESS_KEY'];
  const missing = missingByPresence(env, required);
  return {
    key: 'email',
    label: 'Email (SMTP)',
    category: 'email',
    status: missing.length === 0 ? 'configured' : 'not_configured',
    requiredEnv: required,
    missingEnv: missing,
  };
}

function integrationEntry(
  key: string,
  label: string,
  category: ProviderReadinessEntry['category'],
  required: string[],
  missing: string[],
): ProviderReadinessEntry {
  return {
    key,
    label,
    category,
    status: missing.length === 0 ? 'configured' : 'not_configured',
    requiredEnv: required,
    missingEnv: missing,
  };
}

/** A registered stub: its status is not_integrated whether or
 *  not its variables are set (its methods throw either way);
 *  the missing names are still reported — they are what an
 *  integration will need when it is built. */
function stubEntry(
  key: string,
  label: string,
  category: ProviderReadinessEntry['category'],
  required: string[],
  env: NodeJS.ProcessEnv,
): ProviderReadinessEntry {
  return {
    key,
    label,
    category,
    status: 'not_integrated',
    requiredEnv: required,
    missingEnv: missingByPresence(env, required),
  };
}

function s3Entry(env: NodeJS.ProcessEnv): ProviderReadinessEntry {
  // The storage service's own definition (upload.service.ts
  // isS3Configured): both credential variables present and
  // not template placeholders. The predicate below is that
  // function's exact computation over the given env — its
  // isPlaceholder, applied to the same two names — and the
  // tests pin this entry against the real isS3Configured()
  // so the two can never drift apart.
  const required = ['S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'];
  const missing = required.filter((name) => isPlaceholder(env[name]));
  const configured = missing.length === 0;
  return {
    key: 's3',
    label: 'File storage (S3)',
    category: 'storage',
    status: configured ? 'configured' : 'not_configured',
    requiredEnv: required,
    missingEnv: missing,
    ...(configured
      ? {}
      : {
          note: 'While S3 is not configured, uploads are written to local disk (upload.service.ts) — that fallback is single-machine only.',
        }),
  };
}

export function getProviderReadiness(
  env: NodeJS.ProcessEnv = process.env,
): ProviderReadinessReport {
  const providers: ProviderReadinessEntry[] = [
    emailEntry(env),
    integrationEntry(
      'dhl',
      'DHL',
      'shipping',
      DHL_REQUIRED_ENV,
      missingByPresence(env, DHL_REQUIRED_ENV),
    ),
    stubEntry('bosta', 'Bosta', 'shipping', CARRIER_REQUIRED_ENV.bosta, env),
    stubEntry('aramex', 'Aramex', 'shipping', CARRIER_REQUIRED_ENV.aramex, env),
    s3Entry(env),
    stubEntry('fawry', 'Fawry', 'payments', PAYMENT_REQUIRED_ENV.fawry, env),
    stubEntry('instapay', 'InstaPay', 'payments', PAYMENT_REQUIRED_ENV.instapay, env),
    stubEntry(
      'vodafone_cash',
      'Vodafone Cash',
      'payments',
      PAYMENT_REQUIRED_ENV.vodafone_cash,
      env,
    ),
    {
      // No backend provider exists for PayPal (absent from the
      // payment registry; its only remnant is a retired
      // frontend legacy route answering 410). There is nothing
      // to configure until an integration is built.
      key: 'paypal',
      label: 'PayPal',
      category: 'payments',
      status: 'not_integrated',
      requiredEnv: [],
      missingEnv: [],
      note: 'No backend provider exists for PayPal; there is nothing to configure until an integration is built.',
    },
  ];
  return { providers };
}
