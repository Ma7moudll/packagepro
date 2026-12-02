import { createHmac, timingSafeEqual } from 'node:crypto';
import { prisma } from '../../lib/prisma';
import { isDesignOwner } from '../../middleware/auth.middleware';
import { lookupJwtSecret } from '../auth/services/jwt-secrets';

/**
 * Access rules for locally stored files (S3 not configured).
 * Keys are written by fileUploadService.uploadFile as <folder>/<id>/<uuid>.<ext>.
 * The first segment picks the rule from the file policy table. A folder this
 * file does not know is ADMIN only (fail closed).
 */
export type FileActor = { userId: string; role: string };

const FILE_KEY = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9._-]+)+$/;

export function isWellFormedKey(key: string): boolean {
  return FILE_KEY.test(key) && !key.split('/').some((s) => s === '.' || s === '..');
}

export async function canReadFileKey(actor: FileActor, key: string): Promise<boolean> {
  if (!isWellFormedKey(key)) return false;
  if (actor.role === 'ADMIN') return true;
  const [folder, id] = key.split('/');
  switch (folder) {
    // Customer design files: the design's owner (and admin). Vendors never read these.
    case 'designs':
      return isDesignOwner(actor.userId, id);
    // Approval snapshots and proofs: the order's owner (and admin). A vendor may read
    // exactly the print file and dieline attached to one of ITS purchase orders,
    // never the proof or any other snapshot file.
    case 'approval-snapshots': {
      const a = await prisma.approvalRequest.findUnique({ where: { id }, select: { order: { select: { customer: { select: { userId: true } } } } } });
      if (!a) return false;
      if (a.order.customer.userId === actor.userId) return true;
      const url = `/api/files/${key}`;
      const po = await prisma.purchaseOrder.findFirst({
        where: { vendor: { userId: actor.userId }, OR: [{ printFileUrl: url }, { dielineFileUrl: url }] },
        select: { id: true },
      });
      return !!po;
    }
    // PO files: the PO's vendor, and the customer who owns the order.
    case 'purchase-orders': {
      const po = await prisma.purchaseOrder.findUnique({ where: { id }, select: { vendor: { select: { userId: true } }, order: { select: { customer: { select: { userId: true } } } } } });
      return !!po && (po.vendor.userId === actor.userId || po.order.customer.userId === actor.userId);
    }
    // Vendor sample files: the sample's vendor and the order's owner.
    case 'samples': {
      const p = await prisma.production.findUnique({
        where: { id },
        select: { vendor: { select: { userId: true } }, purchaseOrder: { select: { order: { select: { customer: { select: { userId: true } } } } } } },
      });
      if (!p) return false;
      return p.vendor.userId === actor.userId || p.purchaseOrder.order.customer.userId === actor.userId;
    }
    // Any other folder (shipment labels, settlement receipts, review photos are not
    // stored through this service today): admin only until a rule is written.
    default:
      return false;
  }
}

// Short-lived signed links for <img src> / <a href>, which cannot send a Bearer header.
// Minted only after canReadFileKey passed; the signature covers key + expiry.
const SIGN_TTL_SECONDS = 300;
// No public fallback outside local development and tests: without JWT_SECRET, links cannot be signed or accepted.
// The signing key derives from the same JWT secret resolution as the auth service
// (T177): the environment first, the labelled test/development fallbacks only in
// those modes, and no key at all in any other mode.
const secret = (): string | null => {
  const resolved = lookupJwtSecret('JWT_SECRET');
  return resolved ? `file-url:${resolved}` : null;
};
const mac = (key: string, exp: number): string => {
  const s = secret();
  if (!s) throw new Error('File signing secret is not configured');
  return createHmac('sha256', s).update(`${key}\n${exp}`).digest('hex');
};

export function signFileUrl(key: string, now = Date.now()): { url: string; expiresAt: number } {
  const exp = Math.floor(now / 1000) + SIGN_TTL_SECONDS;
  return { url: `/api/files/${key}?exp=${exp}&sig=${mac(key, exp)}`, expiresAt: exp };
}

export function verifySignedFile(key: string, exp: unknown, sig: unknown, now = Date.now()): boolean {
  if (typeof exp !== 'string' || typeof sig !== 'string' || !/^\d+$/.test(exp) || !secret()) return false;
  const e = Number(exp);
  if (e < Math.floor(now / 1000) || e > Math.floor(now / 1000) + SIGN_TTL_SECONDS + 5) return false;
  const want = Buffer.from(mac(key, e));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}
