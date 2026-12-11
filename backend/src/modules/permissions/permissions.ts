// R20-A — fixed permission definitions. Permissions exist only here, in
// code; they cannot be created or edited through any administrative path.
export const PERMISSIONS = [
  'settlements.beneficiary_reference.write',
  'settlements.beneficiary_reference.approve',
  'settlements.payout.execute',
  'settlements.reconciliation.review',
  'security.permissions.manage',
  'security.audit.read',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export function isKnownPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}
