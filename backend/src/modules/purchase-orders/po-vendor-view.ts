/**
 * Vendor view of a purchase order. The vendor's own PO, cost and PO files stay.
 * The embedded order is an allowlist: shipping recipient name/address/phone and item
 * specifications without prices or config snapshots. Never: customer subtotal/tax/total/shipping cost,
 * customer or shipping email, the customer's design files and proofs, order metadata, other vendors'
 * purchase orders.
 */
export function projectPOForVendor(po: Record<string, any>): Record<string, any> {
  const order = po.order ?? {};
  const { email: _e, ...addressWithoutEmail } = (order.shippingAddress ?? {}) as Record<string, any>;
  return {
    ...po,
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      currency: order.currency ?? null,
      shippingName: order.shippingName,
      shippingPhone: order.shippingPhone,
      shippingAddress: addressWithoutEmail,
      items: (order.items ?? []).map((i: any) => ({
        id: i.id,
        productType: i.productType,
        quantity: i.quantity,
        dimensions: i.dimensions,
        material: i.material ?? null,
        color: i.color ?? null,
        finish: i.finish ?? null,
        sku: i.sku ?? null,
      })),
    },
  };
}

