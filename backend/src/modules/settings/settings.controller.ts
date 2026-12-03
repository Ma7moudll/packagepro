import { FastifyRequest, FastifyReply } from 'fastify';
import { authenticate, AuthenticatedRequest } from '../../middleware/auth.middleware';
import { requireAdmin } from '../../middleware/rbac';
import { getTaxSetting, updateTaxSetting } from './tax-settings.service';
import {
  getBankTransferSetting,
  updateBankTransferDetails,
} from './bank-transfer-settings.service';
import {
  getSiteContactSetting,
  updateSiteContactSetting,
} from './site-contact-settings.service';
import { getProviderReadiness } from './provider-readiness.service';
import {
  getShippingRateSetting,
  updateShippingRateSetting,
} from './shipping-rate-settings.service';

// Batch T81: the admin VAT-setting endpoints. Admin-gated like
// the payment confirm (authenticate + requireAdmin in the
// controller); validation refusals come from the service as
// ValidationError with the reason in the message.
export class SettingsController {
  async getTax(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    await requireAdmin(request, reply);
    const data = await getTaxSetting();
    return reply.send({ success: true, data });
  }

  async updateTax(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    await requireAdmin(request, reply);
    const actor = (request as AuthenticatedRequest).user;
    const body = (request.body ?? {}) as { enabled?: unknown; ratePercent?: unknown; taxShipping?: unknown };
    const data = await updateTaxSetting(actor.userId, body);
    return reply.send({ success: true, data });
  }

  // Batch T98: the admin bank-transfer details endpoints,
  // gated exactly like the tax ones above.
  async getBankTransfer(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    await requireAdmin(request, reply);
    const data = await getBankTransferSetting();
    return reply.send({ success: true, data });
  }

  async updateBankTransfer(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    await requireAdmin(request, reply);
    const actor = (request as AuthenticatedRequest).user;
    const body = (request.body ?? {}) as { details?: unknown };
    const data = await updateBankTransferDetails(actor.userId, body);
    return reply.send({ success: true, data });
  }

  // Batch T101: the admin site-contact endpoints, gated
  // exactly like the ones above — plus the public read the
  // footer uses. The public method deliberately does NOT
  // authenticate: it returns only the saved contact
  // fields, which are customer-facing by definition.
  async getSiteContactAdmin(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    await requireAdmin(request, reply);
    const data = await getSiteContactSetting();
    return reply.send({ success: true, data });
  }

  async updateSiteContact(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    await requireAdmin(request, reply);
    const actor = (request as AuthenticatedRequest).user;
    const body = (request.body ?? {}) as Partial<
      Record<'phone' | 'email' | 'addressEn' | 'addressAr', unknown>
    >;
    const data = await updateSiteContactSetting(actor.userId, body);
    return reply.send({ success: true, data });
  }

  // Batch T207m: the provider-readiness report, gated exactly
  // like the reads above. Read-only: it reports env presence
  // per provider (variable names only — the service never
  // reads a value into the payload) and accepts no input.
  async getProviderReadiness(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    await requireAdmin(request, reply);
    const data = getProviderReadiness();
    return reply.send({ success: true, data });
  }

  // Batch T209m: the admin shipping-rate endpoints, gated
  // exactly like the tax ones above; validation refusals come
  // from the service as ValidationError with the reason.
  async getShippingRates(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    await requireAdmin(request, reply);
    const data = await getShippingRateSetting();
    return reply.send({ success: true, data });
  }

  async updateShippingRates(request: FastifyRequest, reply: FastifyReply) {
    await authenticate(request, reply);
    await requireAdmin(request, reply);
    const actor = (request as AuthenticatedRequest).user;
    const body = (request.body ?? {}) as {
      bands?: unknown;
      dimensionalDivisor?: unknown;
      surchargeThresholdKg?: unknown;
      surchargePerKgEgp?: unknown;
    };
    const data = await updateShippingRateSetting(actor.userId, body);
    return reply.send({ success: true, data });
  }

  async getSiteContactPublic(_request: FastifyRequest, reply: FastifyReply) {
    const view = await getSiteContactSetting();
    return reply.send({ success: true, data: view.saved });
  }
}

export const settingsController = new SettingsController();
