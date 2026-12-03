import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Batch T208m — DHL createShipment fails closed LOCALLY.
// The DHL integration is the default carrier; on the base,
// createShipment never checked its credentials: with an empty
// DHL_API_KEY / DHL_API_SECRET / DHL_ACCOUNT_NUMBER it built the
// shipment request and attempted the remote auth + shipment
// calls, failing at the carrier's API instead of refusing up
// front. The webhook verification path in the same module
// already throws explicitly for missing credentials
// (fetchVerifiedShipmentState); createShipment now opens with
// the same discipline. These legs pin:
//   - no credentials / any one missing / empty string counts
//     as missing -> the configuration throw, naming exactly the
//     missing variables, with ZERO transport calls and ZERO
//     database lookups (the assert is the entry statement);
//   - all credentials present -> POSITIVE CONTROL: the call
//     reaches the transport exactly as before (auth with the
//     configured key/secret, account number on the payload);
//   - the required set the assert enforces is the same set the
//     admin readiness report (T207m) reports for DHL — the two
//     are deep-equal here so they cannot drift apart silently.
//
// axios and prisma are mocked; the DHL module reads its
// credentials at import, so each leg re-imports it after
// setting env (vi.resetModules). The repo's own vitest run is
// the intended runner for this file.

const transport = vi.hoisted(() => ({ calls: [] as any[] }));
const db = vi.hoisted(() => ({ orderLookups: 0 }));

vi.mock('axios', () => {
  const post = async (url: string, body: any, config: any) => {
    transport.calls.push({ method: 'post', url, body, config });
    if (url.includes('/auth/')) {
      return { data: { access_token: 'test-access-token' } };
    }
    return {
      data: {
        shipmentTrackingNumber: 'TEST-TRACK-001',
        label: [{ href: 'https://example.invalid/label.pdf' }],
        estimatedDeliveryDate: '2030-01-02T00:00:00.000Z',
      },
    };
  };
  const get = async (url: string, config: any) => {
    transport.calls.push({ method: 'get', url, config });
    return { data: {} };
  };
  const client = { post, get };
  return { default: { create: () => client, ...client } };
});

vi.mock('../../lib/prisma', () => ({
  prisma: {
    order: {
      findUnique: async (args: any) => {
        db.orderLookups++;
        return { id: args?.where?.id ?? 'order-1' };
      },
    },
  },
}));

const ALL = ['DHL_API_KEY', 'DHL_API_SECRET', 'DHL_ACCOUNT_NUMBER'] as const;
const VALUES: Record<(typeof ALL)[number], string> = {
  DHL_API_KEY: 't208m-key',
  DHL_API_SECRET: 't208m-secret',
  DHL_ACCOUNT_NUMBER: 't208m-account',
};
const MESSAGE_PREFIX =
  'DHL credentials not configured — cannot create shipment';

const REQUEST: any = {
  orderId: 'order-1',
  pickupAddress: {
    name: 'Fixture Sender',
    address: '1 Fixture Street',
    city: 'Cairo',
    postalCode: '11511',
    country: 'EG',
    phone: '+200000000000',
  },
  deliveryAddress: {
    name: 'Fixture Receiver',
    address: '2 Fixture Avenue',
    city: 'Giza',
    postalCode: '12613',
    country: 'EG',
    phone: '+200000000001',
  },
  weight: 1.5,
  dimensions: { length: 30, width: 20, height: 10 },
  shippingMethod: 'express',
};

const saved = new Map<string, string | undefined>();

beforeEach(() => {
  saved.clear();
  transport.calls.length = 0;
  db.orderLookups = 0;
  for (const name of [...ALL, 'DHL_BASE_URL']) {
    saved.set(name, process.env[name]);
    delete process.env[name];
  }
  vi.resetModules();
});

afterEach(() => {
  for (const [name, value] of saved) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  saved.clear();
});

function setEnv(delta: Partial<Record<(typeof ALL)[number], string>>) {
  for (const [name, value] of Object.entries(delta)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

async function loadService() {
  return import('./dhl.service');
}

async function expectRefusal(missing: string[]) {
  const { dhlService } = await loadService();
  let error: any = null;
  try {
    await dhlService.createShipment(REQUEST);
  } catch (e) {
    error = e;
  }
  expect(error, 'createShipment must throw').toBeTruthy();
  expect(error.message.startsWith(MESSAGE_PREFIX)).toBe(true);
  for (const name of ALL) {
    if (missing.includes(name)) {
      expect(error.message).toContain(name);
    } else {
      expect(error.message).not.toContain(name);
    }
  }
  expect(transport.calls).toHaveLength(0);
  expect(db.orderLookups).toBe(0);
}

describe('DHL createShipment — local fail-closed (T208m)', () => {
  it('refuses with no credentials at all, naming all three, before any transport call', async () => {
    await expectRefusal([...ALL]);
  });

  it('refuses when only the account number is missing, naming exactly it', async () => {
    setEnv({ DHL_API_KEY: VALUES.DHL_API_KEY, DHL_API_SECRET: VALUES.DHL_API_SECRET });
    await expectRefusal(['DHL_ACCOUNT_NUMBER']);
  });

  it('refuses when only the secret is missing, naming exactly it', async () => {
    setEnv({ DHL_API_KEY: VALUES.DHL_API_KEY, DHL_ACCOUNT_NUMBER: VALUES.DHL_ACCOUNT_NUMBER });
    await expectRefusal(['DHL_API_SECRET']);
  });

  it('treats an empty-string key as missing (the providers' own presence semantics)', async () => {
    setEnv({
      DHL_API_KEY: '',
      DHL_API_SECRET: VALUES.DHL_API_SECRET,
      DHL_ACCOUNT_NUMBER: VALUES.DHL_ACCOUNT_NUMBER,
    });
    await expectRefusal(['DHL_API_KEY']);
  });

  it('POSITIVE CONTROL: with all credentials present it reaches the transport exactly as before', async () => {
    setEnv({ ...VALUES });
    const { dhlService } = await loadService();
    const result = await dhlService.createShipment(REQUEST);
    expect(result.trackingNumber).toBe('TEST-TRACK-001');
    expect(db.orderLookups).toBe(1);
    expect(transport.calls).toHaveLength(2);
    const [auth, shipment] = transport.calls;
    expect(auth.url.endsWith('/auth/v1/accesstoken')).toBe(true);
    expect(auth.config.auth.username).toBe(VALUES.DHL_API_KEY);
    expect(auth.config.auth.password).toBe(VALUES.DHL_API_SECRET);
    expect(shipment.url.endsWith('/shipment/v1/shipments')).toBe(true);
    expect(shipment.body.accounts[0].number).toBe(VALUES.DHL_ACCOUNT_NUMBER);
  });

  it('the enforced set is the readiness report’s DHL set (T207m) — deep-equal, no drift', async () => {
    const { DHL_REQUIRED_ENV } = await loadService();
    const { getProviderReadiness } = await import(
      '../../modules/settings/provider-readiness.service'
    );
    const entry = getProviderReadiness({}).providers.find((p) => p.key === 'dhl');
    expect(entry).toBeTruthy();
    expect([...DHL_REQUIRED_ENV]).toEqual([...ALL]);
    expect(entry!.requiredEnv).toEqual([...DHL_REQUIRED_ENV]);
  });
});
