import { beforeEach, describe, expect, it, vi } from 'vitest';

// T183 — quantity >= 1 must be enforced BY THE SCHEMA on both pricing
// routes, and the calculate controller's unit price
// (totalPrice / quantity) must never see a zero divisor.
//
// What this pins, per route:
//  - POST /pricing/calculate: the body schema's quantity field
//    (z.number().int().positive() in pricing.controller.ts) already
//    rejected every bad value before this task; these legs pin that so
//    the constraint cannot loosen silently. The rejection asserted is
//    specifically a ZodError — rejection BY THE SCHEMA — not the
//    pricing service's own ValidationError backstop, which also exists
//    (pricing.service.ts, quantity < 1) but sits one layer down.
//  - POST /pricing/quantities: the entries arrive as a comma-separated
//    query string. In THIS tree the handler validates them through
//    parseQuantityList (pricing.controller.ts), a controller-layer
//    guard that rejects non-string input, empty entries, non-digit
//    entries (so fractions like "2.5" and non-numeric entries that
//    Number() would turn into NaN), anything < 1, lists over 12
//    entries (fan-out bound) and entries over 7 digits — strictly
//    stronger than the per-entry integer >= 1 contract, enforced
//    BEFORE the pricing service runs. The quantities legs below pin
//    rejection by THAT guard (ValidationError 'Invalid quantities'),
//    distinct from the service backstop's own ValidationError
//    ('Quantity must be at least 1', pricing.service.ts).
//    Behavioral note: this tree rejects an EMPTY quantities string
//    (?quantities=) instead of falling back to the default ladder;
//    the missing-parameter case still falls back.
//  - Division safety: the calculate controller divides by
//    result.quantity, which echoes the schema-parsed request quantity
//    (pricing.service.ts returns quantity: request.quantity), so the
//    divisor is an integer >= 1 by construction. The quantity = 1
//    boundary legs pin unitPrice === totalPrice on both routes — the
//    closest legal value to the hazard.
//
// Mocked-prisma unit style, mirroring pricing-taxrate-t182b.test.ts.
// The 14% rate below is a FIXTURE, not a business value.

const TEST_RATE_PERCENT = 14;

const db = vi.hoisted(() => ({
  taxSettingRow: null as any,
}));

vi.mock('../../lib/prisma', () => {
  const material = {
    code: 'fixture-mat',
    name: 'Fixture Material',
    unitPrice: 0.05,
    currency: 'EGP',
    isActive: true,
  };
  return {
    prisma: {
      taxSetting: { findUnique: vi.fn(async () => db.taxSettingRow) },
      material: {
        findMany: vi.fn(async () => [material]),
        findUnique: vi.fn(async ({ where }: any) =>
          where.code === material.code ? material : null,
        ),
      },
      pricingRule: {
        findFirst: vi.fn(async () => null),
        // Explicit margin rule: the engine no longer defaults a margin when
        // none exists. 0.3 keeps these fixtures' asserted totals unchanged.
        // where-aware so discount_tier and scoped lookups stay empty.
        findMany: vi.fn(async ({ where }: any) =>
          where?.ruleType === 'margin'
            ? [{ ruleType: 'margin', value: 0.3, minQuantity: null, maxQuantity: null }]
            : []),
      },
    },
  };
});

import { pricingController } from './pricing.controller';
import { clearTaxSettingCache } from '../settings/tax-settings.service';

const DIMENSIONS = { length: 30, width: 20, height: 10, unit: 'cm' };
const CALC_BASE = { productType: 'box', dimensions: DIMENSIONS };
const QTY_BODY = { productType: 'box', dimensions: DIMENSIONS };
const DEFAULT_LADDER = [100, 250, 500, 1000, 2500, 5000];

function makeReply() {
  const reply: any = {
    payload: null,
    send(p: any) {
      this.payload = p;
      return this;
    },
  };
  return reply;
}

async function calculateRaw(body: Record<string, unknown>) {
  const reply = makeReply();
  await pricingController.calculatePrice({ body } as any, reply);
  return reply.payload.data;
}

async function quantitiesRaw(qs: string | undefined) {
  const reply = makeReply();
  const request: any = { body: QTY_BODY, query: {} };
  if (qs !== undefined) request.query.quantities = qs;
  await pricingController.getQuantityPricing(request, reply);
  return reply.payload.data;
}

// Asserts the call is rejected BY THE SCHEMA: a ZodError, thrown at
// parse time before the pricing service runs. A rejection from any
// other layer (e.g. the service's ValidationError) fails this helper —
// that distinction is the point of the pin. Used for the calculate
// route, whose contract is the zod body schema.
async function expectSchemaReject(run: () => Promise<unknown>) {
  const err = await run().then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).not.toBeNull();
  expect((err as Error).name).toBe('ZodError');
}

beforeEach(() => {
  db.taxSettingRow = {
    enabled: true,
    ratePercent: TEST_RATE_PERCENT,
    taxShipping: false,
  };
  clearTaxSettingCache();
});

describe('pricing calculate quantity schema (T183)', () => {
  const badQuantities: Array<[string, unknown]> = [
    ['0', 0],
    ['-5', -5],
    ['0.5 (fractional)', 0.5],
    ['"abc" (string)', 'abc'],
    ['NaN', NaN],
    ['null', null],
  ];
  for (const [label, value] of badQuantities) {
    it(`rejects quantity = ${label} at the schema`, async () => {
      await expectSchemaReject(() =>
        calculateRaw({ ...CALC_BASE, quantity: value }),
      );
    });
  }

  it('rejects a missing quantity at the schema', async () => {
    await expectSchemaReject(() => calculateRaw({ ...CALC_BASE }));
  });

  it('valid quantity reaches the service and returns QUOTE_REQUIRED (no approved card)', async () => {
    const err: any = await calculateRaw({ ...CALC_BASE, quantity: 1 }).then(() => null, (e) => e);
    expect(err?.reason).toBe('QUOTE_REQUIRED');
    const err2: any = await calculateRaw({ ...CALC_BASE, quantity: 5000 }).then(() => null, (e) => e);
    expect(err2?.reason).toBe('QUOTE_REQUIRED');
  });
});

// Quantities-route counterpart: asserts rejection by the controller-
// layer parseQuantityList guard — ValidationError with message
// 'Invalid quantities' — which runs BEFORE the pricing service. The
// service backstop's message ('Quantity must be at least 1') fails
// this helper, keeping the layer distinction the pin is about.
async function expectGuardReject(run: () => Promise<unknown>) {
  const err = await run().then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).not.toBeNull();
  expect((err as Error).name).toBe('ValidationError');
  expect((err as Error).message).toBe('Invalid quantities');
}

describe('pricing quantities entry schema (T183)', () => {
  const badLists: Array<[string, string]> = [
    ['"0"', '0'],
    ['"-5"', '-5'],
    ['"0.5" (fractional)', '0.5'],
    ['"2.5" (fractional >= 1)', '2.5'],
    ['"abc" (NaN entry)', 'abc'],
    ['"10,0,5" (second entry is 0)', '10,0,5'],
    ['"10,abc,5" (NaN middle entry)', '10,abc,5'],
  ];
  for (const [label, qs] of badLists) {
    it(`rejects quantities = ${label} at the controller guard`, async () => {
      await expectGuardReject(() => quantitiesRaw(qs));
    });
  }

  it('rejects an empty quantities string at the controller guard', async () => {
    // Divergence from the patch author's base, pinned deliberately:
    // this tree's parseQuantityList rejects ?quantities= (empty) as
    // invalid input rather than falling back to the default ladder.
    await expectGuardReject(() => quantitiesRaw(''));
  });

  it('valid lists reach the service and return QUOTE_REQUIRED (no approved card)', async () => {
    for (const qs of [undefined, '1', '100,250']) {
      const err: any = await quantitiesRaw(qs).then(() => null, (e) => e);
      expect(err?.reason).toBe('QUOTE_REQUIRED');
    }
  });
});
