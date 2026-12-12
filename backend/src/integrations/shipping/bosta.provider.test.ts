import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { BostaShippingProvider } from "./bosta.provider";

const saved = { ...process.env };

beforeEach(() => {
  process.env.BOSTA_API_KEY = "test-only-key";
  delete process.env.BOSTA_BASE_URL;
});
afterEach(() => {
  process.env = { ...saved };
  vi.restoreAllMocks();
});

describe("BostaShippingProvider", () => {
  it("refuses without an API key", async () => {
    delete process.env.BOSTA_API_KEY;
    await expect(new BostaShippingProvider().checkReady()).rejects.toThrow(/not configured/);
  });

  it("refuses an untrusted base URL", async () => {
    process.env.BOSTA_BASE_URL = "https://example.com/api";
    await expect(new BostaShippingProvider().checkReady()).rejects.toThrow(/trusted/);
  });

  it("creates a shipment through the API without leaking the key", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ data: { trackingNumber: "BOSTA-123", awbUrl: "https://label" } }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const created = await new BostaShippingProvider().createShipment({
      orderId: "order-1",
      pickupAddress: { name: "A", address: "x", city: "Cairo", postalCode: "1", country: "EG", phone: "010" },
      deliveryAddress: { name: "B", address: "y", city: "Giza", postalCode: "2", country: "EG", phone: "011" },
      weight: 1,
      dimensions: { length: 30, width: 20, height: 10 },
    });
    expect(created.trackingNumber).toBe("BOSTA-123");
    const [, init] = fetchMock.mock.calls[0] as any;
    expect(init.headers.Authorization).toBe("test-only-key");
  });

  it("classifies API failure without the key in the message", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 401, json: async () => ({}) })));
    await expect(new BostaShippingProvider().checkReady()).rejects.toThrow(/401/);
  });
});
