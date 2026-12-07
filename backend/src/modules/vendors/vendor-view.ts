import { projectPOForVendor } from '../purchase-orders/po-vendor-view';

/**
 * Portal view of the signed-in supplier's own profile. This is exactly
 * the field set GET /vendors/me has always hand-listed: the profile
 * fields the supplier manages plus its public quality metrics. Never:
 * the internal classification, internal status, monthly capacity,
 * the linked user id, geo coordinates, or the row's updatedAt.
 */
export function projectVendorProfileForPortal(
  vendor: Record<string, any>
): Record<string, any> {
  return {
    id: vendor.id,
    companyName: vendor.companyName,
    taxId: vendor.taxId,
    address: vendor.address,
    city: vendor.city,
    country: vendor.country,
    postalCode: vendor.postalCode,
    phone: vendor.phone,
    email: vendor.email,
    isActive: vendor.isActive,
    qualityRating: vendor.qualityRating,
    averageLeadTime: vendor.averageLeadTime,
    minOrderQuantity: vendor.minOrderQuantity,
    createdAt: vendor.createdAt,
  };
}

/**
 * Portal view of a handshake. The field set is the one the portal
 * already selects when it embeds a handshake in the vendor orders
 * list: id, status, expiresAt, acceptedAt, rejectedAt,
 * rejectionReason. Never: the reminder bookkeeping timestamps.
 * When the row carries its purchase order, the PO is projected with
 * the established PO projection.
 */
export function projectHandshakeForVendor(
  handshake: Record<string, any>
): Record<string, any> {
  const projected: Record<string, any> = {
    id: handshake.id,
    status: handshake.status,
    expiresAt: handshake.expiresAt,
    acceptedAt: handshake.acceptedAt,
    rejectedAt: handshake.rejectedAt,
    rejectionReason: handshake.rejectionReason,
  };
  if (handshake.purchaseOrder) {
    projected.purchaseOrder = projectPOForVendor(handshake.purchaseOrder);
  }
  return projected;
}
