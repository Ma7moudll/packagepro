import {
  PaymentProvider,
  PaymentProviderKey,
} from './payment-provider';
import { AppError } from '../../utils/errors';
import { ERROR_REASONS } from '../../utils/error-reasons';
import {
  BankTransferPaymentProvider,
  FawryPaymentProvider,
  InstapayPaymentProvider,
  VodafoneCashPaymentProvider,
} from './egyptian.providers';

const PROVIDERS: Record<PaymentProviderKey, () => PaymentProvider> = {
  fawry: () => new FawryPaymentProvider(),
  instapay: () => new InstapayPaymentProvider(),
  vodafone_cash: () => new VodafoneCashPaymentProvider(),
  bank_transfer: () => new BankTransferPaymentProvider(),
};

let active: PaymentProvider | null = null;

/**
 * The payment provider selected by `PAYMENT_PROVIDER` (default: 'bank_transfer').
 * Resolved once per process.
 */
export function getPaymentProvider(): PaymentProvider {
  if (active) {
    return active;
  }
  const key = (process.env.PAYMENT_PROVIDER || 'bank_transfer') as PaymentProviderKey;
  const factory = PROVIDERS[key];
  if (!factory) {
    throw new Error(
      `Unknown PAYMENT_PROVIDER "${key}". Valid values: ${Object.keys(
        PROVIDERS
      ).join(', ')}.`
    );
  }
  active = factory();
  return active;
}

/**
 * T112b: methods a customer may pick per checkout. Fawry and InstaPay are
 * registered but disabled (no merchant account, no API integration): they are
 * listed so the UI can show them as unavailable, and a checkout that names one
 * is refused before any order exists. Vodafone Cash is not offered.
 */
export const CHECKOUT_SELECTABLE_METHODS = ['bank_transfer'] as const;
export const CHECKOUT_DISABLED_METHODS = ['fawry', 'instapay'] as const;

/** The provider that owns a stored attempt, regardless of the env default. */
export function getPaymentProviderByKey(key: string): PaymentProvider {
  const factory = PROVIDERS[key as PaymentProviderKey];
  if (!factory) throw new Error(`Unknown payment provider "${key}".`);
  return factory();
}

/** Resolve the provider for a new checkout. No request value = env default. */
export function resolveCheckoutProvider(requested?: string): PaymentProvider {
  if (!requested) return getPaymentProvider();
  if ((CHECKOUT_SELECTABLE_METHODS as readonly string[]).includes(requested)) {
    return getPaymentProviderByKey(requested);
  }
  throw new AppError(
    409,
    `Payment method "${requested}" is not available`,
    'PAYMENT_METHOD_UNAVAILABLE',
    undefined,
    ERROR_REASONS.PAYMENT_METHOD_UNAVAILABLE,
  );
}

export async function listCheckoutMethods() {
  const out: Array<{ key: string; enabled: boolean; reason?: string }> = [];
  for (const key of CHECKOUT_SELECTABLE_METHODS) {
    try {
      await getPaymentProviderByKey(key).assertCheckoutAvailable();
      out.push({ key, enabled: true });
    } catch {
      out.push({ key, enabled: false, reason: 'not_configured' });
    }
  }
  for (const key of CHECKOUT_DISABLED_METHODS) {
    out.push({ key, enabled: false, reason: 'not_integrated' });
  }
  return out;
}

/** Test hook: drop the cached provider so a new PAYMENT_PROVIDER applies. */
export function resetPaymentProviderForTests(): void {
  active = null;
}
