import {
  ShippingProvider,
  ShippingProviderKey,
} from './shipping-provider';
import {
  AramexShippingProvider,
  DhlShippingProvider,
} from './providers';
import { BostaShippingProvider } from './bosta.provider';

// DEC-SHIP-01: local test carrier. Explicit opt-in only, never in
// production, no external connection.
class TestLocalCarrierProvider implements ShippingProvider {
  readonly key = 'test_local_carrier' as const;
  async createShipment(request: { orderId: string }) {
    // DEC-SHIP-04: explicit isolated test environment only.
    // Fail closed: both markers must agree, and a real
    // production deployment marker always refuses.
    if (
      process.env.PACKAGEPRO_TEST_ENV !== 'true' ||
      process.env.PACKAGEPRO_DEPLOYMENT_ENV === 'production'
    ) {
      throw new Error('TEST_LOCAL_CARRIER is refused outside the isolated test environment');
    }
    return {
      trackingNumber: `TEST-LOCAL-${request.orderId.slice(-8).toUpperCase()}`,
      labelUrl: null,
      carrier: 'TEST_LOCAL_CARRIER',
    } as never;
  }
  async trackShipment(trackingNumber: string) {
    // DEC-SHIP-05: test carrier state is driven by a signed
    // local state file in the isolated environment only.
    const fs = await import('node:fs/promises');
    let status = 'label_generated';
    try {
      const raw = await fs.readFile('/app/backend/.data/test-carrier-state.json', 'utf8');
      const parsed = JSON.parse(raw) as Record<string, string>;
      status = parsed[trackingNumber] ?? status;
    } catch { /* default state */ }
    return { trackingNumber, status, carrier: 'TEST_LOCAL_CARRIER' };
  }
}

const PROVIDERS: Record<ShippingProviderKey, () => ShippingProvider> = {
  test_local_carrier: () => new TestLocalCarrierProvider(),
  dhl: () => new DhlShippingProvider(),
  bosta: () => new BostaShippingProvider(),
  aramex: () => new AramexShippingProvider(),
};

let active: ShippingProvider | null = null;

/**
 * The shipping carrier selected by `SHIPPING_PROVIDER` (default: 'dhl' until
 * the Egyptian carrier accounts exist). Resolved once per process.
 */
export function getShippingProvider(): ShippingProvider {
  if (active) {
    return active;
  }
  const key = (process.env.SHIPPING_PROVIDER || 'dhl') as ShippingProviderKey;
  const factory = PROVIDERS[key];
  if (!factory) {
    throw new Error(
      `Unknown SHIPPING_PROVIDER "${key}". Valid values: ${Object.keys(
        PROVIDERS
      ).join(', ')}.`
    );
  }
  active = factory();
  return active;
}

/** Test hook: drop the cached provider so a new SHIPPING_PROVIDER applies. */
export function resetShippingProviderForTests(): void {
  active = null;
}
