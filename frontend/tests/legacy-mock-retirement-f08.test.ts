import { test } from "node:test"
import assert from "node:assert/strict"
import { register } from "node:module"

// F-08 — Legacy mock-route retirement.
//
// Nine legacy route files under app/api are retired to the layer's
// standard gone() shape: every method answers 410 with
// { success: false, error: "GONE", message: "Use the PackagePro backend API" }.
// Each was a mock that fabricated artifacts (payment captures, client
// secrets, catalogue entries, product-create/delete successes, reset
// tokens no confirm route could ever see) instead of calling the real
// backend. The reset-password route itself later left this set when it
// was rewired to the real backend; the confirm route stays retired.
// packagepro/quotes joined the retired set separately: it proxied the
// backend pricing endpoint without any caller credential and silently
// fell back to a fabricated price presented as a genuine quote. The products/[id] PUT that
// this pin originally preserved is now retired as well (T228): it fabricated update
// success against the mock store, so the whole route file answers 410.
// withManufacturerAuth and is outside the retired set; only its GET and
// DELETE are retired.
//
// Same harness as the other route tests: plain node:test with the
// "next/server" import stubbed via module.register() data: URL hooks.
// A second stub maps "@/lib/*" specifiers so the pre-retirement files
// (which import the mock DatabaseService and middleware) load under
// plain node; the route files themselves are imported unchanged.
const NEXT_SERVER_STUB = [
  "export const NextResponse = {",
  "  json: (body, init) => ({ body, status: init?.status ?? 200 }),",
  "};",
  "export class NextRequest {}",
].join("\n")

const LIB_STUB = [
  "export const DatabaseService = {",
  "  getProductById: async () => undefined,",
  "  getAllProducts: async () => [],",
  "  updateProduct: async () => ({}),",
  "  deleteProduct: async () => {},",
  "};",
  "export const ProductUpdateSchema = {};",
  "export const withManufacturerAuth = (x) => x;",
  "export const withValidation = (_schema, handler) => handler;",
  "export const withErrorHandling = (x) => x;",
  "export const MonitoringService = {",
  "  captureException: () => {},",
  "  addBreadcrumb: () => {},",
  "  captureMessage: () => {},",
  "};",
].join("\n")

const HOOKS_SOURCE = [
  "export async function resolve(specifier, context, nextResolve) {",
  '  if (specifier === "next/server") return { url: "node:stub-next-server", shortCircuit: true };',
  '  if (specifier.startsWith("@/lib/")) return { url: "node:stub-lib", shortCircuit: true };',
  "  return nextResolve(specifier, context);",
  "}",
  "export async function load(url, context, nextLoad) {",
  '  if (url === "node:stub-next-server") {',
  '    return { format: "module", shortCircuit: true, source: ' +
    JSON.stringify(NEXT_SERVER_STUB) +
    " };",
  "  }",
  '  if (url === "node:stub-lib") {',
  '    return { format: "module", shortCircuit: true, source: ' +
    JSON.stringify(LIB_STUB) +
    " };",
  "  }",
  "  return nextLoad(url, context);",
  "}",
].join("\n")

register(
  "data:text/javascript;base64," +
    Buffer.from(HOOKS_SOURCE).toString("base64"),
)

const GONE_BODY = {
  success: false,
  error: "GONE",
  message: "Use the PackagePro backend API",
}

const ALL_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"]

type Handler = (
  req?: unknown,
  ctx?: unknown,
) => Promise<{ body: Record<string, unknown>; status: number }>

const fakeRequest = {
  url: "http://localhost/api/x",
  nextUrl: new URL("http://localhost/api/x"),
  headers: new Headers(),
  json: async () => ({}),
}
const fakeCtx = { params: Promise.resolve({ id: "1" }) }

// Routes retired as whole files: every method answers the 410 shape.
const FULLY_RETIRED: Array<[string, string]> = [
  ["auth/reset-password/confirm", "/api/auth/reset-password/confirm"],
  ["ecommerce/capture-paypal-order", "/api/ecommerce/capture-paypal-order"],
  ["ecommerce/create-payment-intent", "/api/ecommerce/create-payment-intent"],
  ["ecommerce/create-paypal-order", "/api/ecommerce/create-paypal-order"],
  ["manufacturer/products", "/api/manufacturer/products"],
  ["packagepro/quotes", "/api/packagepro/quotes"],
  ["payments", "/api/payments"],
  ["products", "/api/products"],
  // T228 set A: mock DatabaseService routes retired to the same gone() shape.
  ["admin/analytics", "/api/admin/analytics"],
  ["analytics", "/api/analytics"],
  ["cart", "/api/cart"],
  ["cart/[id]", "/api/cart/[id]"],
  ["custom-orders", "/api/custom-orders"],
  ["loyalty", "/api/loyalty"],
  ["market-insights", "/api/market-insights"],
  ["messages", "/api/messages"],
  ["orders", "/api/orders"],
  ["price-alerts", "/api/price-alerts"],
  ["products/[id]", "/api/products/[id]"],
  ["quotes", "/api/quotes"],
  ["reviews", "/api/reviews"],
  ["sample-requests", "/api/sample-requests"],
  ["search", "/api/search"],
  ["wishlist", "/api/wishlist"],
  // T228 set B: in-memory-array routes retired to the same gone() shape.
  ["ecommerce/invoices/[id]", "/api/ecommerce/invoices/[id]"],
  ["ecommerce/orders", "/api/ecommerce/orders"],
  ["ecommerce/orders/[id]", "/api/ecommerce/orders/[id]"],
  ["ecommerce/shipping/labels", "/api/ecommerce/shipping/labels"],
  ["projects", "/api/projects"],
  ["projects/folders", "/api/projects/folders"],
  ["projects/[id]", "/api/projects/[id]"],
  ["projects/[id]/comments", "/api/projects/[id]/comments"],
  ["projects/[id]/comments/[commentId]", "/api/projects/[id]/comments/[commentId]"],
  ["projects/[id]/share", "/api/projects/[id]/share"],
  ["projects/[id]/shares", "/api/projects/[id]/shares"],
  ["projects/[id]/shares/[shareId]", "/api/projects/[id]/shares/[shareId]"],
  ["projects/[id]/versions", "/api/projects/[id]/versions"],
  ["projects/[id]/versions/[versionId]/restore", "/api/projects/[id]/versions/[versionId]/restore"],
  ["projects/[id]/workflows", "/api/projects/[id]/workflows"],
  ["projects/[id]/workflows/steps/[stepId]", "/api/projects/[id]/workflows/steps/[stepId]"],
  // T228 set C: fabricated carrier-rate quotes under real carrier names.
  // T230 set D: pure-mock routes (in-memory arrays, fabricated artifacts).
  ["assets", "/api/assets"],
  ["assets/[id]", "/api/assets/[id]"],
  ["assets/[id]/versions", "/api/assets/[id]/versions"],
  ["assets/[id]/versions/[versionId]/restore", "/api/assets/[id]/versions/[versionId]/restore"],
  ["assets/bulk", "/api/assets/bulk"],
  ["assets/upload", "/api/assets/upload"],
  ["collaboration", "/api/collaboration"],
  ["export/batch", "/api/export/batch"],
  ["export/jobs/[id]", "/api/export/jobs/[id]"],
  ["export/jobs/[id]/download", "/api/export/jobs/[id]/download"],
  ["export/jobs/[id]/files/[fileId]/download", "/api/export/jobs/[id]/files/[fileId]/download"],
  ["export/presets", "/api/export/presets"],
  ["export/presets/[id]", "/api/export/presets/[id]"],
  ["export/print-packages/[id]/download", "/api/export/print-packages/[id]/download"],
  ["export/projects/[id]", "/api/export/projects/[id]"],
  ["export/projects/[id]/cloud", "/api/export/projects/[id]/cloud"],
  ["export/projects/[id]/print-package", "/api/export/projects/[id]/print-package"],
  ["export/schedules", "/api/export/schedules"],
  ["export/schedules/[id]", "/api/export/schedules/[id]"],
  ["integrations", "/api/integrations"],
  ["integrations/[id]", "/api/integrations/[id]"],
  ["integrations/[id]/etsy/listings", "/api/integrations/[id]/etsy/listings"],
  ["integrations/[id]/hubspot/contacts", "/api/integrations/[id]/hubspot/contacts"],
  ["integrations/[id]/hubspot/deals", "/api/integrations/[id]/hubspot/deals"],
  ["integrations/[id]/mailchimp/campaigns", "/api/integrations/[id]/mailchimp/campaigns"],
  ["integrations/[id]/mailchimp/lists", "/api/integrations/[id]/mailchimp/lists"],
  ["integrations/[id]/printful/orders", "/api/integrations/[id]/printful/orders"],
  ["integrations/[id]/printful/products", "/api/integrations/[id]/printful/products"],
  ["integrations/[id]/shopify/products", "/api/integrations/[id]/shopify/products"],
  ["integrations/[id]/sync/products", "/api/integrations/[id]/sync/products"],
  ["integrations/[id]/woocommerce/products", "/api/integrations/[id]/woocommerce/products"],
  ["integrations/connect", "/api/integrations/connect"],
  ["integrations/sync-jobs/[id]", "/api/integrations/sync-jobs/[id]"],
  ["user/change-password", "/api/user/change-password"],
  ["user/profile", "/api/user/profile"],
  // T230 set E: packagepro routes on the mock lib/packagepro services stack.
  ["packagepro/admin/accounting", "/api/packagepro/admin/accounting"],
  ["packagepro/analytics/batch", "/api/packagepro/analytics/batch"],
  ["packagepro/analytics/track", "/api/packagepro/analytics/track"],
  ["packagepro/check-image-dpi", "/api/packagepro/check-image-dpi"],
  ["packagepro/checkout/session", "/api/packagepro/checkout/session"],
  ["packagepro/convert-to-pdf", "/api/packagepro/convert-to-pdf"],
  ["packagepro/designs/[id]/proof", "/api/packagepro/designs/[id]/proof"],
  ["packagepro/orders/[id]", "/api/packagepro/orders/[id]"],
  ["packagepro/orders/[id]/transitions", "/api/packagepro/orders/[id]/transitions"],
  ["packagepro/process-image", "/api/packagepro/process-image"],
  ["packagepro/remove-background", "/api/packagepro/remove-background"],
  ["packagepro/supplier/orders/[id]/accept", "/api/packagepro/supplier/orders/[id]/accept"],
  ["packagepro/supplier/orders/[id]/mark-ready", "/api/packagepro/supplier/orders/[id]/mark-ready"],
  ["packagepro/supplier/orders/[id]/reject", "/api/packagepro/supplier/orders/[id]/reject"],
  ["packagepro/suppliers/[id]/rfq", "/api/packagepro/suppliers/[id]/rfq"],
  ["packagepro/upscale-image", "/api/packagepro/upscale-image"],
  // T230 set F: fail-open proxies that fabricated data on backend failure.
  ["packagepro/supplier/orders", "/api/packagepro/supplier/orders"],
  ["packagepro/suppliers", "/api/packagepro/suppliers"],
  ["ecommerce/shipping/rates", "/api/ecommerce/shipping/rates"],
]

for (const [file, pathname] of FULLY_RETIRED) {
  test(`${pathname}: every method answers the retired 410 shape`, async () => {
    const mod = (await import(`../app/api/${file}/route.ts`)) as Record<
      string,
      Handler
    >
    for (const method of ALL_METHODS) {
      assert.equal(
        typeof mod[method],
        "function",
        `${pathname} must export ${method} as the retired handler`,
      )
      const res = await mod[method](fakeRequest, fakeCtx)
      assert.equal(res.status, 410, `${pathname} ${method} status`)
      assert.deepEqual(res.body, GONE_BODY, `${pathname} ${method} body`)
    }
  })
}

// /api/products/[id] is now fully retired (T228) and covered by the
// FULLY_RETIRED loop above: the formerly wrapper-covered PUT fabricated
// update success against the mock store.
