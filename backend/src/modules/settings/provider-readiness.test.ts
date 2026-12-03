import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Batch T207m — the admin provider-readiness report (Option 2,
// the reviewer's working assumption: secrets stay in env / the
// secret store; the admin surface shows readiness only). The
// service reads env PRESENCE at call time and returns variable
// NAMES — never values. Prisma is mocked because the provider
// modules the derivation imports (egyptian.providers, the
// shipping providers) transitively load it; the readiness
// service itself never queries the database.
vi.mock('../../lib/prisma', () => ({
  prisma: { $transaction: async (fn: any) => fn({}) },
}));
vi.mock('../auth/services/audit-log.service', () => ({
  auditLogService: { log: vi.fn(async () => 'audit-1') },
}));
import { getProviderReadiness } from './provider-readiness.service';
import { REQUIRED_ENV as PAYMENT_REQUIRED_ENV } from '../../integrations/payments/egyptian.providers';
import { REQUIRED_ENV as CARRIER_REQUIRED_ENV } from '../../integrations/shipping/providers';
import { isS3Configured } from '../../services/file-upload/upload.service';

const TOUCHED = [
  'EMAIL_PROVIDER',
  'SENDGRID_API_KEY',
  'AWS_SES_REGION',
  'AWS_SES_ACCESS_KEY_ID',
  'AWS_SES_SECRET_ACCESS_KEY',
  'DHL_API_KEY',
  'DHL_API_SECRET',
  'DHL_ACCOUNT_NUMBER',
  'DHL_BASE_URL',
  'BOSTA_API_KEY',
  'ARAMEX_USERNAME',
  'ARAMEX_PASSWORD',
  'ARAMEX_ACCOUNT_NUMBER',
  'ARAMEX_ACCOUNT_ENTITY',
  'ARAMEX_ACCOUNT_COUNTRY_CODE',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
  'S3_BUCKET_NAME',
  'FAWRY_MERCHANT_CODE',
  'FAWRY_SECURITY_KEY',
  'INSTAPAY_MERCHANT_ID',
  'INSTAPAY_API_KEY',
  'VODAFONE_CASH_MERCHANT_ID',
  'VODAFONE_CASH_API_KEY',
] as const;

const saved = new Map<string, string | undefined>();

beforeEach(() => {
  saved.clear();
  for (const name of TOUCHED) {
    saved.set(name, process.env[name]);
    delete process.env[name];
  }
});

afterEach(() => {
  for (const name of TOUCHED) {
    const value = saved.get(name);
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

function entry(key: string) {
  const found = getProviderReadiness().providers.find((p) => p.key === key);
  if (!found) throw new Error(`no readiness entry for ${key}`);
  return found;
}

function setAll(sentinel = 'set') {
  for (const name of TOUCHED) {
    if (name === 'EMAIL_PROVIDER') continue;
    process.env[name] = sentinel;
  }
}

describe('with nothing configured (T207m)', () => {
  it('email follows the sendgrid branch by default and names the missing key', () => {
    expect(entry('email')).toMatchObject({
      status: 'not_configured',
      requiredEnv: ['SENDGRID_API_KEY'],
      missingEnv: ['SENDGRID_API_KEY'],
    });
  });

  it('dhl names exactly the variables its own code reads without defaults', () => {
    expect(entry('dhl')).toMatchObject({
      status: 'not_configured',
      requiredEnv: ['DHL_API_KEY', 'DHL_API_SECRET', 'DHL_ACCOUNT_NUMBER'],
      missingEnv: ['DHL_API_KEY', 'DHL_API_SECRET', 'DHL_ACCOUNT_NUMBER'],
    });
  });

  it('s3 names its two credential variables', () => {
    expect(entry('s3')).toMatchObject({
      status: 'not_configured',
      requiredEnv: ['S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'],
      missingEnv: ['S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'],
    });
  });

  it('every stub provider reads not_integrated, never not_configured', () => {
    for (const key of ['fawry', 'instapay', 'vodafone_cash', 'bosta', 'aramex']) {
      expect(entry(key).status).toBe('not_integrated');
    }
    expect(entry('fawry').missingEnv).toEqual(['FAWRY_MERCHANT_CODE', 'FAWRY_SECURITY_KEY']);
    expect(entry('aramex').missingEnv).toEqual([
      'ARAMEX_USERNAME',
      'ARAMEX_PASSWORD',
      'ARAMEX_ACCOUNT_NUMBER',
      'ARAMEX_ACCOUNT_ENTITY',
      'ARAMEX_ACCOUNT_COUNTRY_CODE',
    ]);
  });

  it('paypal has no backend provider and nothing to configure', () => {
    expect(entry('paypal')).toMatchObject({
      status: 'not_integrated',
      requiredEnv: [],
      missingEnv: [],
    });
  });
});

describe('with every variable set (T207m)', () => {
  beforeEach(() => setAll());

  it('the real integrations read configured with nothing missing', () => {
    for (const key of ['email', 'dhl', 's3']) {
      expect(entry(key)).toMatchObject({ status: 'configured', missingEnv: [] });
    }
  });

  it('a stub still reads not_integrated even with its variables set — env presence never makes a stub ready', () => {
    for (const key of ['fawry', 'instapay', 'vodafone_cash', 'bosta', 'aramex']) {
      expect(entry(key)).toMatchObject({ status: 'not_integrated', missingEnv: [] });
    }
  });
});

describe('partial configuration (T207m)', () => {
  it('dhl lists only the variables that are actually missing', () => {
    process.env.DHL_API_KEY = 'set';
    expect(entry('dhl').missingEnv).toEqual(['DHL_API_SECRET', 'DHL_ACCOUNT_NUMBER']);
    expect(entry('dhl').status).toBe('not_configured');
  });

  it('an empty string counts as missing, exactly like the stubs’ own filter', () => {
    process.env.DHL_API_KEY = '';
    process.env.DHL_API_SECRET = 'set';
    process.env.DHL_ACCOUNT_NUMBER = 'set';
    expect(entry('dhl').missingEnv).toEqual(['DHL_API_KEY']);
  });

  it('s3 template placeholders count as missing, matching isS3Configured', () => {
    process.env.S3_ACCESS_KEY_ID = 'your-access-key-id';
    process.env.S3_SECRET_ACCESS_KEY = 'a-real-looking-secret';
    expect(isS3Configured()).toBe(false);
    expect(entry('s3')).toMatchObject({
      status: 'not_configured',
      missingEnv: ['S3_ACCESS_KEY_ID'],
    });
    process.env.S3_ACCESS_KEY_ID = 'a-real-looking-key';
    expect(isS3Configured()).toBe(true);
    expect(entry('s3')).toMatchObject({ status: 'configured', missingEnv: [] });
  });
});

describe('the email provider branch (T207m)', () => {
  it('any EMAIL_PROVIDER other than sendgrid/test takes the SES branch, as createTransporter does', () => {
    process.env.EMAIL_PROVIDER = 'ses';
    expect(entry('email').requiredEnv).toEqual([
      'AWS_SES_REGION',
      'AWS_SES_ACCESS_KEY_ID',
      'AWS_SES_SECRET_ACCESS_KEY',
    ]);
    // The .env.example value "smtp" lands in the same branch —
    // the code has no smtp branch; this pins the code's truth.
    process.env.EMAIL_PROVIDER = 'smtp';
    expect(entry('email').requiredEnv).toEqual([
      'AWS_SES_REGION',
      'AWS_SES_ACCESS_KEY_ID',
      'AWS_SES_SECRET_ACCESS_KEY',
    ]);
  });

  it('the test transport is never reported as a configured email provider', () => {
    process.env.EMAIL_PROVIDER = 'test';
    expect(entry('email').status).toBe('not_configured');
    expect(entry('email').requiredEnv).toEqual([]);
  });
});

describe('derivation: the required sets are the provider modules’ own (T207m)', () => {
  it('payment stubs match egyptian.providers REQUIRED_ENV', () => {
    expect(entry('fawry').requiredEnv).toEqual(PAYMENT_REQUIRED_ENV.fawry);
    expect(entry('instapay').requiredEnv).toEqual(PAYMENT_REQUIRED_ENV.instapay);
    expect(entry('vodafone_cash').requiredEnv).toEqual(PAYMENT_REQUIRED_ENV.vodafone_cash);
  });

  it('carrier stubs match shipping providers REQUIRED_ENV', () => {
    expect(entry('bosta').requiredEnv).toEqual(CARRIER_REQUIRED_ENV.bosta);
    expect(entry('aramex').requiredEnv).toEqual(CARRIER_REQUIRED_ENV.aramex);
  });
});

describe('leak-proofing (T207m)', () => {
  it('no env VALUE appears anywhere in the serialized report', () => {
    const sentinels: string[] = [];
    for (const name of TOUCHED) {
      if (name === 'EMAIL_PROVIDER') continue;
      const sentinel = `SENTINEL-VALUE-${name}-9f27c1`;
      process.env[name] = sentinel;
      sentinels.push(sentinel);
    }
    process.env.EMAIL_PROVIDER = 'sendgrid';
    const serialized = JSON.stringify(getProviderReadiness());
    for (const sentinel of sentinels) {
      expect(serialized).not.toContain(sentinel);
    }
    // The only env-derived strings allowed are variable NAMES:
    // every ALL-CAPS token in the payload is a known variable name.
    const known = new Set<string>(TOUCHED as readonly string[]);
    for (const token of serialized.match(/[A-Z][A-Z0-9_]{3,}/g) ?? []) {
      if (token.includes('_')) expect(known.has(token)).toBe(true);
    }
  });
});
