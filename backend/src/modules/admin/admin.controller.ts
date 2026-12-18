import {parseAdminListQuery} from './admin-list-query';
import { FastifyRequest, FastifyReply } from 'fastify';
import { sumByCurrency } from "../../utils/currency-summary";
import { prisma } from '../../lib/prisma';
import { NotFoundError, ValidationError } from '../../utils/errors';
import type { AuthenticatedRequest } from '../../middleware/auth.middleware';
import {
  createVendorPriceTier,
  deleteVendorPriceTier,
  getVendorSupplierProfile,
  replaceVendorCapabilities,
  updateVendorPriceTier,
  updateVendorSupplierProfile,
} from './vendor-supplier.service';
import { z } from 'zod';
import type { RateCardStatus } from '@prisma/client';

const updateVendorSchema = z.object({
  isActive: z.boolean().optional(),
  qualityRating: z.number().min(0).max(5).optional(),
});

export class AdminController {
  /**
   * Live KPIs for the admin landing page: today's orders/revenue, active
   * vendors, pending handshakes and settlements, plus order status spread.
   */
  async getOverview(_request: FastifyRequest, reply: FastifyReply) {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [
      ordersToday,
      revenueAgg,
      revenueTodayAgg,
      currencyTotals,
      currencyTodayTotals,
      unclassifiedOrderCount,
      unclassifiedTodayOrderCount,
      activeVendors,
      totalCustomers,
      pendingHandshakes,
      pendingSettlements,
      ordersByStatus,
    ] = await Promise.all([
      prisma.order.count({ where: { createdAt: { gte: startOfToday } } }),
      prisma.order.aggregate({ where: { status: { not: 'cancelled' } }, _sum: { total: true }, _count: true }),
      prisma.order.aggregate({
        where: {
          createdAt: { gte: startOfToday },
          status: { not: "cancelled" },
        },
        _sum: { total: true },
      }),
      prisma.order.groupBy({
        by: ["currency"],
        where: { status: { not: "cancelled" }, currency: { not: null } },
        _sum: { total: true },
      }),
      prisma.order.groupBy({
        by: ["currency"],
        where: {
          status: { not: "cancelled" },
          currency: { not: null },
          createdAt: { gte: startOfToday },
        },
        _sum: { total: true },
      }),
      prisma.order.count({where:{status:{not:"cancelled"},currency:null}}),
      prisma.order.count({where:{status:{not:"cancelled"},currency:null,createdAt:{gte:startOfToday}}}),
      prisma.vendor.count({ where: { isActive: true } }),
      prisma.customer.count(),
      prisma.handshake.count({ where: { status: 'pending' } }),
      prisma.settlement.count({ where: { status: { in: ['pending', 'processing'] } } }),
      prisma.order.groupBy({ by: ['status'], _count: true }),
    ]);

    return reply.send({
      success: true,
      data: {
        ordersToday,
        totalOrders: revenueAgg._count,
        totalRevenue: Number(revenueAgg._sum.total ?? 0),
        revenueToday: Number(revenueTodayAgg._sum.total ?? 0),
        revenueByCurrency: sumByCurrency(currencyTotals.map(o=>({amount:o._sum.total??0,currency:o.currency}))),
        revenueTodayByCurrency: sumByCurrency(currencyTodayTotals.map(o=>({amount:o._sum.total??0,currency:o.currency}))),
        unclassifiedOrderCount,
        unclassifiedTodayOrderCount,
        activeVendors,
        totalCustomers,
        pendingHandshakes,
        pendingSettlements,
        ordersByStatus: ordersByStatus.map((row) => ({
          status: row.status,
          count: row._count,
        })),
      },
    });
  }

  /** All platform orders with search (number/email), status filter, pagination. */
  async getOrders(request: FastifyRequest, reply: FastifyReply) {
    const query = parseAdminListQuery(request.query,'orders');
    const {page,limit,skip} = query;

    const where: Record<string, unknown> = {};
    if (query.status) {
      where.status = query.status;
    }
    if (query.search) {
      const search = query.search.trim();
      where.OR = [
        { orderNumber: { contains: search, mode: 'insensitive' } },
        { customer: { user: { email: { contains: search, mode: 'insensitive' } } } },
      ];
    }

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ createdAt: 'desc' },{id:'desc'}],
        include: {
          customer: { include: { user: { select: { email: true, firstName: true, lastName: true } } } },
          items: true,
          payment: { select: { id: true, status: true, amount: true } },
          purchaseOrders: { select: { id: true, poNumber: true, status: true } },
          shipment: { select: { id: true, status: true, dhlTrackingNumber: true } },
        },
      }),
      prisma.order.count({ where }),
    ]);

    return reply.send({
      success: true,
      // 4a bridge: keep the legacy singular `purchaseOrder` payload shape for
      // the admin console (primary = first PO); 4d will expose all POs.
      data: orders.map((order) => ({
        ...order,
        purchaseOrder: order.purchaseOrders[0] ?? null,
      })),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  }

  /** Vendor directory with live operational stats for management actions. */
  async getVendors(request: FastifyRequest, reply: FastifyReply) {
    const query = parseAdminListQuery(request.query,'vendors');
    const {page,limit,skip} = query;

    const where: Record<string, unknown> = {};
    if (query.active === 'true') where.isActive = true;
    if (query.active === 'false') where.isActive = false;

    const [vendors, total] = await Promise.all([
      prisma.vendor.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ createdAt: 'desc' },{id:'desc'}],
        include: {
          user: { select: { email: true, firstName: true, lastName: true, lastLoginAt: true } },
          _count: { select: { purchaseOrders: true, handshakes: true, productions: true, reviews: true, capabilities: true, priceTiers: true } },
        },
      }),
      prisma.vendor.count({ where }),
    ]);

    return reply.send({
      success: true,
      data: vendors,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  }

  /** Activate/deactivate a vendor or adjust their quality rating. */
  async updateVendor(request: FastifyRequest, reply: FastifyReply) {
    const vendorId = (request.params as { id: string }).id;
    const body = updateVendorSchema.parse(request.body);

    const existing = await prisma.vendor.findUnique({ where: { id: vendorId } });
    if (!existing) throw new NotFoundError('Vendor');
    if (Object.keys(body).length === 0) {
      throw new ValidationError('No updatable fields provided');
    }

    const vendor = await prisma.vendor.update({
      where: { id: vendorId },
      data: body,
    });

    return reply.send({ success: true, data: vendor });
  }

  // Batch T210m (roadmap step 1): the internal supplier profile
  // — classification, verification status, monthly capacity,
  // capabilities and the per-supplier price list. Maintained
  // through vendor-supplier.service (validated, transactional,
  // audited); these endpoints are admin-gated in admin.routes
  // like every route here. The price list is internal: no
  // customer- or vendor-facing surface reads it.

  /** The vendor's supplier profile: fields + capabilities + price tiers. */
  async getVendorSupplier(request: FastifyRequest, reply: FastifyReply) {
    const vendorId = (request.params as { id: string }).id;
    const data = await getVendorSupplierProfile(vendorId);
    return reply.send({ success: true, data });
  }

  /** Set classification / status / monthly capacity (audited). */
  async updateVendorSupplierProfile(request: FastifyRequest, reply: FastifyReply) {
    const vendorId = (request.params as { id: string }).id;
    const actor = (request as AuthenticatedRequest).user;
    const body = (request.body ?? {}) as Record<string, unknown>;
    const data = await updateVendorSupplierProfile(actor.userId, vendorId, body);
    return reply.send({ success: true, data });
  }

  /** Replace the vendor's capability set (audited). */
  async replaceVendorCapabilities(request: FastifyRequest, reply: FastifyReply) {
    const vendorId = (request.params as { id: string }).id;
    const actor = (request as AuthenticatedRequest).user;
    const body = (request.body ?? {}) as { capabilities?: unknown };
    const data = await replaceVendorCapabilities(actor.userId, vendorId, body.capabilities);
    return reply.send({ success: true, data });
  }

  /** Add one price tier to the vendor's price list (audited). */
  async createVendorPriceTier(request: FastifyRequest, reply: FastifyReply) {
    const vendorId = (request.params as { id: string }).id;
    const actor = (request as AuthenticatedRequest).user;
    const body = (request.body ?? {}) as Record<string, unknown>;
    const data = await createVendorPriceTier(actor.userId, vendorId, body);
    return reply.send({ success: true, data });
  }

  /** Edit one price tier of this vendor (audited). */
  async updateVendorPriceTier(request: FastifyRequest, reply: FastifyReply) {
    const { id: vendorId, tierId } = request.params as { id: string; tierId: string };
    const actor = (request as AuthenticatedRequest).user;
    const body = (request.body ?? {}) as Record<string, unknown>;
    const data = await updateVendorPriceTier(actor.userId, vendorId, tierId, body);
    return reply.send({ success: true, data });
  }

  /** Remove one price tier of this vendor (audited). */
  async deleteVendorPriceTier(request: FastifyRequest, reply: FastifyReply) {
    const { id: vendorId, tierId } = request.params as { id: string; tierId: string };
    const actor = (request as AuthenticatedRequest).user;
    const data = await deleteVendorPriceTier(actor.userId, vendorId, tierId);
    return reply.send({ success: true, data });
  }

  /** QA sample review queue with order/production context, newest first. */
  async getSamples(request: FastifyRequest, reply: FastifyReply) {
    const query = parseAdminListQuery(request.query,'samples');
    const {page,limit,skip} = query;

    const where: Record<string, unknown> = {};
    if (query.status) {
      where.status = query.status;
    }

    const [samples, total] = await Promise.all([
      prisma.sample.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ status: 'desc' }, { updatedAt: 'desc' }, {id:'desc'}],
        include: {
          production: {
            include: {
              purchaseOrder: {
                select: {
                  poNumber: true,
                  order: { select: { id: true, orderNumber: true, status: true } },
                },
              },
              vendor: { select: { id: true, companyName: true } },
            },
          },
        },
      }),
      prisma.sample.count({ where }),
    ]);

    return reply.send({
      success: true,
      data: samples,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  }

  /** Customer list with lifetime order count and spend (LTV proxy). */  async getCustomers(request: FastifyRequest, reply: FastifyReply) {
    const query = parseAdminListQuery(request.query,'customers');
    const {page,limit,skip} = query;

    const where: Record<string, unknown> = {};
    if (query.search) {
      const search = query.search.trim();
      where.user = {
        OR: [
          { email: { contains: search, mode: 'insensitive' } },
          { firstName: { contains: search, mode: 'insensitive' } },
          { lastName: { contains: search, mode: 'insensitive' } },
        ],
      };
    }

    const [customers, total] = await Promise.all([
      prisma.customer.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ createdAt: 'desc' },{id:'desc'}],
        include: {
          user: { select: { email: true, firstName: true, lastName: true, createdAt: true } },
          orders: { select: { total: true, currency: true, status: true, createdAt: true } },
        },
      }),
      prisma.customer.count({ where }),
    ]);

    return reply.send({
      success: true,
      data: customers.map((customer) => {
        const paidOrders = customer.orders.filter((o) => o.status !== 'cancelled');
        return {
          id: customer.id,
          email: customer.user?.email,
          firstName: customer.user?.firstName,
          lastName: customer.user?.lastName,
          memberSince: customer.user?.createdAt ?? customer.createdAt,
          ordersCount: paidOrders.length,
          lifetimeValue: paidOrders.reduce((sum, o) => sum + Number(o.total), 0),
          unclassifiedOrderCount: paidOrders.filter(o=>!o.currency).length,
          lifetimeValueByCurrency: sumByCurrency(paidOrders.filter(o=>o.currency).map(o=>({amount:o.total,currency:o.currency}))),
        };
      }),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  }
  // Publish / isActive semantics (documented 2026-12-18, Phase 1 remediation):
  // - `status` is the lifecycle/commercial gate: only 'published' may be
  //   configured, priced, quoted or bought (assertCommerciallyAvailable).
  // - `isActive` is the older availability/visibility switch (default true):
  //   catalog list/detail and quoteCatalog reject isActive=false outright,
  //   while product-lifecycle treats isActive=true as customer-visible
  //   preview even for drafts. The two fields therefore overlap and can
  //   conflict: published + isActive=false is commercially dead despite
  //   being published; draft + isActive=true is visible preview-only.
  // - Publish deliberately does NOT flip isActive until the intended meaning
  //   of each field is decided; instead it surfaces a warning when the
  //   product would stay unavailable. Proposed minimal safe fix (needs a
  //   product decision): make isActive a pure kill-switch checked after
  //   status, and drop it from the customer-visibility OR.
  async publishProduct(request: FastifyRequest, reply: FastifyReply) {
    const { id } = request.params as { id: string };
    const product = await prisma.product.findUnique({ where: { id } });
    if (!product) throw new NotFoundError('Product not found');
    const { validatePublish } = await import('../catalog/product-publish-validation');
    const result = validatePublish({ name: product.name, subcategoryId: product.subcategoryId, moq: product.moq, customisable: product.customisation === 'custom', minDimensions: product.minDimensions as any, maxDimensions: product.maxDimensions as any });
    if (!result.ok) return reply.code(400).send({ success: false, errors: result.errors });
    const updated = await prisma.product.update({ where: { id }, data: { status: 'published' } });
    const warnings = updated.isActive ? [] : ['product_inactive: published but isActive=false, so it stays unavailable in catalog and pricing'];
    return reply.send({ success: true, data: updated, warnings });
  }
  async unpublishProduct(request: FastifyRequest, reply: FastifyReply) {
    const { id } = request.params as { id: string };
    const product = await prisma.product.findUnique({ where: { id } });
    if (!product) return reply.code(404).send({ success: false, error: 'Product not found' });
    const updated = await prisma.product.update({ where: { id }, data: { status: 'draft' } });
    return reply.send({ success: true, data: updated });
  }
  async createRateCard(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const body = request.body as any;
    if (body.minQuantity != null && body.maxQuantity != null && body.minQuantity > body.maxQuantity) {
      return reply.code(400).send({ success: false, error: 'minQuantity must not exceed maxQuantity' });
    }
    const unitPrice = typeof body.unitPrice === 'string' ? Number(body.unitPrice) : body.unitPrice;
    if (typeof unitPrice !== 'number' || !Number.isFinite(unitPrice) || unitPrice <= 0) {
      return reply.code(400).send({ success: false, error: 'unitPrice must be a positive number' });
    }
    if (!body.productId || typeof body.productId !== 'string') {
      return reply.code(400).send({ success: false, error: 'productId is required' });
    }
    if (!body.materialCode || typeof body.materialCode !== 'string') {
      return reply.code(400).send({ success: false, error: 'materialCode is required' });
    }
    const product = await prisma.product.findUnique({ where: { id: body.productId } });
    if (!product) return reply.code(404).send({ success: false, error: 'Product not found' });
    const card = await prisma.rateCard.create({
      data: {
        productId: body.productId,
        materialCode: body.materialCode,
        unitPrice,
        currency: 'EGP',
        minQuantity: body.minQuantity ?? null,
        maxQuantity: body.maxQuantity ?? null,
        variantId: body.variantId ?? null,
        sizeCode: body.sizeCode ?? null,
        validFrom: body.validFrom ? new Date(body.validFrom) : null,
        validUntil: body.validUntil ? new Date(body.validUntil) : null,
        createdById: user.userId,
      },
    });
    return reply.code(201).send({ success: true, data: card });
  }
  async getRateCard(request: FastifyRequest, reply: FastifyReply) {
    const { id } = request.params as { id: string };
    const card = await prisma.rateCard.findUnique({ where: { id } });
    if (!card) return reply.code(404).send({ success: false, error: 'Rate card not found' });
    return reply.send({ success: true, data: card });
  }
  async listRateCards(request: FastifyRequest, reply: FastifyReply) {
    const query = request.query as { productId?: string; status?: string };
    const cards = await prisma.rateCard.findMany({
      where: {
        ...(query.productId ? { productId: query.productId } : {}),
        ...(query.status ? { status: query.status as RateCardStatus } : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
    return reply.send({ success: true, data: cards });
  }
  async submitRateCard(request: FastifyRequest, reply: FastifyReply) {
    const { id } = request.params as { id: string };
    const card = await prisma.rateCard.findUnique({ where: { id } });
    if (!card) return reply.code(404).send({ success: false, error: 'Rate card not found' });
    const { canSubmit } = await import('../catalog/rate-card');
    if (!canSubmit(card)) {
      return reply.code(409).send({ success: false, error: 'RATE_CARD_NOT_SUBMITTABLE', status: card.status });
    }
    const updated = await prisma.rateCard.update({ where: { id }, data: { status: 'pending_approval' } });
    return reply.send({ success: true, data: updated });
  }
  async approveRateCard(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const { id } = request.params as { id: string };
    const card = await prisma.rateCard.findUnique({ where: { id } });
    if (!card) return reply.code(404).send({ success: false, error: 'Rate card not found' });
    if (card.status !== 'pending_approval') {
      return reply.code(409).send({ success: false, error: 'RATE_CARD_NOT_PENDING', status: card.status });
    }
    if (card.createdById === user.userId) return reply.code(403).send({ success: false, error: 'Creator cannot approve own rate card' });
    const updated = await prisma.rateCard.update({ where: { id }, data: { status: 'approved', approvedById: user.userId, approvedAt: new Date() } });
    return reply.send({ success: true, data: updated });
  }
  async rejectRateCard(request: FastifyRequest, reply: FastifyReply) {
    const user = (request as AuthenticatedRequest).user;
    const { id } = request.params as { id: string };
    const reason = (request.body as any)?.reason;
    if (typeof reason !== 'string' || reason.trim().length === 0) {
      return reply.code(400).send({ success: false, error: 'Reject reason is required' });
    }
    const card = await prisma.rateCard.findUnique({ where: { id } });
    if (!card) return reply.code(404).send({ success: false, error: 'Rate card not found' });
    if (card.status !== 'pending_approval') {
      return reply.code(409).send({ success: false, error: 'RATE_CARD_NOT_PENDING', status: card.status });
    }
    const updated = await prisma.rateCard.update({
      where: { id },
      data: { status: 'rejected', rejectReason: reason.trim(), rejectedById: user.userId, rejectedAt: new Date() },
    });
    return reply.send({ success: true, data: updated });
  }

}

export const adminController = new AdminController();
