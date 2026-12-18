import { describe, it, expect, afterEach } from "vitest";
import {
  validatePublicOrigin,
  validateBaseUrl,
  validateOriginList,
  normalizeOriginHeader,
  getFrontendBaseUrl,
  getCorsOrigins,
  assertBackendUrlConfig,
} from "./url-config";

const prod = { production: true };
const dev = { production: false };

describe("URL validation policy", () => {
  it("production accepts and normalizes https public origins", () => {
    expect(
      validatePublicOrigin("https://api.example.test", "NEXT_PUBLIC_API_URL", prod),
    ).toBe("https://api.example.test");
    expect(
      validatePublicOrigin("https://API.example.test:443/", "NEXT_PUBLIC_API_URL", prod),
    ).toBe("https://api.example.test");
  });

  it("production rejects http/localhost/loopback/private/link-local/CGNAT/metadata", () => {
    for (const value of [
      "http://api.example.test",
      "https://localhost:3000",
      "https://app.localhost",
      "https://127.0.0.1",
      "https://[::1]",
      "https://10.0.0.5",
      "https://172.16.0.5",
      "https://192.168.1.5",
      "https://169.254.169.254",
      "https://100.64.0.5",
      "https://[fe80::1]",
      "https://[fd00::1]",
    ]) {
      expect(
        () => validatePublicOrigin(value, "FRONTEND_URL", prod),
        value,
      ).toThrow(/FRONTEND_URL:/);
    }
  });

  it("origin-only rejects path/query/hash/userinfo; missing is required in production", () => {
    for (const value of [
      "https://example.test/shop",
      "https://example.test/?x=1",
      "https://example.test/#frag",
      "https://user:pass@example.test",
      "not-a-url",
    ]) {
      expect(() => validatePublicOrigin(value, "FRONTEND_URL", prod), value).toThrow(
        /FRONTEND_URL:/,
      );
    }
    expect(() => validatePublicOrigin(undefined, "FRONTEND_URL", prod)).toThrow(
      /FRONTEND_URL: is required/,
    );
  });

  it("development/test allow http localhost and IPv6 loopback", () => {
    expect(validatePublicOrigin("http://localhost:3001", "FRONTEND_URL", dev)).toBe(
      "http://localhost:3001",
    );
    expect(validatePublicOrigin("http://[::1]:3001", "FRONTEND_URL", dev)).toBe(
      "http://[::1]:3001",
    );
    expect(validatePublicOrigin(undefined, "FRONTEND_URL", dev)).toBeUndefined();
  });

  it("base URL allows /shop, normalizes trailing slash, rejects query/hash/userinfo", () => {
    expect(validateBaseUrl("https://example.test/shop/", "FRONTEND_BASE_URL", prod)).toBe(
      "https://example.test/shop",
    );
    for (const value of [
      "https://example.test/shop?x=1",
      "https://example.test/shop#frag",
      "https://user:pass@example.test/shop",
      "http://example.test/shop",
      "https://localhost/shop",
    ]) {
      expect(() => validateBaseUrl(value, "FRONTEND_BASE_URL", prod), value).toThrow(
        /FRONTEND_BASE_URL:/,
      );
    }
  });

  it("origin list normalizes, de-duplicates and requires entries in production", () => {
    expect(
      validateOriginList(
        "https://example.test/, https://www.example.test:443, https://example.test",
        "FRONTEND_URL",
        prod,
      ),
    ).toEqual(["https://example.test", "https://www.example.test"]);
    expect(() => validateOriginList("", "FRONTEND_URL", prod)).toThrow(/FRONTEND_URL:/);
    expect(() =>
      validateOriginList("https://example.test,http://localhost:3001", "FRONTEND_URL", prod),
    ).toThrow(/FRONTEND_URL:/);
  });

  it("origin header normalization handles slash/default port and rejects wildcards", () => {
    expect(normalizeOriginHeader("https://example.test/")).toBe("https://example.test");
    expect(normalizeOriginHeader("https://example.test:443")).toBe("https://example.test");
    expect(normalizeOriginHeader("*")).toBeNull();
    expect(normalizeOriginHeader("null")).toBeNull();
    expect(normalizeOriginHeader(undefined)).toBeNull();
  });

  it("error messages never print the value", () => {
    try {
      validatePublicOrigin("https://secret-host.example.test/api", "FRONTEND_URL", prod);
      expect.unreachable();
    } catch (error) {
      expect(String(error)).toMatch(/FRONTEND_URL:/);
      expect(String(error)).not.toContain("secret-host");
    }
  });
});

describe("frontend base and CORS origins", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it("base comes only from FRONTEND_BASE_URL, never the CORS list", () => {
    process.env.FRONTEND_URL = "https://cors.example.test";
    delete process.env.FRONTEND_BASE_URL;
    expect(() => getFrontendBaseUrl(undefined, true)).toThrow(/FRONTEND_BASE_URL:/);
    expect(getFrontendBaseUrl("https://example.test/shop/", true)).toBe(
      "https://example.test/shop",
    );
    expect(getFrontendBaseUrl(undefined, false)).toBe("http://localhost:3001");
  });

  it("CORS origins: production has no localhost additions; development adds local frontends", () => {
    expect(getCorsOrigins("https://example.test", true)).toEqual(["https://example.test"]);
    expect(getCorsOrigins("http://localhost:3001", false)).toEqual([
      "http://localhost:3001",
      "http://localhost:3003",
    ]);
    expect(() => getCorsOrigins(undefined, true)).toThrow(/FRONTEND_URL:/);
    expect(() => getCorsOrigins("http://localhost:3001", true)).toThrow(/FRONTEND_URL:/);
  });

  it("startup assertion fails clearly in production when config is missing/invalid", () => {
    process.env.NODE_ENV = "production";
    delete process.env.FRONTEND_URL;
    delete process.env.FRONTEND_BASE_URL;
    expect(() => assertBackendUrlConfig()).toThrow(/FRONTEND_URL:/);

    process.env.FRONTEND_URL = "https://example.test";
    expect(() => assertBackendUrlConfig()).toThrow(/FRONTEND_BASE_URL:/);

    process.env.FRONTEND_BASE_URL = "http://localhost:3001";
    expect(() => assertBackendUrlConfig()).toThrow(/FRONTEND_BASE_URL:/);

    process.env.FRONTEND_BASE_URL = "https://example.test/shop";
    expect(() => assertBackendUrlConfig()).not.toThrow();
  });

  it("startup assertion allows explicit development localhost config", () => {
    process.env.NODE_ENV = "development";
    process.env.FRONTEND_URL = "http://localhost:3001";
    process.env.FRONTEND_BASE_URL = "http://localhost:3001";
    expect(() => assertBackendUrlConfig()).not.toThrow();
  });
});
