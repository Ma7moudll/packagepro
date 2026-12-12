/**
 * T113: order confirmation e-mail with the receipt PDF attached.
 *
 *  - enqueueOrderConfirmation(orderId): called after a checkout produced its
 *    durable local result. Only the order id travels in the job; the worker
 *    re-reads the order, so a job never carries customer data or a stale total.
 *    The BullMQ jobId is per order, so a replayed checkout cannot send twice.
 *    Without Redis there is no queue: the call is a logged no-op (returns false).
 *  - sendOrderConfirmationForOrder(orderId): worker side. Renders the Muse
 *    templates (EN/AR) and the backend receipt PDF, sends through the shared
 *    transport.
 *
 * Business identity fields stay TODO_OWNER_INPUT placeholders until the owner
 * supplies them; bank details and contact come from the admin settings.
 */
import { prisma } from '../../lib/prisma';
import { getEmailQueue } from '../../lib/queues';
import { logger } from '../../utils/logger';
import { emailService } from './email.service';
import {
  defaultBusinessInfo,
  OrderEmailData,
  OrderEmailOptions,
  renderOrderConfirmationEmail,
  EmailLanguage,
} from './order-email-templates';
import { renderReceiptPdf } from '../documents/receipt-pdf';
import { getEffectiveBankTransferDetails } from '../../modules/settings/bank-transfer-settings.service';
import { getSiteContactSetting } from '../../modules/settings/site-contact-settings.service';

export const ORDER_CONFIRMATION_JOB = 'order-confirmation';

/** The language stored on the order at checkout (en|ar); else EMAIL_DEFAULT_LANGUAGE (en|ar), default en. */
export function emailLanguage(stored?: unknown): EmailLanguage {
  if (stored === 'ar' || stored === 'en') return stored;
  return process.env.EMAIL_DEFAULT_LANGUAGE === 'ar' ? 'ar' : 'en';
}

export type EnqueueResult = 'queued' | 'inline' | 'failed';

/** Order ids with an inline send running in THIS process (a second call returns at once). */
const inlineInFlight = new Set<string>();

/**
 * Without Redis there is no queue, so the confirmation is sent in-process right after
 * the response. No retries. The confirmationEmailSentAt marker stops a replayed
 * checkout from sending again. Two API processes racing on the same order could still
 * both send: the marker is checked and written in separate statements.
 */
function sendInline(orderId: string): void {
  if (inlineInFlight.has(orderId)) return;
  inlineInFlight.add(orderId);
  setImmediate(() => {
    sendOrderConfirmationForOrder(orderId)
      .catch((error) => logger.warn('Inline order confirmation failed', { orderId, error: (error as Error).message }))
      .finally(() => inlineInFlight.delete(orderId));
  });
}

export async function enqueueOrderConfirmation(orderId: string): Promise<EnqueueResult> {
  try {
    const queue = getEmailQueue();
    if (!queue) {
      logger.warn('Order confirmation: no email queue (Redis unavailable), sending inline', { orderId });
      sendInline(orderId);
      return 'inline';
    }
    await queue.add(
      ORDER_CONFIRMATION_JOB,
      { type: ORDER_CONFIRMATION_JOB, data: { orderId } },
      { jobId: `order-confirmation-${orderId}`, attempts: 3, backoff: { type: 'exponential', delay: 30_000 }, removeOnComplete: true },
    );
    return 'queued';
  } catch (error) {
    logger.warn('Order confirmation enqueue failed', { orderId, error: (error as Error).message });
    return 'failed';
  }
}

function itemName(i: { sku: string | null; productType: string; dimensions: unknown }): string {
  const d = (i.dimensions ?? {}) as { length?: number; width?: number; height?: number; unit?: string };
  const dims = [d.length, d.width, d.height].filter((v) => v !== undefined && v !== null).join('x');
  return [i.sku || i.productType, dims && `${dims} ${d.unit ?? ''}`.trim()].filter(Boolean).join(' ');
}

export async function loadOrderEmailData(orderId: string): Promise<OrderEmailData & { language: EmailLanguage; confirmationEmailSentAt: string | null; orderMetadata: Record<string, unknown> }> {
  const order = await prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { items: true, payment: true, customer: { include: { user: true } } },
  });
  const meta = (order.payment?.metadata ?? {}) as { provider?: string; providerRef?: string; instructions?: string };
  const manual = meta.provider === 'bank_transfer';
  const addr = (order.shippingAddress ?? {}) as { street?: string; city?: string; country?: string };
  const user = order.customer.user;
  const orderMetadata = (order.metadata ?? {}) as Record<string, unknown>;
  return {
    orderMetadata,
    confirmationEmailSentAt: typeof orderMetadata.confirmationEmailSentAt === 'string' ? orderMetadata.confirmationEmailSentAt : null,
    language: emailLanguage((order.metadata as { language?: unknown } | null)?.language),
    orderNumber: order.orderNumber,
    createdAt: order.createdAt,
    customerName: [user.firstName, user.lastName].filter(Boolean).join(' ') || (order.shippingName ?? ''),
    customerEmail: user.email,
    items: order.items.map((i) => ({
      name: itemName(i), quantity: i.quantity, unitPrice: Number(i.unitPrice), totalPrice: Number(i.totalPrice),
    })),
    subtotal: Number(order.subtotal),
    shipping: Number(order.shippingCost),
    tax: Number(order.tax),
    total: Number(order.total),
    currency: order.currency ?? 'EGP',
    paymentMethod: manual ? 'bank_transfer' : 'stripe',
    paymentStatus: order.payment?.status ?? 'pending',
    manualPayment: manual ? { reference: meta.providerRef ?? null, instructions: meta.instructions ?? null } : null,
    shippingAddress: {
      name: order.shippingName ?? '', phone: order.shippingPhone ?? '',
      street: addr.street ?? '', city: addr.city ?? '', country: addr.country ?? '',
    },
    notes: order.notes,
  };
}

/** Stamp the order so a second send is skipped. JSON merge: other metadata (shippingBreakdown, language) is kept. */
export async function markConfirmationSent(orderId: string, current: Record<string, unknown>): Promise<void> {
  await prisma.order.update({
    where: { id: orderId },
    data: { metadata: { ...current, confirmationEmailSentAt: new Date().toISOString() } as any },
  });
}

export async function sendOrderConfirmationForOrder(orderId: string): Promise<{ messageId?: string; skipped?: boolean }> {
  const { language, confirmationEmailSentAt, orderMetadata, ...data } = await loadOrderEmailData(orderId);
  if (confirmationEmailSentAt) {
    logger.info('Order confirmation already sent, skipping', { orderId, sentAt: confirmationEmailSentAt });
    return { skipped: true };
  }
  const saved = (await getSiteContactSetting()).saved;
  const opts: OrderEmailOptions = {
    language,
    business: defaultBusinessInfo(),
    contact: {
      phone: saved.phone,
      email: saved.email,
      address: language === 'ar' ? saved.addressAr ?? saved.addressEn : saved.addressEn ?? saved.addressAr,
    },
    bankTransferDetails: await getEffectiveBankTransferDetails(),
  };
  const mail = renderOrderConfirmationEmail(data, opts);
  const pdf = await renderReceiptPdf(data, opts);
  const info = await emailService.deliver({
    to: data.customerEmail,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    attachments: [{ filename: `receipt-${data.orderNumber}.pdf`, content: Buffer.from(pdf), contentType: 'application/pdf' }],
  });
  // A failed stamp must not turn a delivered email into a job failure (a retry would send twice).
  await markConfirmationSent(orderId, orderMetadata).catch((error) =>
    logger.warn('Could not stamp confirmationEmailSentAt', { orderId, error: (error as Error).message }),
  );
  return { messageId: info?.messageId };
}
