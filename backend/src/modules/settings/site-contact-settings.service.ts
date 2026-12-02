import { prisma } from '../../lib/prisma';
import { ValidationError } from '../../utils/errors';
import { AuditAction } from '../../types';

/**
 * Batch T101 — the footer contact block (phone, email,
 * address), editable from the admin page: no real phone,
 * address or email is hardcoded anywhere; the values live in the
 * SiteContactSetting singleton row, entered by the
 * business in the admin page. While a field is unsaved
 * it stays null here, and the FOOTER falls back per field
 * to its current placeholder block (footer-strings.ts) —
 * so an empty setting renders exactly today's footer.
 * Unlike the bank-transfer details there is no env
 * fallback: no contact env vars exist, and inventing one
 * would put real-looking data in configuration instead
 * of the admin page where the decision puts it.
 *
 * The address is bilingual (addressEn / addressAr) — the
 * settings pattern carries two text columns, and the
 * footer prefers the Arabic address on Arabic pages.
 *
 * Update semantics (mirroring T99's omitted-field rule):
 * a field ABSENT from the patch keeps its saved value; a
 * field present but empty after trimming clears to null
 * (back to the placeholder). Validation is format only —
 * the values themselves are the business's to enter.
 */

export interface SiteContact {
  phone: string | null;
  email: string | null;
  addressEn: string | null;
  addressAr: string | null;
}

export interface SiteContactSettingView {
  saved: SiteContact;
}

export const PHONE_MIN_LENGTH = 5;
export const PHONE_MAX_LENGTH = 32;
export const EMAIL_MAX_LENGTH = 254;
export const ADDRESS_MAX_LENGTH = 300;
const PHONE_CHARS = /^[0-9+().\-\s]+$/;
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CACHE_TTL_MS = 30_000;
let cache: { view: SiteContactSettingView; at: number } | null = null;

function nonEmpty(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed ? trimmed : null;
}

export async function getSiteContactSetting(): Promise<SiteContactSettingView> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.view;
  let row: { phone: string | null; email: string | null; addressEn: string | null; addressAr: string | null } | null;
  try {
    row = await prisma.siteContactSetting.findUnique({ where: { id: 'singleton' } });
  } catch (error) {
    // Deploy-order safety (as the tax and bank settings): code before its migration
    // (Prisma P2021, table missing) shows no saved contact instead of failing the public footer.
    if ((error as { code?: string } | null)?.code !== 'P2021') throw error;
    console.warn('site_contact_settings table is missing; apply migrations. Showing no saved contact.');
    row = null;
  }
  const view: SiteContactSettingView = {
    saved: {
      phone: nonEmpty(row?.phone),
      email: nonEmpty(row?.email),
      addressEn: nonEmpty(row?.addressEn),
      addressAr: nonEmpty(row?.addressAr),
    },
  };
  cache = { view, at: Date.now() };
  return view;
}

function validateField(name: keyof SiteContact, raw: unknown): string | null {
  if (typeof raw !== 'string') {
    throw new ValidationError(`${name} must be a string`);
  }
  const value = nonEmpty(raw);
  if (value === null) return null;
  if (name === 'phone') {
    if (value.length < PHONE_MIN_LENGTH || value.length > PHONE_MAX_LENGTH || !PHONE_CHARS.test(value)) {
      throw new ValidationError(
        `phone must be ${PHONE_MIN_LENGTH}–${PHONE_MAX_LENGTH} characters of digits, spaces and + ( ) - .`,
      );
    }
  }
  if (name === 'email') {
    if (value.length > EMAIL_MAX_LENGTH || !EMAIL_SHAPE.test(value)) {
      throw new ValidationError('email must be a valid email address');
    }
  }
  if (name === 'addressEn' || name === 'addressAr') {
    if (value.length > ADDRESS_MAX_LENGTH) {
      throw new ValidationError(`${name} may be at most ${ADDRESS_MAX_LENGTH} characters`);
    }
  }
  return value;
}

export function validateSiteContactInput(
  input: Partial<Record<keyof SiteContact, unknown>>,
  current: SiteContact,
): SiteContact {
  const next: SiteContact = { ...current };
  for (const name of ['phone', 'email', 'addressEn', 'addressAr'] as const) {
    if (input[name] !== undefined) {
      next[name] = validateField(name, input[name]);
    }
  }
  return next;
}

export async function updateSiteContactSetting(
  actorUserId: string,
  input: Partial<Record<keyof SiteContact, unknown>>,
): Promise<SiteContactSettingView> {
  const before = await getSiteContactSetting();
  const next = validateSiteContactInput(input, before.saved);
  // The save and its audit row commit together; a failed audit insert rolls the save back.
  try {
    await prisma.$transaction(async (tx) => {
      await tx.siteContactSetting.upsert({
        where: { id: 'singleton' },
        create: { id: 'singleton', ...next, updatedBy: actorUserId },
        update: { ...next, updatedBy: actorUserId },
      });
      await tx.auditLog.create({
        data: {
          userId: actorUserId,
          action: AuditAction.SITE_CONTACT_CHANGED,
          resource: 'site-contact-setting:singleton',
          details: { old: before.saved, new: next } as any,
          ipAddress: 'unknown',
          userAgent: 'unknown',
          success: true,
        },
      });
    });
  } finally {
    cache = null;
  }
  const view = await getSiteContactSetting();
  return view;
}

/** Test hook: drop the in-process cache. */
export function clearSiteContactSettingCache(): void {
  cache = null;
}
