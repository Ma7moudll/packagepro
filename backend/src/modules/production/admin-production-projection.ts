import { prisma } from '../../lib/prisma';
import { NotFoundError } from '../../utils/errors';

/**
 * Phase E-3a: admin read-only production visibility for one order.
 * Explicit allowlist projection built from selected fields only —
 * never full ORM objects. Supplier cost/margin, RFQ internals, and
 * raw notification delivery columns are excluded by construction.
 * One bounded query tree; no writes, no notifications, no new
 * status derivation (shipment readiness is the order's own
 * persisted status, ready_to_ship).
 */
export async function getAdminOrderProduction(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      purchaseOrders: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          poNumber: true,
          status: true,
          productType: true,
          createdAt: true,
          vendor: { select: { id: true, companyName: true } },
          production: {
            select: {
              id: true,
              status: true,
              progressPercent: true,
              startedAt: true,
              completedAt: true,
              estimatedCompletionDate: true,
              samples: {
                orderBy: { createdAt: 'asc' },
                select: {
                  id: true,
                  submissionId: true,
                  status: true,
                  reviewedBy: true,
                  reviewedAt: true,
                  revisionNotes: true,
                  supersededById: true,
                  createdAt: true,
                },
              },
              inspections: {
                orderBy: { createdAt: 'asc' },
                select: {
                  id: true,
                  status: true,
                  checklistVersion: true,
                  submittedAt: true,
                  createdAt: true,
                },
              },
              decisions: {
                orderBy: { createdAt: 'asc' },
                select: {
                  id: true,
                  inspectionId: true,
                  disposition: true,
                  decidedByRole: true,
                  createdAt: true,
                  customerApprovals: {
                    select: { id: true, channel: true, createdAt: true },
                  },
                },
              },
              reworkRecords: {
                orderBy: { createdAt: 'asc' },
                select: {
                  id: true,
                  status: true,
                  reason: true,
                  requiredQuantity: true,
                  reworkedQuantity: true,
                  acceptedQuantity: true,
                  rejectedQuantity: true,
                  createdAt: true,
                },
              },
            },
          },
        },
      },
    },
  });
  if (!order) throw new NotFoundError('Order');
  // R1: progress history from the authoritative production events
  // (AuditLog PRODUCTION_PROGRESS_UPDATED, details carry
  // productionId/fromPercent/toPercent). One bounded query for all
  // runs of this order; stable order createdAt then id.
  const runIds = order.purchaseOrders
    .map((po) => po.production?.id)
    .filter((id): id is string => Boolean(id));
  const events = runIds.length
    ? await prisma.auditLog.findMany({
        where: {
          action: 'PRODUCTION_PROGRESS_UPDATED',
          OR: runIds.map((id) => ({
            details: { path: ['productionId'], equals: id },
          })),
        },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { id: true, createdAt: true, details: true },
      })
    : [];
  const progressByRun = new Map<string, Array<Record<string, unknown>>>();
  for (const e of events) {
    const d = (e.details ?? {}) as Record<string, unknown>;
    const runId = String(d.productionId ?? '');
    if (!progressByRun.has(runId)) progressByRun.set(runId, []);
    progressByRun.get(runId)!.push({
      id: e.id,
      recordedAt: e.createdAt,
      fromPercent: typeof d.fromPercent === 'number' ? d.fromPercent : null,
      toPercent: typeof d.toPercent === 'number' ? d.toPercent : null,
    });
  }
  return {
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      shipmentReady: order.status === 'ready_to_ship',
    },
    purchaseOrders: order.purchaseOrders.map((po) => ({
      id: po.id,
      poNumber: po.poNumber,
      status: po.status,
      productType: po.productType,
      createdAt: po.createdAt,
      vendor: po.vendor,
      production: po.production
        ? { ...po.production, progressHistory: progressByRun.get(po.production.id) ?? [] }
        : null,
    })),
  };
}
