import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { getShippingProvider, resetShippingProviderForTests } from "./registry";

const KEYS = ["SHIPPING_PROVIDER", "PACKAGEPRO_TEST_ENV", "PACKAGEPRO_DEPLOYMENT_ENV"] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of KEYS) saved[k] = process.env[k];
  resetShippingProviderForTests();
});
afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  resetShippingProviderForTests();
});

function useTestCarrier() {
  process.env.SHIPPING_PROVIDER = "test_local_carrier";
}

describe("TEST_LOCAL_CARRIER environment guard (DEC-SHIP-04)", () => {
  it("accepts in the isolated test environment", async () => {
    useTestCarrier();
    process.env.PACKAGEPRO_TEST_ENV = "true";
    process.env.PACKAGEPRO_DEPLOYMENT_ENV = "test";
    const provider = getShippingProvider();
    const created = await provider.createShipment({ orderId: "order-12345678" } as never);
    expect(created.trackingNumber).toContain("TEST-LOCAL-");
  });

  it("refuses when the test marker is missing", async () => {
    useTestCarrier();
    delete process.env.PACKAGEPRO_TEST_ENV;
    delete process.env.PACKAGEPRO_DEPLOYMENT_ENV;
    await expect(
      getShippingProvider().createShipment({ orderId: "order-12345678" } as never),
    ).rejects.toThrow(/refused/);
  });

  it("refuses in a production deployment even with the test marker", async () => {
    useTestCarrier();
    process.env.PACKAGEPRO_TEST_ENV = "true";
    process.env.PACKAGEPRO_DEPLOYMENT_ENV = "production";
    await expect(
      getShippingProvider().createShipment({ orderId: "order-12345678" } as never),
    ).rejects.toThrow(/refused/);
  });

  it('refuses the value "false" for the test marker', async () => {
    useTestCarrier();
    process.env.PACKAGEPRO_TEST_ENV = "false";
    process.env.PACKAGEPRO_DEPLOYMENT_ENV = "test";
    await expect(
      getShippingProvider().createShipment({ orderId: "order-12345678" } as never),
    ).rejects.toThrow(/refused/);
  });

  it("refuses an unknown provider name", () => {
    process.env.SHIPPING_PROVIDER = "unknown_carrier";
    expect(() => getShippingProvider()).toThrow(/Unknown SHIPPING_PROVIDER/);
  });
});
