import { prisma } from '../../lib/prisma';
import { ValidationError } from '../../utils/errors';
import { AuditAction } from '../../types';
import { getConfiguredTaxRate } from '../../services/pricing-engine/calculations';

/**
 * Batch T81 — the admin-controlled VAT setting.
 *
 * VAT is ADDED on top of
 * prices, it is switchable on/off, and its rate is set from
 * the admin page. No rate is hardcoded here or anywhere: the
 * rate lives in the TaxSetting singleton row, and until an
 * admin saves one, pricing keeps the pre-T81 behaviour (the
 * DEFAULT_TAX_RATE env rate, default 0).
 *
 * ONE READ PATH: pricing (quote + generic), cart, checkout
 * and order creation all reach the tax rate through
 * getEffectiveTaxRate() — the two call sites in
 * pricing.service.ts are the only places a rate enters a
 * calculation, and cart/order totals are sums of line taxes
 * priced through them, so every surface agrees.
 *
 * The taxable base at T81 was the pricing subtotal only.
 * Batch T99 adds the shipping rule:
 * shipping carries NO VAT by default, with an admin switch on
 * this same setting ("apply VAT to shipping"). While the switch
 * is off — including before any row exists — the base stays the
 * subtotal alone, so every total equals the pre-T99 total. When
 * it is on, pricing taxes subtotal + the line's shipping
 * estimate (rounded once, on the combined base), and because
 * cart/checkout/order totals are sums of the same line taxes,
 * every surface still agrees.
 */

export interface TaxSettingView {
  enabled: boolean;
  /** Percentage, 0–100, at most 2 decimal places. */
  ratePercent: number;
  /** Batch T99: whether VAT also applies to shipping. Default off. */
  taxShipping: boolean;
  /** 'setting' once an admin has saved a row; 'env-default' before. */
  source: 'setting' | 'env-default';
}

const CACHE_TTL_MS = 30_000;
let cache: { view: TaxSettingView; at: number } | null = null;

export async function getTaxSetting(): Promise<TaxSettingView> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.view;
  let row;
  try {
    row = await prisma.taxSetting.findUnique({ where: { id: 'singleton' } });
  } catch (error) {
    // Deploy-order safety: if the code runs before the tax_settings
    // migration (Prisma P2021 table missing, or P2022 for the T99 taxShipping column), pricing keeps
    // the pre-T81 env-rate behaviour instead of failing every price,
    // cart and checkout read. Any other error still propagates.
    const code = (error as { code?: string } | null)?.code;
    if (code !== 'P2021' && code !== 'P2022') throw error;
    console.warn('tax_settings table is missing; apply migrations. Using the env default rate.');
    row = null;
  }
  const view: TaxSettingView = row
    ? { enabled: row.enabled, ratePercent: Number(row.ratePercent), taxShipping: row.taxShipping ?? false, source: 'setting' }
    : { enabled: false, ratePercent: 0, taxShipping: false, source: 'env-default' };
  cache = { view, at: Date.now() };
  return view;
}

/**
 * The decimal rate (0–1) a calculation must use right now:
 * the setting when enabled, 0 when a saved setting is off,
 * and — only while no setting row exists — the env rate.
 */
export async function getEffectiveTaxRate(): Promise<number> {
  const view = await getTaxSetting();
  if (view.source === 'env-default') return getConfiguredTaxRate();
  return view.enabled ? view.ratePercent / 100 : 0;
}

/**
 * Batch T99: whether the taxable base includes shipping. Only a
 * saved setting can turn this on — the env-default world (and
 * every pre-T99 row, whose column defaults to false) taxes the
 * subtotal alone.
 */
export async function getTaxShippingApplies(): Promise<boolean> {
  const view = await getTaxSetting();
  return view.source === 'setting' && view.taxShipping;
}

export function validateTaxSettingInput(input: {
  enabled?: unknown;
  ratePercent?: unknown;
  taxShipping?: unknown;
}): { enabled: boolean; ratePercent: number; taxShipping: boolean | undefined } {
  if (typeof input.enabled !== 'boolean') {
    throw new ValidationError('enabled must be a boolean');
  }
  const rate = input.ratePercent;
  if (typeof rate !== 'number' || !Number.isFinite(rate)) {
    throw new ValidationError('ratePercent must be a number (a percentage between 0 and 100)');
  }
  if (rate < 0 || rate > 100) {
    throw new ValidationError('ratePercent must be between 0 and 100');
  }
  if (Math.round(rate * 100) / 100 !== rate) {
    throw new ValidationError('ratePercent may have at most 2 decimal places');
  }
  // Batch T99: the shipping switch is optional in the input —
  // when present it must be a boolean; when omitted, the update
  // preserves the saved value (see updateTaxSetting).
  if (input.taxShipping !== undefined && typeof input.taxShipping !== 'boolean') {
    throw new ValidationError('taxShipping must be a boolean');
  }
  return { enabled: input.enabled, ratePercent: rate, taxShipping: input.taxShipping };
}

export async function updateTaxSetting(
  actorUserId: string,
  input: { enabled?: unknown; ratePercent?: unknown; taxShipping?: unknown },
): Promise<TaxSettingView> {
  const next = validateTaxSettingInput(input);
  const before = await getTaxSetting();
  const taxShipping = next.taxShipping ?? before.taxShipping;
  // The save and its audit row commit together: a failed audit insert rolls the
  // saved setting back.
  let row: { enabled: boolean; ratePercent: unknown; taxShipping: boolean | null };
  try {
    row = await prisma.$transaction(async (tx) => {
      const saved = await tx.taxSetting.upsert({
        where: { id: 'singleton' },
        create: { id: 'singleton', enabled: next.enabled, ratePercent: next.ratePercent, taxShipping, updatedBy: actorUserId },
        update: { enabled: next.enabled, ratePercent: next.ratePercent, taxShipping, updatedBy: actorUserId },
      });
      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: AuditAction.TAX_SETTING_CHANGED,
          resource: 'tax-setting:singleton',
          details: {
            old: { enabled: before.enabled, ratePercent: before.ratePercent, taxShipping: before.taxShipping, source: before.source },
            new: { enabled: next.enabled, ratePercent: next.ratePercent, taxShipping },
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
  cache = {
    view: { enabled: row.enabled, ratePercent: Number(row.ratePercent), taxShipping: row.taxShipping ?? taxShipping, source: 'setting' },
    at: Date.now(),
  };
  return cache.view;
}

/** Test hook: drop the in-process cache. */
export function clearTaxSettingCache(): void {
  cache = null;
}
