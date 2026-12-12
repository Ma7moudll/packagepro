import { prisma } from '../../lib/prisma';
import { ValidationError } from '../../utils/errors';
import { AuditAction } from '../../types';
import {
  DEFAULT_SHIPPING_RATES,
  type ShippingRateBand,
  type ShippingRateConfig,
} from '../../services/pricing-engine/calculations';

/**
 * Batch T209m — the admin-controlled shipping rates.
 *
 * Until this batch, estimateShippingCost priced from constants
 * hardcoded in calculations.ts: weight bands 55 / 75 / 100 /
 * 150 EGP, a dimensional-weight divisor of 5000, and a 10 EGP
 * per-kg surcharge above 5 kg. No admin could change them and
 * nothing said where they came from. The rates now live in the
 * ShippingRateSetting singleton row, edited from the admin
 * finance page, on the exact pattern of the T81 tax setting.
 *
 * FALLBACK (hard requirement): until an admin saves rows, the
 * read path returns DEFAULT_SHIPPING_RATES — the pre-T209m
 * constants, byte for byte — so no behaviour and no rate
 * changes until a save happens. ONE READ PATH: the pricing
 * service resolves the rates through getEffectiveShippingRates()
 * at both of its shipping call sites (its generic calculatePrice
 * and quoteCatalog), the same way both already resolve the tax
 * setting; the synchronous callers of estimateShippingCost keep
 * the fallback by construction.
 */

export interface ShippingRateSettingView extends ShippingRateConfig {
  /** 'setting' once an admin has saved a row; 'defaults' before. */
  source: 'setting' | 'defaults';
}

const CACHE_TTL_MS = 30_000;
let cache: { view: ShippingRateSettingView; at: number } | null = null;

function defaultsView(): ShippingRateSettingView {
  return {
    bands: DEFAULT_SHIPPING_RATES.bands.map((band) => ({ ...band })),
    dimensionalDivisor: DEFAULT_SHIPPING_RATES.dimensionalDivisor,
    surchargeThresholdKg: DEFAULT_SHIPPING_RATES.surchargeThresholdKg,
    surchargePerKgEgp: DEFAULT_SHIPPING_RATES.surchargePerKgEgp,
    source: 'defaults',
  };
}

function viewFromRow(row: {
  bands: unknown;
  dimensionalDivisor: unknown;
  surchargeThresholdKg: unknown;
  surchargePerKgEgp: unknown;
}): ShippingRateSettingView {
  const bands = (row.bands as Array<{ maxWeightKg: unknown; priceEgp: unknown }>).map(
    (band) => ({
      maxWeightKg: band.maxWeightKg === null ? null : Number(band.maxWeightKg),
      priceEgp: Number(band.priceEgp),
    }),
  );
  return {
    bands,
    dimensionalDivisor: Number(row.dimensionalDivisor),
    surchargeThresholdKg: Number(row.surchargeThresholdKg),
    surchargePerKgEgp: Number(row.surchargePerKgEgp),
    source: 'setting',
  };
}

export async function getShippingRateSetting(): Promise<ShippingRateSettingView> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.view;
  let row;
  try {
    row = await prisma.shippingRateSetting.findUnique({ where: { id: 'singleton' } });
  } catch (error) {
    // Deploy-order safety, mirroring the tax setting: if the code
    // runs before the shipping_rate_settings migration (Prisma
    // P2021 table missing, P2022 column missing), pricing keeps
    // the built-in fallback rates instead of failing every price.
    // Any other error still propagates.
    const code = (error as { code?: string } | null)?.code;
    if (code !== 'P2021' && code !== 'P2022') throw error;
    console.warn('shipping_rate_settings table is missing; apply migrations. Using the built-in default rates.');
    row = null;
  }
  const view = row ? viewFromRow(row) : defaultsView();
  cache = { view, at: Date.now() };
  return view;
}

/** The rate config a calculation must use right now. */
export async function getEffectiveShippingRates(): Promise<ShippingRateConfig> {
  const view = await getShippingRateSetting();
  return {
    bands: view.bands,
    dimensionalDivisor: view.dimensionalDivisor,
    surchargeThresholdKg: view.surchargeThresholdKg,
    surchargePerKgEgp: view.surchargePerKgEgp,
  };
}

const MAX_BANDS = 20;

function isTwoDp(value: number): boolean {
  return Math.round(value * 100) / 100 === value;
}

export function validateShippingRateInput(input: {
  bands?: unknown;
  dimensionalDivisor?: unknown;
  surchargeThresholdKg?: unknown;
  surchargePerKgEgp?: unknown;
}): ShippingRateConfig {
  if (!Array.isArray(input.bands) || input.bands.length === 0) {
    throw new ValidationError('bands must contain at least one band');
  }
  if (input.bands.length > MAX_BANDS) {
    throw new ValidationError(`bands may contain at most ${MAX_BANDS} rows`);
  }
  const rawBands: unknown[] = input.bands;
  const bands: ShippingRateBand[] = rawBands.map((raw, index) => {
    const band = (raw ?? {}) as { maxWeightKg?: unknown; priceEgp?: unknown };
    const isLast = index === rawBands.length - 1;
    const price = band.priceEgp;
    if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) {
      throw new ValidationError('band priceEgp must be a number (EGP, 0 or more)');
    }
    if (!isTwoDp(price)) {
      throw new ValidationError('band priceEgp may have at most 2 decimal places');
    }
    if (band.maxWeightKg === null) {
      if (!isLast) {
        throw new ValidationError('only the last band may be open-ended (maxWeightKg null)');
      }
      return { maxWeightKg: null, priceEgp: price };
    }
    if (isLast) {
      throw new ValidationError(
        'the last band must be open-ended (maxWeightKg null) so every weight is priced',
      );
    }
    const max = band.maxWeightKg;
    if (typeof max !== 'number' || !Number.isFinite(max) || max <= 0) {
      throw new ValidationError(
        'band maxWeightKg must be a positive number (only the last band may be open-ended)',
      );
    }
    if (!isTwoDp(max)) {
      throw new ValidationError('band maxWeightKg may have at most 2 decimal places');
    }
    return { maxWeightKg: max, priceEgp: price };
  });
  for (let i = 1; i < bands.length; i += 1) {
    const prev = bands[i - 1].maxWeightKg;
    const curr = bands[i].maxWeightKg;
    if (prev !== null && curr !== null && curr <= prev) {
      throw new ValidationError('band maxWeightKg values must be strictly ascending');
    }
  }
  const divisor = input.dimensionalDivisor;
  if (typeof divisor !== 'number' || !Number.isFinite(divisor) || divisor <= 0) {
    throw new ValidationError('dimensionalDivisor must be a positive number');
  }
  if (!isTwoDp(divisor)) {
    throw new ValidationError('dimensionalDivisor may have at most 2 decimal places');
  }
  const threshold = input.surchargeThresholdKg;
  if (typeof threshold !== 'number' || !Number.isFinite(threshold) || threshold < 0) {
    throw new ValidationError('surchargeThresholdKg must be a number (0 or more)');
  }
  if (!isTwoDp(threshold)) {
    throw new ValidationError('surchargeThresholdKg may have at most 2 decimal places');
  }
  const perKg = input.surchargePerKgEgp;
  if (typeof perKg !== 'number' || !Number.isFinite(perKg) || perKg < 0) {
    throw new ValidationError('surchargePerKgEgp must be a number (EGP, 0 or more)');
  }
  if (!isTwoDp(perKg)) {
    throw new ValidationError('surchargePerKgEgp may have at most 2 decimal places');
  }
  return {
    bands,
    dimensionalDivisor: divisor,
    surchargeThresholdKg: threshold,
    surchargePerKgEgp: perKg,
  };
}

export async function updateShippingRateSetting(
  actorUserId: string,
  input: {
    bands?: unknown;
    dimensionalDivisor?: unknown;
    surchargeThresholdKg?: unknown;
    surchargePerKgEgp?: unknown;
  },
): Promise<ShippingRateSettingView> {
  const next = validateShippingRateInput(input);
  const before = await getShippingRateSetting();
  // The save and its audit row commit together: a failed audit
  // insert rolls the saved setting back (the tax pattern).
  let row: {
    bands: unknown;
    dimensionalDivisor: unknown;
    surchargeThresholdKg: unknown;
    surchargePerKgEgp: unknown;
  };
  try {
    row = await prisma.$transaction(async (tx) => {
      const saved = await tx.shippingRateSetting.upsert({
        where: { id: 'singleton' },
        create: {
          id: 'singleton',
          bands: next.bands as any,
          dimensionalDivisor: next.dimensionalDivisor,
          surchargeThresholdKg: next.surchargeThresholdKg,
          surchargePerKgEgp: next.surchargePerKgEgp,
          updatedBy: actorUserId,
        },
        update: {
          bands: next.bands as any,
          dimensionalDivisor: next.dimensionalDivisor,
          surchargeThresholdKg: next.surchargeThresholdKg,
          surchargePerKgEgp: next.surchargePerKgEgp,
          updatedBy: actorUserId,
        },
      });
      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: AuditAction.SHIPPING_RATE_SETTING_CHANGED,
          resource: 'shipping-rate-setting:singleton',
          details: {
            old: {
              bands: before.bands,
              dimensionalDivisor: before.dimensionalDivisor,
              surchargeThresholdKg: before.surchargeThresholdKg,
              surchargePerKgEgp: before.surchargePerKgEgp,
              source: before.source,
            },
            new: { ...next },
          } as any,
          ipAddress: 'unknown',
          userAgent: 'unknown',
          success: true,
        },
      });
      return saved;
    });
  } catch (error) {
    cache = null;
    throw error;
  }
  cache = { view: viewFromRow(row), at: Date.now() };
  return cache.view;
}

/** Test hook: drop the in-process cache. */
export function clearShippingRateSettingCache(): void {
  cache = null;
}
