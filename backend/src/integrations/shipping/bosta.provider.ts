import {
  CreatedShipment,
  CreateShipmentRequest,
  ShippingProvider,
  ShippingProviderNotConfiguredError,
} from "./shipping-provider";

const TRUSTED_HOSTS = new Set(["app.bosta.co"]);
const TIMEOUT_MS = 15_000;

/**
 * Bosta carrier provider. Phase 1/2 preparation: authenticated
 * API client with a trusted base URL, classified errors, no
 * secret in logs, and no automatic retry of shipment creation
 * (an uncertain result must be reconciled, never duplicated).
 */
export class BostaShippingProvider implements ShippingProvider {
  readonly key = "bosta" as const;

  private config() {
    const apiKey = process.env.BOSTA_API_KEY;
    if (!apiKey) {
      throw new ShippingProviderNotConfiguredError("bosta", ["BOSTA_API_KEY"]);
    }
    const base = new URL(process.env.BOSTA_BASE_URL || "https://app.bosta.co/api/v2");
    if (base.protocol !== "https:" || !TRUSTED_HOSTS.has(base.hostname)) {
      throw new Error("BOSTA_BASE_URL is not a trusted Bosta address");
    }
    return { apiKey, base: base.toString().replace(/\/$/, "") };
  }

  private async request(path: string, init: RequestInit): Promise<any> {
    const { apiKey, base } = this.config();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(`${base}${path}`, {
        ...init,
        signal: controller.signal,
        headers: {
          Authorization: apiKey,
          "Content-Type": "application/json",
          ...(init.headers ?? {}),
        },
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(`Bosta request failed with status ${response.status}`);
      }
      return body;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Readiness check: authenticated read of pickup locations. */
  async checkReady(): Promise<boolean> {
    await this.request("/pickup-locations", { method: "GET" });
    return true;
  }

  async createShipment(request: CreateShipmentRequest): Promise<CreatedShipment> {
    const body = await this.request("/deliveries", {
      method: "POST",
      body: JSON.stringify({
        type: 10,
        specs: {
          packageDetails: {
            itemsCount: 1,
            weight: request.weight,
          },
        },
        receiver: {
          firstName: request.deliveryAddress.name,
          phone: request.deliveryAddress.phone,
          email: request.deliveryAddress.email,
        },
        dropOffAddress: {
          city: request.deliveryAddress.city,
          firstLine: request.deliveryAddress.address,
        },
        businessReference: request.orderId,
      }),
    });
    const data = body?.data ?? body;
    const trackingNumber = data?.trackingNumber ?? data?._id;
    if (!trackingNumber) throw new Error("Bosta response did not include a tracking number");
    return {
      trackingNumber: String(trackingNumber),
      labelUrl: data?.awbUrl ?? data?.labelUrl ?? "",
      estimatedDeliveryDate: data?.estimatedDeliveryDate
        ? new Date(data.estimatedDeliveryDate)
        : new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
    };
  }

  async trackShipment(trackingNumber: string): Promise<unknown> {
    return this.request(`/deliveries/${encodeURIComponent(trackingNumber)}`, {
      method: "GET",
    });
  }
}
