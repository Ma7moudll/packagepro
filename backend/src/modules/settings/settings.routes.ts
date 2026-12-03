import { FastifyInstance } from 'fastify';
import { settingsController } from './settings.controller';

// Batch T81: admin VAT setting (see tax-settings.service).
export async function settingsRoutes(fastify: FastifyInstance) {
  fastify.get('/admin/settings/tax', async (request, reply) => {
    return settingsController.getTax(request, reply);
  });

  fastify.patch('/admin/settings/tax', async (request, reply) => {
    return settingsController.updateTax(request, reply);
  });

  // Batch T98: admin bank-transfer details.
  fastify.get('/admin/settings/bank-transfer', async (request, reply) => {
    return settingsController.getBankTransfer(request, reply);
  });

  fastify.patch('/admin/settings/bank-transfer', async (request, reply) => {
    return settingsController.updateBankTransfer(request, reply);
  });

  // Batch T101: admin site contact + the public footer read.
  fastify.get('/admin/settings/site-contact', async (request, reply) => {
    return settingsController.getSiteContactAdmin(request, reply);
  });

  fastify.patch('/admin/settings/site-contact', async (request, reply) => {
    return settingsController.updateSiteContact(request, reply);
  });

  fastify.get('/settings/site-contact', async (request, reply) => {
    return settingsController.getSiteContactPublic(request, reply);
  });

  // Batch T207m: admin provider readiness (env presence only,
  // variable names — never values; no write route exists).
  fastify.get('/admin/settings/provider-readiness', async (request, reply) => {
    return settingsController.getProviderReadiness(request, reply);
  });

  // Batch T209m: admin shipping-rate setting.
  fastify.get('/admin/settings/shipping-rates', async (request, reply) => {
    return settingsController.getShippingRates(request, reply);
  });

  fastify.patch('/admin/settings/shipping-rates', async (request, reply) => {
    return settingsController.updateShippingRates(request, reply);
  });
}
