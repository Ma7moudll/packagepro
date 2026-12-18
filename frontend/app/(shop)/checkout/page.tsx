"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useCartStore } from "@/lib/ecommerce/cart-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Loader2,
  CreditCard,
  AlertCircle,
  ShoppingCart,
  ArrowRight,
  ArrowLeft,
} from "lucide-react";
import { formatVatLabel, showVatLine } from "@/lib/admin/tax-settings";
import { useLanguage } from "@/providers/language-provider";
import { useAuth } from "@/providers/auth-provider";
import { checkoutApi, readCheckout } from "@/lib/api/checkout";
import {
  fetchPaymentMethods,
  initialPaymentMethod,
  paymentMethodName,
  paymentMethodPill,
  type PaymentMethodKey,
  type PaymentMethodOption,
} from "@/lib/checkout/payment-methods";
import { formatMoney } from "@/lib/money";
import { ApiClientError, GENERIC_ERROR_MESSAGE, mappedErrorText } from "@/lib/api/client";
import type { CheckoutResponse } from "@shared/types";
import { shippingSplitRows } from "@/lib/ecommerce/shipping-split";
import type { ShippingAddress } from "@/lib/ecommerce/types";

export default function CheckoutPage() {
  const { language } = useLanguage();
  const router = useRouter();
  const { user, isLoading: authLoading } = useAuth();
  const {
    cart,
    loading: cartLoading,
    error: cartError,
    refresh,
  } = useCartStore();

  const [recoveryChecking, setRecoveryChecking] = useState(true);
  const [recovered, setRecovered] = useState<CheckoutResponse | null>(null);
  const [recoveryError, setRecoveryError] = useState("");
  useEffect(() => {
    if (!user) return;
    let active = true;
    (async () => {
      try {
        if (!readCheckout(user.id)) {
          if (active) setRecoveryChecking(false);
          return;
        }
        const response = await checkoutApi.recover(user.id);
        if (active) {
          setRecovered(response.data);
          if (
            response.data?.paymentState === "succeeded" &&
            !response.data.cartChanged &&
            !response.data.recoveryRequired
          )
            checkoutApi.forgetUnstarted(user.id);
        }
      } catch (e) {
        if (active) {
          if (!(e instanceof ApiClientError && e.status === 404))
            setRecoveryError(
              language === "ar"
                ? "تعذر التحقق من الطلب المحفوظ. لا تبدأ دفعة أخرى."
                : "Could not verify saved checkout. Do not start another payment.",
            );
        }
      } finally {
        if (active) setRecoveryChecking(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user, language]);
  const [step, setStep] = useState<"shipping" | "payment">("shipping");
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodOption[] | null | undefined>(undefined);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethodKey | null>(null);
  const [placing, setPlacing] = useState(false);
  const [placeError, setPlaceError] = useState("");

  // The selector is built from the methods endpoint (contract),
  // fetched when the payment step opens. A failed or empty
  // response leaves paymentMethods null: the page then shows
  // a notice and never invents an enabled method.
  useEffect(() => {
    if (step !== "payment" || paymentMethods !== undefined) return;
    let live = true;
    fetchPaymentMethods().then((options) => {
      if (!live) return;
      setPaymentMethods(options);
      setSelectedMethod(options ? initialPaymentMethod(options) : null);
    });
    return () => {
      live = false;
    };
  }, [step, paymentMethods]);

  const placeBankTransferOrder = async () => {
    if (!user || placing) return;
    setPlacing(true);
    setPlaceError("");
    try {
      const res = await checkoutApi.checkout(
        {
          shippingAddress: {
            name: shippingAddress.name,
            phone: shippingAddress.phone,
            email: shippingAddress.email,
            street: shippingAddress.street,
            city: shippingAddress.city,
            state: shippingAddress.state,
            postalCode: shippingAddress.postalCode,
            country: shippingAddress.country,
          },
          designSessionId,
          paymentMethod: "bank_transfer",
          language: language === "ar" ? "ar" : "en",
        },
        user.id,
      );
      if (res.data?.recoveryRequired || res.data?.cartChanged) {
        // Already a translated pair — shown as-is.
        setPlaceError(
          language === "ar"
            ? "الطلب محفوظ ويحتاج مراجعة. لا تبدأ دفعة أخرى."
            : "Saved checkout needs review. Do not start another payment.",
        );
        return;
      }
      if (!res.success || !res.data?.orderId) {
        // T138: a 2xx success:false envelope (or a
        // success without an order id) carries a raw
        // server message — it is NEVER rendered. The
        // customer gets the translated generic pair.
        setPlaceError(GENERIC_ERROR_MESSAGE[language === "ar" ? "ar" : "en"]);
        return;
      }
      checkoutApi.forgetUnstarted(user.id);
      router.push(`/orders/${res.data.orderId}`);
    } catch (error) {
      // ApiClientError.message is the error-code table's
      // customer wording — a 409 PAYMENT_METHOD_UNAVAILABLE
      // arrives here already mapped, in the page's language.
      // Anything else thrown (a network failure's raw
      // browser text) goes through mappedErrorText, which
      // substitutes the translated generic — raw error
      // text is never rendered (T138).
      setPlaceError(mappedErrorText(error));
    } finally {
      setPlacing(false);
    }
  };

  const [error, setError] = useState("");

  const [shippingAddress, setShippingAddress] = useState<ShippingAddress>({
    name: user?.name || "",
    phone: "",
    email: user?.email || "",
    street: "",
    city: "",
    state: "",
    postalCode: "",
    country: "Egypt",
  });

  useEffect(() => {
    if (authLoading) return;
    if (!user) {
      router.push("/login?redirect=/checkout");
      return;
    }
    refresh();
  }, [user, refresh, router, authLoading]);

  const items = cart?.items ?? [];
  const summary = cart?.summary;
  const designSessionId =
    items.find((i) => i.sessionId)?.sessionId ?? undefined;

  if (user && (recovered || recoveryError || recoveryChecking))
    return (
      <div
        className="container mx-auto max-w-lg py-8 px-4 space-y-4"
        dir={language === "ar" ? "rtl" : "ltr"}
      >
        <h1 className="text-2xl font-bold">
          {language === "ar" ? "استعادة الطلب" : "Recover checkout"}
        </h1>
        {recoveryChecking ? (
          <p>
            {language === "ar"
              ? "جارٍ التحقق من الطلب المحفوظ..."
              : "Checking saved checkout..."}
          </p>
        ) : (
          <>
            <p role="status">
              {recoveryError ||
                (recovered?.cartChanged
                  ? language === "ar"
                    ? "تغيرت السلة. راجع الكميات في الطلب والسلة قبل أي دفعة أخرى."
                    : "The cart changed. Review order and cart quantities before another payment."
                  : language === "ar"
                    ? "تم العثور على الطلب المحفوظ. لن يتم إنشاء طلب جديد."
                    : "Saved checkout found. No new order will be created.")}
            </p>
            {recovered && (
              <div className="text-sm space-y-1">
                <p>
                  {language === "ar" ? "حالة الاستعادة" : "Recovery state"}:{" "}
                  {recovered.attemptState}
                </p>
                <p>
                  {language === "ar"
                    ? "حالة الطلب الحالية"
                    : "Current order state"}
                  :{" "}
                  {recovered.orderState ??
                    (language === "ar" ? "غير متاحة" : "Unavailable")}
                </p>
                <p>
                  {language === "ar"
                    ? "حالة الدفع المحلية"
                    : "Local payment state"}
                  :{" "}
                  {recovered.localPaymentState ??
                    (language === "ar" ? "غير متاحة" : "Unavailable")}
                </p>
              </div>
            )}
            {recovered?.orderId && (
              <Button
                onClick={() => router.push(`/orders/${recovered.orderId}`)}
              >
                {language === "ar" ? "مراجعة الطلب" : "Review order"}
              </Button>
            )}
            {recovered && (
              <p>
                {language === "ar"
                  ? "راجع الطلب أو تواصل مع الدعم. لا تبدأ دفعة جديدة."
                  : "Review the order or contact support. Do not start a new payment."}
              </p>
            )}
          </>
        )}
      </div>
    );
  if (cartLoading) {
    return (
      <div className="min-h-screen bg-slate-50 py-8">
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
        </div>
      </div>
    );
  }

  if (!user) {
    return null;
  }

  if (cartError) {
    return (
      <div className="min-h-screen bg-slate-50 py-8">
        <div className="container mx-auto px-4 max-w-lg">
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{cartError}</AlertDescription>
          </Alert>
        </div>
      </div>
    );
  }

  if (items.length === 0) {
    router.replace("/cart");
    return null;
  }

  const handleShippingSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setStep("payment");
  };

  const currency = cart?.currency || "EGP";

  // 4c: one shipping row per vendor group when the cart spans multiple
  // productTypes (multiple purchase orders will ship separately); the flat
  // row stays for single-group carts.
  const splitRows = shippingSplitRows(summary, items);

  return (
    <div className="min-h-screen bg-slate-50 py-8">
      <div className="container mx-auto px-4 max-w-6xl">
        <h1 className="text-3xl font-bold mb-8">
          {language === "ar" ? "إتمام الطلب" : "Checkout"}
        </h1>

        {/* Progress Steps */}
        <div className="mb-8">
          <div className="flex items-center justify-between max-w-md">
            {(["shipping", "payment"] as const).map((s, idx) => (
              <div key={s} className="flex items-center gap-2">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                    step === s
                      ? "bg-[#087F68] text-white"
                      : "bg-slate-200 text-slate-600"
                  }`}
                >
                  {idx + 1}
                </div>
                <span className="font-medium text-sm hidden sm:inline">
                  {s === "shipping"
                    ? language === "ar"
                      ? "الشحن"
                      : "Shipping"
                    : language === "ar"
                      ? "الدفع"
                      : "Payment"}
                </span>
                {idx === 0 && (
                  <div className="flex-1 h-0.5 bg-slate-200 mx-4 w-16" />
                )}
              </div>
            ))}
          </div>
        </div>

        {error && (
          <Alert variant="destructive" className="mb-6">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main Content */}
          <div className="lg:col-span-2 space-y-6">
            {step === "shipping" && (
              <Card>
                <CardHeader>
                  <CardTitle>
                    {language === "ar" ? "عنوان الشحن" : "Shipping Address"}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleShippingSubmit} className="space-y-4">
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <Label htmlFor="name">
                          {language === "ar" ? "الاسم الكامل" : "Full Name"} *
                        </Label>
                        <Input
                          id="name"
                          value={shippingAddress.name}
                          onChange={(e) =>
                            setShippingAddress({
                              ...shippingAddress,
                              name: e.target.value,
                            })
                          }
                          required
                        />
                      </div>
                      <div>
                        <Label htmlFor="phone">
                          {language === "ar" ? "الهاتف" : "Phone"} *
                        </Label>
                        <Input
                          id="phone"
                          type="tel"
                          value={shippingAddress.phone}
                          onChange={(e) =>
                            setShippingAddress({
                              ...shippingAddress,
                              phone: e.target.value,
                            })
                          }
                          required
                        />
                      </div>
                    </div>
                    <div>
                      <Label htmlFor="email">
                        {language === "ar" ? "البريد الإلكتروني" : "Email"}
                      </Label>
                      <Input
                        id="email"
                        type="email"
                        value={shippingAddress.email}
                        onChange={(e) =>
                          setShippingAddress({
                            ...shippingAddress,
                            email: e.target.value,
                          })
                        }
                      />
                    </div>
                    <div>
                      <Label htmlFor="street">
                        {language === "ar" ? "العنوان" : "Address"} *
                      </Label>
                      <Input
                        id="street"
                        value={shippingAddress.street}
                        onChange={(e) =>
                          setShippingAddress({
                            ...shippingAddress,
                            street: e.target.value,
                          })
                        }
                        required
                      />
                    </div>
                    <div className="grid grid-cols-3 gap-4">
                      <div>
                        <Label htmlFor="city">
                          {language === "ar" ? "المدينة" : "City"} *
                        </Label>
                        <Input
                          id="city"
                          value={shippingAddress.city}
                          onChange={(e) =>
                            setShippingAddress({
                              ...shippingAddress,
                              city: e.target.value,
                            })
                          }
                          required
                        />
                      </div>
                      <div>
                        <Label htmlFor="state">
                          {language === "ar" ? "المنطقة" : "State"} *
                        </Label>
                        <Input
                          id="state"
                          value={shippingAddress.state}
                          onChange={(e) =>
                            setShippingAddress({
                              ...shippingAddress,
                              state: e.target.value,
                            })
                          }
                          required
                        />
                      </div>
                      <div>
                        <Label htmlFor="postalCode">
                          {language === "ar" ? "الرمز البريدي" : "Zip Code"} *
                        </Label>
                        <Input
                          id="postalCode"
                          value={shippingAddress.postalCode}
                          onChange={(e) =>
                            setShippingAddress({
                              ...shippingAddress,
                              postalCode: e.target.value,
                            })
                          }
                          required
                        />
                      </div>
                    </div>
                    <div>
                      <Label htmlFor="country">
                        {language === "ar" ? "الدولة" : "Country"} *
                      </Label>
                      <Input
                        id="country"
                        value={shippingAddress.country}
                        onChange={(e) =>
                          setShippingAddress({
                            ...shippingAddress,
                            country: e.target.value,
                          })
                        }
                        required
                      />
                    </div>
                    <Button type="submit" className="w-full">
                      {language === "ar"
                        ? "المتابعة للدفع"
                        : "Continue to Payment"}
                      <ArrowRight className="h-4 w-4 ms-2 rtl:-scale-x-100" />
                    </Button>
                  </form>
                </CardContent>
              </Card>
            )}

            {step === "payment" && (
              <Card>
                <CardHeader>
                  <CardTitle>
                    {language === "ar" ? "طريقة الدفع" : "Payment Method"}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  {paymentMethods === undefined ? (
                    <p className="text-sm text-slate-500">
                      {language === "ar" ? "جارٍ تحميل طرق الدفع…" : "Loading payment methods…"}
                    </p>
                  ) : paymentMethods === null ? (
                    <>
                      <Alert>
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>
                          {language === "ar"
                            ? "تعذر تحميل طرق الدفع. حاول مرة أخرى لاحقًا."
                            : "Payment methods could not be loaded. Please try again later."}
                        </AlertDescription>
                      </Alert>
                    </>
                  ) : (
                    <>
                      <div
                        className="space-y-2"
                        role="radiogroup"
                        aria-label={language === "ar" ? "طريقة الدفع" : "Payment Method"}
                      >
                        {paymentMethods.map((method) => (
                          <label
                            key={method.key}
                            className={`flex items-center gap-2 rounded-md border p-3 text-sm ${
                              method.enabled
                                ? "cursor-pointer"
                                : "cursor-not-allowed opacity-50"
                            } ${selectedMethod === method.key ? "border-slate-900" : ""}`}
                          >
                            <input
                              type="radio"
                              name="payment-method"
                              value={method.key}
                              checked={selectedMethod === method.key}
                              disabled={!method.enabled}
                              onChange={() => setSelectedMethod(method.key)}
                            />
                            <span className="flex-1">{paymentMethodName(method.key, language)}</span>
                            {paymentMethodPill(method, language) && (
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                                {paymentMethodPill(method, language)}
                              </span>
                            )}
                          </label>
                        ))}
                      </div>

                      {selectedMethod === "bank_transfer" && (
                        <div className="space-y-3">
                          <p className="text-sm text-slate-600">
                            {language === "ar"
                              ? "ادفع بالتحويل البنكي. أكّد طلبك وستظهر تفاصيل التحويل ومرجع الدفع في صفحة الطلب."
                              : "Pay by bank transfer. Place your order and the transfer details and your payment reference will appear on the order page."}
                          </p>
                          {placeError && (
                            <Alert variant="destructive">
                              <AlertCircle className="h-4 w-4" />
                              <AlertDescription>{placeError}</AlertDescription>
                            </Alert>
                          )}
                          <Button onClick={placeBankTransferOrder} disabled={placing} className="w-full">
                            {placing
                              ? language === "ar"
                                ? "جارٍ إنشاء الطلب…"
                                : "Placing order…"
                              : language === "ar"
                                ? "تأكيد الطلب"
                                : "Place order"}
                          </Button>
                        </div>
                      )}

                    </>
                  )}
                  <Button
                    variant="ghost"
                    onClick={() => setStep("shipping")}
                    className="w-full"
                  >
                    <ArrowLeft className="h-4 w-4 me-2 rtl:-scale-x-100" />
                    {language === "ar" ? "العودة للشحن" : "Back to shipping"}
                  </Button>
                </CardContent>
              </Card>
            )}
          </div>

          {/* Order Summary Sidebar */}
          <div className="lg:col-span-1">
            <Card className="sticky top-4">
              <CardHeader>
                <CardTitle>
                  {language === "ar" ? "ملخص الطلب" : "Order Summary"}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2">
                  {items.map((item) => (
                    <div key={item.id} className="flex justify-between text-sm">
                      <span className="flex items-center gap-2 min-w-0">
                        {item.thumbnail ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={item.thumbnail}
                            alt={item.name || item.productType}
                            className="w-10 h-10 rounded object-cover shrink-0"
                          />
                        ) : (
                          <ShoppingCart className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                        <span className="truncate">
                          {item.name || item.productType} x {item.quantity}
                        </span>
                      </span>
                      <span>{item.totalPrice == null ? (language === "ar" ? "السعر عند الطلب" : "Price on request") : formatMoney(item.totalPrice, currency)}</span>
                    </div>
                  ))}
                </div>
                {summary && (
                  <div className="border-t pt-4 space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-600">
                        {language === "ar" ? "المجموع الفرعي" : "Subtotal"}
                      </span>
                      <span>{formatMoney(summary.subtotal, currency)}</span>
                    </div>
                    {showVatLine(summary.tax) && (
                      <div className="flex justify-between text-sm">
                        <span className="text-slate-600">
                          {summary.taxRate
                            ? formatVatLabel(summary.taxRate, language)
                            : language === "ar"
                              ? "الضريبة"
                              : "Tax"}
                        </span>
                        <span>{formatMoney(summary.tax, currency)}</span>
                      </div>
                    )}
                    {splitRows.length > 1 ? (
                      splitRows.map((row) => (
                        <div
                          key={row.productType}
                          className="flex justify-between text-sm"
                        >
                          <span className="text-slate-600">
                            {language === "ar"
                              ? `الشحن — ${row.productType}`
                              : `Shipping — ${row.productType.charAt(0).toUpperCase()}${row.productType.slice(1)}`}
                          </span>
                          <span>{formatMoney(row.shipping, currency)}</span>
                        </div>
                      ))
                    ) : (
                      <div className="flex justify-between text-sm">
                        <span className="text-slate-600">
                          {language === "ar" ? "الشحن" : "Shipping"}
                        </span>
                        <span>
                          {summary.shipping === 0
                            ? language === "ar"
                              ? "مجاني"
                              : "Free"
                            : formatMoney(summary.shipping, currency)}
                        </span>
                      </div>
                    )}
                    <div className="border-t pt-2 flex justify-between font-semibold">
                      <span>{language === "ar" ? "الإجمالي" : "Total"}</span>
                      <span>{formatMoney(summary.total, currency)}</span>
                    </div>
                    <p className="text-xs text-slate-500 text-center pt-2">
                      {language === "ar"
                        ? "تخضع الأسعار لتأكيد الخادم عند إنشاء الطلب"
                        : "Prices are confirmed server-side when the order is created"}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
