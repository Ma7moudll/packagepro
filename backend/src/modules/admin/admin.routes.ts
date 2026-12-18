import { FastifyPluginAsync } from 'fastify';
import { adminController } from './admin.controller';
import { routingReviewController } from '../purchase-orders/routing-review.controller';
import { requireAdmin } from '../../middleware/rbac';

/**
 * Platform operations console (SPEC-029 Phase 4).
 * Every route is ADMIN-gated — the frontend admin pages run under the same
 * role, so a 403 here means the session role is wrong, not the UI.
 */
export const adminRoutes: FastifyPluginAsync = async (fastify) => {
  fastify.get('/admin/overview', async (request, reply) => {
    await requireAdmin(request, reply);
    return adminController.getOverview(request, reply);
  });

  fastify.get('/admin/orders', async (request, reply) => {
    await requireAdmin(request, reply);
    return adminController.getOrders(request, reply);
  });

  fastify.get('/admin/vendors', async (request, reply) => {
    await requireAdmin(request, reply);
    return adminController.getVendors(request, reply);
  });

  fastify.patch('/admin/vendors/:id', async (request, reply) => {
    await requireAdmin(request, reply);
    return adminController.updateVendor(request, reply);
  });

  // Batch T210m (roadmap step 1): the internal supplier profile
  // (classification / status / monthly capacity), the capability
  // mapping, and the per-supplier price list. Admin-gated like
  // every route in this file; the price list is never exposed on
  // any customer- or vendor-facing route.
  fastify.get('/admin/vendors/:id/supplier', async (request, reply) => {
    await requireAdmin(request, reply);
    return adminController.getVendorSupplier(request, reply);
  });

  fastify.patch('/admin/vendors/:id/supplier-profile', async (request, reply) => {
    await requireAdmin(request, reply);
    return adminController.updateVendorSupplierProfile(request, reply);
  });

  fastify.put('/admin/vendors/:id/capabilities', async (request, reply) => {
    await requireAdmin(request, reply);
    return adminController.replaceVendorCapabilities(request, reply);
  });

  fastify.post('/admin/vendors/:id/price-tiers', async (request, reply) => {
    await requireAdmin(request, reply);
    return adminController.createVendorPriceTier(request, reply);
  });

  fastify.patch('/admin/vendors/:id/price-tiers/:tierId', async (request, reply) => {
    await requireAdmin(request, reply);
    return adminController.updateVendorPriceTier(request, reply);
  });

  fastify.delete('/admin/vendors/:id/price-tiers/:tierId', async (request, reply) => {
    await requireAdmin(request, reply);
    return adminController.deleteVendorPriceTier(request, reply);
  });

  fastify.get('/admin/customers', async (request, reply) => {
    await requireAdmin(request, reply);
    return adminController.getCustomers(request, reply);
  });

  // QA sample review queue (SPEC-029: sample upload → QA approve → full run).
  fastify.get('/admin/samples', async (request, reply) => {
    await requireAdmin(request, reply);
    return adminController.getSamples(request, reply);
  });

  // Phase B (F2, B3): supplier routing reviews — the persisted
  // record of a routing failure (DEC-8: no silent fallback).
  // Admin-only like every route in this file; the review
  // endpoints record decisions, they never grant eligibility.
  fastify.get('/admin/routing-reviews', async (request, reply) => {
    await requireAdmin(request, reply);
    return routingReviewController.listReviews(request, reply);
  });

  fastify.get('/admin/routing-reviews/:id', async (request, reply) => {
    await requireAdmin(request, reply);
    return routingReviewController.getReview(request, reply);
  });

  fastify.post('/admin/routing-reviews/:id/resolve', async (request, reply) => {
    await requireAdmin(request, reply);
    return routingReviewController.resolveReview(request, reply);
  });

  fastify.post('/admin/routing-reviews/:id/dismiss', async (request, reply) => {
    await requireAdmin(request, reply);
    return routingReviewController.dismissReview(request, reply);
  });

  // Product CRUD + lifecycle (P0): status is the sole commercial truth,
  // catalogPreview display-only, isActive a deprecated derived mirror
  // (rejected as input). Admin-gated like every route in this file.
  fastify.get('/admin/products', async (request, reply) => { await requireAdmin(request, reply); return adminController.listProducts(request, reply); });
  fastify.get('/admin/products/:id', async (request, reply) => { await requireAdmin(request, reply); return adminController.getProduct(request, reply); });
  fastify.post('/admin/products', async (request, reply) => { await requireAdmin(request, reply); return adminController.createProduct(request, reply); });
  fastify.patch('/admin/products/:id', async (request, reply) => { await requireAdmin(request, reply); return adminController.updateProduct(request, reply); });
  fastify.post('/admin/products/:id/publish', async (request, reply) => { await requireAdmin(request, reply); return adminController.publishProduct(request, reply); });
  fastify.post('/admin/products/:id/unpublish', async (request, reply) => { await requireAdmin(request, reply); return adminController.unpublishProduct(request, reply); });
  fastify.post('/admin/rate-cards', async (request, reply) => { await requireAdmin(request, reply); return adminController.createRateCard(request, reply); });
  fastify.get('/admin/rate-cards', async (request, reply) => { await requireAdmin(request, reply); return adminController.listRateCards(request, reply); });
  fastify.get('/admin/rate-cards/:id', async (request, reply) => { await requireAdmin(request, reply); return adminController.getRateCard(request, reply); });
  fastify.patch('/admin/rate-cards/:id', async (request, reply) => { await requireAdmin(request, reply); return adminController.updateRateCard(request, reply); });
  fastify.post('/admin/rate-cards/:id/withdraw', async (request, reply) => { await requireAdmin(request, reply); return adminController.withdrawRateCard(request, reply); });
  fastify.post('/admin/rate-cards/:id/submit', async (request, reply) => { await requireAdmin(request, reply); return adminController.submitRateCard(request, reply); });
  fastify.post('/admin/rate-cards/:id/approve', async (request, reply) => { await requireAdmin(request, reply); return adminController.approveRateCard(request, reply); });
  fastify.post('/admin/rate-cards/:id/reject', async (request, reply) => { await requireAdmin(request, reply); return adminController.rejectRateCard(request, reply); });
};
