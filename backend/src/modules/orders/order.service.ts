import {validateCustomerOrderQuery} from './customer-order-query';
import {approvalContentHash} from './approval-snapshot';
import { assertSpecificationPriced } from "../../utils/production-specification";
import { prisma } from '../../lib/prisma';
import {
  AuthorizationError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../utils/errors';
import { OrderStatus } from '../../types';
import { pricingService } from '../../services/pricing-engine/pricing.service';
import { groupShippingByProductType } from '../../services/pricing-engine/calculations';
import { notificationService } from '../notifications/notifications.service';
import {
  assertAllowedOrderStatusTransition,
  assertShipmentNotBlockedByCancelledPO,
} from './order-status-transitions';
import { createHash, randomUUID } from 'crypto';
import {
  attemptNotification,
  type DeliveryColumns,
  type NotificationStatus,
} from '../notifications/notification-delivery';
import { ERROR_REASONS } from '../../utils/error-reasons';
import { AuditAction } from '../../types';

const ORDER_NOTIFICATION_COLS: DeliveryColumns = {
  state: 'createdNotificationState',
  failureCode: 'createdNotificationFailureCode',
  attempts: 'createdNotificationAttempts',
  lastAttemptAt: 'createdNotificationLastAttemptAt',
  sentAt: 'createdNotificationSentAt',
};

// Phase E-2 (E2-DEC-01): dedicated delivery state for the
// delivered/completed in-app notifications.
const STATUS_NOTIFICATION_COLS: Record<'delivered' | 'completed', DeliveryColumns> = {
  delivered: {
    state: 'deliveredNotificationState',
    failureCode: 'deliveredNotificationFailureCode',
    attempts: 'deliveredNotificationAttempts',
    lastAttemptAt: 'deliveredNotificationLastAttemptAt',
    sentAt: 'deliveredNotificationSentAt',
  },
  completed: {
    state: 'completedNotificationState',
    failureCode: 'completedNotificationFailureCode',
    attempts: 'completedNotificationAttempts',
    lastAttemptAt: 'completedNotificationLastAttemptAt',
    sentAt: 'completedNotificationSentAt',
  },
};

/** Canonical JSON (sorted keys) so property order never changes the fingerprint. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export function orderRequestFingerprint(data: CreateOrderData): string {
  const { customerId: _customerId, ...logical } = data as CreateOrderData & Record<string, unknown>;
  return createHash('sha256').update(canonicalJson(logical)).digest('hex');
}
import { computeOrderPaymentFigures } from '../payments/order-payment.service';

const round2 = (value: number): number => Math.round(value * 100) / 100;
const ORDER_PRICING_CONTRACT = 'tax-exclusive-v1';

/**
 * Map Prisma Payment.status → shared PaymentStatus union the FE renders.
 * 'captured' (confirmed payment capture) is surfaced as 'succeeded'
 * so the invoice/billing gates (`isPaid`) work against the real API.
 */
const PAYMENT_STATUS_MAP: Record<string, string> = {
  pending: 'pending',
  captured: 'succeeded',
  failed: 'failed',
  refunded: 'refunded',
};

/**
 * Normalize a raw Prisma Order into the shared Order contract consumed by
 * the customer portal. Prisma Order has no paymentStatus/paymentMethod/
 * shipping/trackingNumber columns. New-order currency is persisted; older
 * currency values fall back to the payment or legacy EGP projection over
 * the payment + shipment relations. Decimals serialize to strings via
 * JSON, which the FE projection helpers coerce back to numbers.
 */
export type OrderAudience = 'owner' | 'admin' | 'restricted';

export function serializeOrder<T extends Record<string, any>>(
  order: T,
  // Who reads the result. Anything but the order's owner or an admin
  // (for example a vendor reading through a purchase order) is
  // 'restricted', the default, so a caller that forgets to say gets
  // the safe projection.
  audience: OrderAudience = 'restricted'
): T {
  const rawPaymentStatus = order.payment?.status as string | undefined;
  // Batch T75: a manual bank-transfer payment (T73) is identified
  // by its metadata marker. Its public projection — reference and
  // instructions — is exposed to the order's readers (the customer
  // portal enforces the holder check in getOrder) so the order
  // page can show the transfer instructions; the method stops
  // being hardcoded to Stripe for such orders.
  const paymentMetadata = (order.payment?.metadata ?? {}) as {
    provider?: string;
    providerRef?: string;
    instructions?: string;
  };
  const isManualPayment = paymentMetadata.provider === 'bank_transfer';
  const canSeeTransferDetails = audience === 'owner' || audience === 'admin';
  // The raw payment row carries the same reference and instructions in
  // its metadata, so a restricted reader gets the row without them.
  const payment =
    order.payment && isManualPayment && !canSeeTransferDetails
      ? { ...order.payment, metadata: { provider: paymentMetadata.provider } }
      : order.payment;
  // Mission Stage 4: the raw purchase-order rows carry the
  // vendor's cost (and the vendor row), and settlement rows carry
  // vendor payout amounts. Neither may reach a non-admin reader:
  // before this stage the spread below passed both through to the
  // customer verbatim. Non-admin audiences get the tracking
  // allowlist (id / poNumber / status / productType); settlements
  // are admin-only data and are dropped. ADMIN keeps the raw
  // rows, as the admin console consumes them.
  const projectPOForCustomer = (po: any) =>
    po == null
      ? po
      : {
          id: po.id,
          poNumber: po.poNumber,
          status: po.status,
          productType: po.productType ?? null,
        };
  const purchaseOrders =
    audience === 'admin'
      ? order.purchaseOrders
      : Array.isArray(order.purchaseOrders)
        ? order.purchaseOrders.map(projectPOForCustomer)
        : order.purchaseOrders;
  return {
    ...order,
    payment,
    purchaseOrders,
    settlements: audience === 'admin' ? order.settlements : undefined,
    currentApprovalRequest: (()=>{
      const r=order.approvalRequests?.[0];
      return r ? {id:r.id,status:r.status,contentHash:r.contentHash,proofFileId:r.proofFileId,proofUrl:r.proofUrl,expiresAt:r.expiresAt,deliveryState:r.deliveryState,current:!!order.design&&approvalContentHash(order.design)===r.contentHash} : null;
    })(),
    approvalRequests: undefined,
    paymentStatus: rawPaymentStatus
      ? (PAYMENT_STATUS_MAP[rawPaymentStatus] ?? rawPaymentStatus)
      : 'pending',
    paymentMethod: isManualPayment ? 'bank_transfer' : 'stripe',
    // T112b: named state the UI codes against. Manual payments only.
    paymentState: isManualPayment
      ? ({ pending: 'PENDING_BANK_TRANSFER', captured: 'PAID', refunded: 'REFUNDED', failed: 'FAILED' } as Record<string, string>)[rawPaymentStatus ?? 'pending'] ?? 'PENDING_BANK_TRANSFER'
      : null,
    manualPayment: isManualPayment && canSeeTransferDetails
      ? {
          reference: paymentMetadata.providerRef ?? null,
          instructions: paymentMetadata.instructions ?? null,
          status: rawPaymentStatus ?? 'pending',
        }
      : null,
    currency: order.currency || order.payment?.currency || 'EGP',
    currencyKnown: Boolean(order.currency || order.payment?.currency),
    shipping: order.shippingCost ?? 0,
    trackingNumber:
      order.shipment?.dhlTrackingNumber ??
      order.shipment?.trackingNumber ??
      null,
    // 4a bridge: keep the legacy singular `purchaseOrder` on the wire (the
    // admin console and portal mappers still read it). It is now the FIRST
    // PO of the order; consumers move to `purchaseOrders[]` over time.
    // Mission Stage 4: for non-admin audiences it is the projected
    // (cost-free) first PO, matching `purchaseOrders` above.
    purchaseOrder: Array.isArray(purchaseOrders)
      ? (purchaseOrders[0] ?? null)
      : audience === 'admin'
        ? (order.purchaseOrder ?? null)
        : projectPOForCustomer(order.purchaseOrder ?? null),
    // 4c: per-group shipping split persisted at order creation (metadata).
    shippingBreakdown:
      ((order.metadata as any)?.shippingBreakdown as any) ?? null,
    // Phase D (DEC-5/D-2): typed notification status beside the
    // committed result; raw delivery columns stay internal.
    notification:
      typeof order.createdNotificationState === 'string'
        ? {
            state: order.createdNotificationState,
            ...(order.createdNotificationState === 'failed'
              ? { failureCode: order.createdNotificationFailureCode ?? 'DELIVERY_FAILED' }
              : {}),
          }
        : undefined,
    createdNotificationState: undefined,
    createdNotificationFailureCode: undefined,
    createdNotificationAttempts: undefined,
    createdNotificationLastAttemptAt: undefined,
    createdNotificationSentAt: undefined,
    deliveredNotificationState: undefined,
    deliveredNotificationFailureCode: undefined,
    deliveredNotificationAttempts: undefined,
    deliveredNotificationLastAttemptAt: undefined,
    deliveredNotificationSentAt: undefined,
    completedNotificationState: undefined,
    completedNotificationFailureCode: undefined,
    completedNotificationAttempts: undefined,
    completedNotificationLastAttemptAt: undefined,
    completedNotificationSentAt: undefined,
  };
}

/**
 * Vendor projection. A vendor reading an order through
 * a purchase order gets an ALLOWLIST, not the order minus a few fields: shipping recipient name, address and
 * phone; the vendor's OWN purchase orders (own cost and own PO files); item specifications without prices.
 * Never: customer subtotal/tax/total/shipping cost, customer account email, shipping email, item config
 * snapshots, payment, settlements, reviews, other vendors' purchase orders, customer design files or
 * proofs, order metadata.
 */
export function serializeOrderForVendor(order: Record<string, any>, vendorUserId: string): Record<string, any> {
  const own = (Array.isArray(order.purchaseOrders) ? order.purchaseOrders : []).filter(
    (po: any) => po?.vendor?.userId === vendorUserId
  );
  const ownPOs = own.map((po: any) => ({
    id: po.id,
    vendorId: po.vendorId ?? null,
    poNumber: po.poNumber,
    status: po.status,
    productType: po.productType ?? null,
    vendorCost: po.vendorCost,
    currency: po.currency,
    poDocumentUrl: po.poDocumentUrl ?? null,
    printFileUrl: po.printFileUrl ?? null,
    dielineFileUrl: po.dielineFileUrl ?? null,
    specsFileUrl: po.specsFileUrl ?? null,
    requestedDeliveryDate: po.requestedDeliveryDate ?? null,
    confirmedAt: po.confirmedAt ?? null,
  }));
  const { email: _addressEmail, ...addressWithoutEmail } = (order.shippingAddress ?? {}) as Record<string, any>;
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    currency: order.currency ?? null,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    approvedAt: order.approvedAt ?? null,
    shippedAt: order.shippedAt ?? null,
    deliveredAt: order.deliveredAt ?? null,
    completedAt: order.completedAt ?? null,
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
    purchaseOrders: ownPOs,
    purchaseOrder: ownPOs[0] ?? null,
    trackingNumber: order.shipment?.dhlTrackingNumber ?? order.shipment?.trackingNumber ?? null,
  };
}

export interface CreateOrderData {
  customerId: string;
  items: Array<{
    productType: 'box' | 'bag' | 'label';
    quantity: number;
    dimensions: {
      length: number;
      width: number;
      height?: number;
      unit: 'cm' | 'mm' | 'inch';
    };
    materialCode?: string;
    color?: string;
    finish?: string;
    // M7: Catalog traceability
    productId?: string;
    variantId?: string;
    sku?: string;
    config?: Record<string, unknown>;
    designId?: string;
    templateId?: string;
    sessionId?: string;
  }>;
  shippingAddress: {
    name: string;
    phone: string;
    email?: string;
    street: string;
    city: string;
    state?: string;
    postalCode: string;
    country: string;
  };
  notes?: string;
  designSessionId?: string;
  /** T116: UI language at checkout ('en' | 'ar'); stored in order metadata, no migration. */
  language?: 'en' | 'ar';
}

export class OrderService {
  /**
   * Generate unique order number
   */
  private generateOrderNumber(): string {
    const date = new Date();
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const random = randomUUID().substring(0, 8).toUpperCase().replace(/-/g, '');
    return `PP-${year}${month}${day}-${random}`;
  }

  /**
   * Create a new order
   */
  /**
   * Phase D (DEC-5 + DEC-6): order creation with notification
   * delivery safety and optional POST /orders idempotency.
   * The business transaction commits first; the order-created
   * notification then attempts under its persisted delivery
   * state and can never falsely fail the committed order.
   * With an idempotency key, the key record and the order are
   * written in one transaction under a unique (customer, key)
   * constraint: replay returns the original order, a different
   * logical payload under the same key is a deterministic 409,
   * and concurrent identical requests create exactly one order.
   * Without a key, legacy behaviour is preserved.
   */
  async createOrder(
    data: CreateOrderData,
    options: {
      db?: import('@prisma/client').Prisma.TransactionClient;
      notify?: boolean;
      idempotencyKey?: string;
    } = {},
  ): Promise<any> {
    const key = options.idempotencyKey?.trim();
    if (key && !options.db) {
      if (key.length > 200) throw new ValidationError('Idempotency-Key is too long');
      const fingerprint = orderRequestFingerprint(data);
      let created: any;
      try {
        created = await prisma.$transaction(async (tx) => {
          const order = await this.createOrderRecord(data, { db: tx });
          await tx.orderIdempotencyKey.create({
            data: { customerId: data.customerId, key, fingerprint, orderId: order.id },
          });
          return order;
        });
      } catch (error) {
        if ((error as { code?: string }).code !== 'P2002') throw error;
        const existing = await prisma.orderIdempotencyKey.findUnique({
          where: { customerId_key: { customerId: data.customerId, key } },
        });
        if (!existing) throw error;
        if (existing.fingerprint !== fingerprint) {
          throw new ConflictError(
            'Idempotency-Key was already used with a different order request',
            ERROR_REASONS.IDEMPOTENCY_KEY_CONFLICT,
          );
        }
        const order = await prisma.order.findUnique({
          where: { id: existing.orderId },
          include: { items: true, customer: { include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } } } },
        });
        if (!order) throw error;
        return serializeOrder(order, 'owner');
      }
      return this.finishCreateOrder(created, options.notify);
    }
    const order = await this.createOrderRecord(data, { db: options.db });
    if (options.db) {
      // Caller-owned transaction (checkout): notification is the
      // caller's post-commit concern, exactly as before Phase D.
      return serializeOrder(order, 'owner');
    }
    return this.finishCreateOrder(order, options.notify);
  }

  private async finishCreateOrder(order: any, notify?: boolean): Promise<any> {
    if (notify !== false && order.customer?.user?.id) {
      const notification = await this.attemptOrderCreatedNotification(order);
      return { ...serializeOrder(order, 'owner'), notification };
    }
    return serializeOrder(order, 'owner');
  }

  private async attemptOrderCreatedNotification(order: any): Promise<NotificationStatus> {
    return attemptNotification(prisma.order, order.id, ORDER_NOTIFICATION_COLS, async () => {
      await notificationService.createIfUnseen(
        order.customer.user.id,
        { entityType: 'order', entityId: order.id },
        {
          type: 'order_created',
          title: `Order ${order.orderNumber} created`,
          message: `Your order ${order.orderNumber} was received and is pending review.`,
          link: `/orders/${order.id}`,
        },
      );
    });
  }

  /**
   * Phase D (DEC-5): administrative resend of the order-created
   * notification. Admin-only, audited, claim-protected.
   */
  async resendOrderCreatedNotification(
    orderId: string,
    actor: { userId: string; role: string },
  ): Promise<any> {
    if (!actor || actor.role !== 'ADMIN') {
      throw new AuthorizationError('Only admins can resend order notifications');
    }
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true, customer: { include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } } } },
    });
    if (!order) throw new NotFoundError('Order');
    const notification = await this.attemptOrderCreatedNotification(order);
    await prisma.auditLog.create({
      data: {
        userId: actor.userId,
        action: AuditAction.NOTIFICATION_RESENT,
        resource: `order:${order.id}`,
        details: { notification: 'order_created', state: notification.state, ...(notification.failureCode ? { failureCode: notification.failureCode } : {}) } as any,
        ipAddress: 'unknown',
        userAgent: 'unknown',
        success: true,
      },
    });
    const fresh = await prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true, customer: { include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } } } },
    });
    return { ...serializeOrder(fresh ?? order, 'admin'), notification };
  }

  private async attemptStatusNotification(
    order: any,
    which: 'delivered' | 'completed',
  ): Promise<NotificationStatus> {
    const customerUserId = order.customer?.user?.id;
    return attemptNotification(prisma.order as any, order.id, STATUS_NOTIFICATION_COLS[which], async () => {
      if (!customerUserId) return;
      await notificationService.createIfUnseen(
        customerUserId,
        { entityType: 'order', entityId: order.id },
        which === 'delivered'
          ? {
              type: 'delivery_confirmed',
              title: `Order ${order.orderNumber} delivered`,
              message: `Your order ${order.orderNumber} has been delivered.`,
              link: `/orders/${order.id}`,
            }
          : {
              type: 'review_requested',
              title: `Share your feedback on ${order.orderNumber}`,
              message: `Your order ${order.orderNumber} is complete. We'd love your review.`,
              link: `/reviews`,
            },
      );
    });
  }

  /** Phase E-2 (E2-DEC-03): administrative status-notification resend. */
  async resendStatusNotification(
    orderId: string,
    which: 'delivered' | 'completed',
    actor: { userId: string; role: string },
  ): Promise<any> {
    if (!actor || actor.role !== 'ADMIN') {
      throw new AuthorizationError('Only admins can resend order notifications');
    }
    if (which !== 'delivered' && which !== 'completed') {
      throw new ValidationError('which must be delivered or completed');
    }
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true, customer: { include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } } } },
    });
    if (!order) throw new NotFoundError('Order');
    // E-2 caveat closure: resend only when the order actually
    // reached that state; refusal makes no provider call, no
    // delivery-state change, and no success audit.
    if (order.status !== which) {
      throw new ConflictError(
        `Order has not reached ${which}; status notification is not eligible for resend`,
      );
    }
    const notification = await this.attemptStatusNotification(order, which);
    await prisma.auditLog.create({
      data: {
        userId: actor.userId,
        action: AuditAction.NOTIFICATION_RESENT,
        resource: `order:${order.id}`,
        details: { notification: which, state: notification.state, ...(notification.failureCode ? { failureCode: notification.failureCode } : {}) } as any,
        ipAddress: 'unknown',
        userAgent: 'unknown',
        success: true,
      },
    });
    const fresh = await prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true, customer: { include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } } } },
    });
    return { ...serializeOrder(fresh ?? order, 'admin'), statusNotification: notification };
  }

  private async createOrderRecord(data: CreateOrderData, options: {db?: import('@prisma/client').Prisma.TransactionClient} = {}): Promise<any> {
    const db = options.db ?? prisma;
    // Validate customer exists
    const customer = await db.customer.findUnique({
      where: { id: data.customerId },
    });

    if (!customer) {
      throw new NotFoundError('Customer');
    }

    // Calculate pricing for each item through the authoritative
    // quoteCatalog Rate Card path exactly like the cart. Bare
    // productType lines have no approved price and are rejected:
    // their path is a separate RFQ, never an order.
    const orderItems = await Promise.all(
      data.items.map(async (item) => {
        // Check every design reference, including the order-level session.
        // An explicit item ID must not hide an unpriced order-level design.
        const references = [
          ...(item.designId ? [{id: item.designId}] : []),
          ...Array.from(new Set([item.sessionId, data.designSessionId].filter(Boolean))).map(sessionId => ({sessionId})),
        ];
        for (const where of references) {
          const design = await db.design.findUnique({where, select: {designData: true, productId: true, variantId: true}});
          if (!design) throw new NotFoundError('Design');
          assertSpecificationPriced(design.designData);
          // Resolve catalogue identity from the design server-side so a
          // design-backed line is priced (and guarded) as a catalogue
          // line, not rejected or estimated as a bare line.
          if (!item.productId && design.productId) item = { ...item, productId: design.productId };
          if (!item.variantId && design.variantId) item = { ...item, variantId: design.variantId };
        }
        // Same rule as the cart (T72): a catalogue productId is priced by the catalogue engine, with or without a variantId.
        // A variant-only line resolves its product server-side so the
        // Published guard in quoteCatalog cannot be bypassed.
        let orderProductId = item.productId;
        if (!orderProductId && item.variantId) {
          const variantRow = await db.productVariant.findUnique({ where: { id: item.variantId }, select: { productId: true } });
          if (!variantRow) throw new ValidationError('Unknown variant', undefined, ERROR_REASONS.VARIANT_UNAVAILABLE);
          orderProductId = variantRow.productId;
        }
        if (!orderProductId) {
          throw new ValidationError(
            'QUOTE_REQUIRED: This specification requires a quote request',
            undefined,
            ERROR_REASONS.QUOTE_REQUIRED
          );
        }
        const pricing = await pricingService.quoteCatalog({
          productId: orderProductId,
          variantId: item.variantId!,
          quantity: item.quantity,
          dimensions: item.dimensions,
          config: (item.config as Record<string, string>) ?? undefined,
        });

        // New-order line amounts exclude tax and shipping, like the cart.
        // The quote subtotal already includes its discounts and adjustments.
        const lineTotal = round2(pricing.breakdown.subtotal);

        return {
          productType: item.productType,
          quantity: item.quantity,
          dimensions: item.dimensions,
          material: item.materialCode,
          color: item.color,
          finish: item.finish,
          unitPrice: round2(lineTotal / item.quantity),
          totalPrice: lineTotal,
          tax: pricing.breakdown.tax,
          shippingEstimate: pricing.breakdown.shippingEstimate,
          pricing,
          // M7/M7-E: Catalog + design traceability passthrough
          productId: orderProductId,
          variantId: item.variantId,
          sku: item.sku,
          config: item.config,
          designId: item.designId,
        };
      })
    );

    // Calculate totals
    const subtotal = round2(orderItems.reduce((sum, item) => sum + item.totalPrice, 0));
    const tax = round2(orderItems.reduce((sum, item) => sum + item.tax, 0));
    const shippingCost = round2(orderItems.reduce(
      (sum, item) => sum + item.shippingEstimate,
      0
    ));
    const total = round2(subtotal + tax + shippingCost);

    // 4c: persist the per-group shipping split (one group per productType,
    // the same grouping multi-vendor POs use) so order views can show
    // vendor-split shipping without recomputation. Sums to shippingCost.
    const shippingBreakdown = groupShippingByProductType(
      orderItems.map((item) => ({
        productType: item.productType,
        shipping: item.shippingEstimate,
      }))
    );

    const currencies = new Set(orderItems.map(item => item.pricing.material.currency?.trim().toUpperCase()));
    if (currencies.size !== 1 || ![...currencies].every(c => typeof c === 'string' && /^[A-Z]{3}$/.test(c))) throw new ValidationError('New orders require one known quote currency');
    const currency = [...currencies][0];

    // Create order
    const order = await db.order.create({
      data: {
        customerId: data.customerId,
        orderNumber: this.generateOrderNumber(),
        status: 'pending_review',
        currency,
        subtotal,
        tax,
        shippingCost,
        total,
        shippingAddress: data.shippingAddress as any,
        shippingName: data.shippingAddress.name,
        shippingPhone: data.shippingAddress.phone,
        shippingEmail: data.shippingAddress.email,
        notes: data.notes,
        // 4c: stored under metadata; approval.service spreads-and-extends
        // this object, so the breakdown survives the approval transition.
        metadata: {
          shippingBreakdown,
          ...(data.language === 'en' || data.language === 'ar' ? { language: data.language } : {}),
          // Prospective convention only. Unmarked historical orders are not
          // reinterpreted, repriced or migrated by this write-time correction.
          pricingContract: ORDER_PRICING_CONTRACT,
        },
        items: {
          create: orderItems.map((item) => ({
            productType: item.productType,
            quantity: item.quantity,
            dimensions: item.dimensions as any,
            material: item.material,
            color: item.color,
            finish: item.finish,
            unitPrice: item.unitPrice,
            totalPrice: item.totalPrice,
            // M7/M7-E: Catalog + design traceability
            ...(item.productId && { productId: item.productId }),
            ...(item.variantId && { variantId: item.variantId }),
            ...(item.sku && { sku: item.sku }),
            ...(item.config && { config: item.config as any }),
            ...(item.designId && { designId: item.designId }),
          })),
        },
      },
      include: {
        items: true,
        customer: {
          include: {
            user: {
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
              },
            },
          },
        },
      },
    });

    // Link design if session ID provided
    if (data.designSessionId) {
      await db.design.updateMany({
        where: { sessionId: data.designSessionId, orderId:null, ownerId: customer.userId, lifecycleStatus:'DRAFT' },
        data: { orderId: order.id },
      });
    }

    return order;
  }

  /**
   * Get order by ID
   */
  async getOrder(orderId: string, userId?: string): Promise<any> {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        approvalRequests: {orderBy:{createdAt:'desc'},take:1},
        items: true,
        design: {
          include: {
            files: true,
          },
        },
        customer: {
          include: {
            user: {
              select: {
                id: true,
                email: true,
                firstName: true,
                lastName: true,
              },
            },
          },
        },
        purchaseOrders: {
          include: {
            vendor: true,
          },
        },
        shipment: true,
        payment: true,
        settlements: true,
        reviews: true,
      },
    });

    if (!order) {
      throw new NotFoundError('Order');
    }

    // Check authorization
    if (userId) {
      const user = await prisma.user.findUnique({
        where: { id: userId },
        include: { customer: true, vendor: true },
      });

      if (user?.role === 'ADMIN') {
        return {
          ...serializeOrder(order, 'admin'),
          paymentSummary: await computeOrderPaymentFigures(order.id),
        };
      }
      if (order.customer.user.id === userId) {
        return {
          ...serializeOrder(order, 'owner'),
          // Mission Stage 4 (4A): the holder sees their own
          // payment position (totals, deposit, received,
          // remaining, derived status) — figures only, never a
          // vendor cost or a ledger actor's internals.
          paymentSummary: await computeOrderPaymentFigures(order.id),
        };
      }
      // 4a: a vendor may now own several POs of one order. A vendor does
      // not get the customer's bank-transfer reference or instructions.
      if (order.purchaseOrders.some((po: any) => po.vendor.userId === userId)) {
        return serializeOrderForVendor(order, userId) as any;
      }

      throw new NotFoundError('Order');
    }

    return serializeOrder(order);
  }

  /**
   * Owner-or-ADMIN gate for endpoints that must not be open to vendors (pre-press). Everyone else,
   * including a vendor holding a PO and a caller asking for a missing order, gets the same 404.
   */
  async assertOrderOwnerOrAdmin(orderId: string, userId: string): Promise<void> {
    const [order, user] = await Promise.all([
      prisma.order.findUnique({ where: { id: orderId }, select: { id: true, customer: { select: { userId: true } } } }),
      prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } }),
    ]);
    if (!order || !user) throw new NotFoundError('Order');
    if (user.role === 'ADMIN' || order.customer?.userId === user.id) return;
    throw new NotFoundError('Order');
  }

  /**
   * Get orders for a customer
   */
  async getCustomerOrders(
    customerId: string,
    page: number = 1,
    limit: number = 20,
    status?: OrderStatus
  ): Promise<any> {
    const {skip} = validateCustomerOrderQuery(page,limit,status);
    const where = {customerId,...(status?{status}:{})};

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ createdAt: 'desc' }, {id:'desc'}],
        include: {
          items: true,
          design: {
            include: {
              files: {
                where: { fileType: 'preview' },
                take: 1,
              },
            },
          },
          shipment: {
            select: {
              status: true,
              dhlTrackingNumber: true,
            },
          },
          payment: true,
        },
      }),
      prisma.order.count({ where }),
    ]);

    return {
      data: orders.map((o) => serializeOrder(o, 'owner')),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Update order status — HTTP-facing admin path (PATCH /orders/:id/status).
   *
   * SEC-04A: ADMIN-only, defense in depth behind the route-level
   * `requireAdmin` gate. A customer (even the order's owner) gets 403; an
   * unrelated user gets the existing 400 'Access denied' from getOrder.
   * The requested transition must be in the SEC-04A transition matrix
   * (order-status-transitions.ts) — illegal transitions are 409.
   *
   * The write is a conditional `updateMany` on the observed current status,
   * so a concurrent transition by another actor fails with 409 instead of
   * silently overwriting it.
   */
  async updateOrderStatus(
    orderId: string,
    status: OrderStatus,
    userId?: string
  ): Promise<any> {
    // Verify order exists and user has access
    const current = await this.getOrder(orderId, userId);

    if (!userId) {
      throw new AuthorizationError('Only admins can change order status');
    }
    const actor = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });
    if (!actor || actor.role !== 'ADMIN') {
      throw new AuthorizationError('Only admins can change order status');
    }

    assertAllowedOrderStatusTransition(current.status as OrderStatus, status);

    return this.applyStatusTransition(orderId, current.status as OrderStatus, status);
  }

  /**
   * Update order status — trusted internal callers only (NOT an HTTP route).
   *
   * Same matrix enforcement and same conditional write as the admin path,
   * but no role check: the caller is backend code, not a user. There are
   * currently NO internal callers of this method — the established flows
   * (payment capture, DHL webhook, handshake accept, production, QA,
   * shipment creation) move orders through their own guarded direct
   * updates and were deliberately left untouched by SEC-04A. Use this
   * method for any future trusted flow instead of calling the admin path
   * or writing an unguarded `prisma.order.update`.
   */
  async updateOrderStatusInternal(
    orderId: string,
    status: OrderStatus
  ): Promise<any> {
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) {
      throw new NotFoundError('Order');
    }

    assertAllowedOrderStatusTransition(order.status as OrderStatus, status);

    return this.applyStatusTransition(orderId, order.status as OrderStatus, status);
  }

  /**
   * Shared guarded transition: conditional write on the observed current
   * status (a 0-row claim means the order moved concurrently → 409),
   * then reload, side-effect timestamps, and status notifications.
   *
   * Phase C / F3: the claim runs in a transaction under the order
   * row lock (house order → PO → production), the same lock
   * cancelPO takes first, so an administrative walk to
   * shipped/delivered serialises against PO cancellation instead
   * of racing it. After the lock, state is re-read and the DEC-4
   * mirror guard refuses shipped/delivered when every PO on the
   * order has been cancelled.
   */
  private async applyStatusTransition(
    orderId: string,
    fromStatus: OrderStatus,
    status: OrderStatus
  ): Promise<any> {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM orders WHERE id=${orderId} FOR UPDATE`;
      if (status === 'shipped' || status === 'delivered') {
        await assertShipmentNotBlockedByCancelledPO(tx, orderId);
      }
      const claimed = await tx.order.updateMany({
        where: { id: orderId, status: fromStatus },
        data: {
          status,
          ...(status === 'awaiting_approval' && { approvedAt: new Date() }),
          ...(status === 'shipped' && { shippedAt: new Date() }),
          ...(status === 'delivered' && { deliveredAt: new Date() }),
          ...(status === 'completed' && { completedAt: new Date() }),
        },
      });

      if (claimed.count === 0) {
        throw new ConflictError(
          `Order status changed concurrently: expected '${fromStatus}'`
        );
      }
    });

    const updatedOrder = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        customer: {
          include: {
            user: {
              select: { id: true },
            },
          },
        },
      },
    });

    if (!updatedOrder) {
      throw new NotFoundError('Order');
    }

    // Phase E-2 (E2-DEC-01/02): delivered/completed notifications
    // run through Phase D delivery state after the transition
    // commits; failure is persisted and reported as typed status,
    // never thrown into the committed result. Other transitions
    // carry no notification field.
    if (status === 'delivered' || status === 'completed') {
      const statusNotification = await this.attemptStatusNotification(updatedOrder, status);
      return { ...serializeOrder(updatedOrder, 'admin'), statusNotification };
    }

    // Reached from the admin status endpoint and trusted backend callers.
    return serializeOrder(updatedOrder, 'admin');
  }
}

export const orderService = new OrderService();
