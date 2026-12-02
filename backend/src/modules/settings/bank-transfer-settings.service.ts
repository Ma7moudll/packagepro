import { prisma } from '../../lib/prisma';
import { ValidationError } from '../../utils/errors';
import { AuditAction } from '../../types';

/**
 * Batch T98 — the bank-transfer account details, editable
 * from the admin page: nothing is hardcoded; no account number,
 * IBAN or holder name exists anywhere in the source. The
 * text lives in the BankTransferSetting singleton row,
 * and until an admin saves one, the pre-T98 source — the
 * BANK_TRANSFER_ACCOUNT_DETAILS env text — stays as the
 * fallback. When neither exists, the effective details
 * are null and the bank-transfer provider is unavailable
 * (its assert refuses checkout with a coded error the
 * frontend maps to a clear bilingual message — never a
 * placeholder text).
 *
 * ONE READ PATH: the provider's availability check and
 * the instructions snapshot written at payment creation
 * both read getEffectiveBankTransferDetails(), so what
 * the customer is told to pay into is exactly the value
 * whose presence made checkout available.
 */

export interface BankTransferSettingView {
  /** The admin-saved text, or null when no value is saved. */
  savedDetails: string | null;
  /** saved ?? env ?? null — the text a new payment would carry. */
  effectiveDetails: string | null;
  /** Where the effective text comes from right now. */
  source: 'setting' | 'env' | 'none';
}

const BANK_TRANSFER_ENV = 'BANK_TRANSFER_ACCOUNT_DETAILS';
export const BANK_TRANSFER_DETAILS_MAX_LENGTH = 2000;

// Per-process cache, 30 s. It is cleared only by the instance that handles the
// admin save, so with several backend instances another instance can keep serving
// the previous text for up to 30 s after a change. Acceptable for payment
// instructions that change rarely; the payment snapshot is read at payment creation.
const CACHE_TTL_MS = 30_000;
let cache: { view: BankTransferSettingView; at: number } | null = null;

function nonEmpty(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed ? trimmed : null;
}

export async function getBankTransferSetting(): Promise<BankTransferSettingView> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.view;
  let row: { details: string | null } | null;
  try {
    row = await prisma.bankTransferSetting.findUnique({ where: { id: 'singleton' } });
  } catch (error) {
    // Deploy-order safety (as the tax setting): code before its migration
    // (Prisma P2021, table missing) falls back to the env text. Other errors propagate.
    if ((error as { code?: string } | null)?.code !== 'P2021') throw error;
    console.warn('bank_transfer_settings table is missing; apply migrations. Using the env text.');
    row = null;
  }
  const savedDetails = nonEmpty(row?.details);
  const envDetails = nonEmpty(process.env[BANK_TRANSFER_ENV]);
  const view: BankTransferSettingView = {
    savedDetails,
    effectiveDetails: savedDetails ?? envDetails,
    source: savedDetails ? 'setting' : envDetails ? 'env' : 'none',
  };
  cache = { view, at: Date.now() };
  return view;
}

/** The details a new bank-transfer payment must carry, or null when unavailable. */
export async function getEffectiveBankTransferDetails(): Promise<string | null> {
  return (await getBankTransferSetting()).effectiveDetails;
}

export function validateBankTransferDetailsInput(input: {
  details?: unknown;
}): { details: string | null } {
  const raw = input.details;
  if (raw === undefined || raw === null) return { details: null };
  if (typeof raw !== 'string') {
    throw new ValidationError('details must be a string');
  }
  if (raw.length > BANK_TRANSFER_DETAILS_MAX_LENGTH) {
    throw new ValidationError(
      `details may be at most ${BANK_TRANSFER_DETAILS_MAX_LENGTH} characters`,
    );
  }
  return { details: nonEmpty(raw) };
}

export async function updateBankTransferDetails(
  actorUserId: string,
  input: { details?: unknown },
): Promise<BankTransferSettingView> {
  const next = validateBankTransferDetailsInput(input);
  const before = await getBankTransferSetting();
  // The save and its audit row commit together: if the audit insert fails, the
  // saved text rolls back (nothing changes without a record of who changed it).
  // The audit row holds who, and the old/new text (customer-facing payment
  // instructions, not a secret).
  try {
    await prisma.$transaction(async (tx) => {
      await tx.bankTransferSetting.upsert({
        where: { id: 'singleton' },
        create: { id: 'singleton', details: next.details, updatedBy: actorUserId },
        update: { details: next.details, updatedBy: actorUserId },
      });
      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: AuditAction.BANK_TRANSFER_DETAILS_CHANGED,
          resource: 'bank-transfer-setting:singleton',
          details: {
            old: { details: before.savedDetails, source: before.source },
            new: { details: next.details },
          } as any,
          ipAddress: 'unknown',
          userAgent: 'unknown',
          success: true,
        },
      });
    });
  } finally {
    cache = null;
  }
  const view = await getBankTransferSetting();
  return view;
}

/** Test hook: drop the in-process cache. */
export function clearBankTransferSettingCache(): void {
  cache = null;
}
