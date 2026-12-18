/**
 * Public projection guard for admin-editable JSON blobs (editorDefaults and
 * friends). The top-level response fields are allowlisted by the caller;
 * any blob passed through to a customer surface is additionally scrubbed
 * recursively so internal pricing data can never ride along inside nested
 * objects or arrays, whatever key spelling an admin used.
 *
 * Keys are normalized (lowercase, non-alphanumerics stripped) before
 * matching, so supplierCost / supplier_cost / Supplier-Cost are one key.
 * The stored data is never modified — this only shapes the response.
 * Admin surfaces do not use this projection and keep the full record.
 */
const SENSITIVE_KEY_PARTS = [
  'suppliercost',
  'supplierprice',
  'platformmargin',
  'margin',
  'markup',
  'profit',
  'unitcost',
  'totalcost',
  'factorycost',
  'productioncost',
  'internalcost',
  'internalprice',
  'wholesale',
  'purchaseprice',
  'buyprice',
  'vendorprice',
  'vendorcost',
  'costprice',
  'basecost',
  'pricedelta',
  'ratecard',
] as const;

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (normalized === 'cost' || normalized === 'internal') return true;
  return SENSITIVE_KEY_PARTS.some((part) => normalized.includes(part));
}

/** Deep-copy `value`, dropping every sensitive key at any depth. */
export function sanitizePublicEditorData<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizePublicEditorData(item)) as T;
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (isSensitiveKey(key)) continue;
      out[key] = sanitizePublicEditorData(entry);
    }
    return out as T;
  }
  return value;
}
