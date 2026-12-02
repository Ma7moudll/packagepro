/**
 * T86: the site footer's strings, in one table, and the
 * site contact block.
 *
 * The Arabic column was reviewed in the Dec 2, 2026 Arabic
 * pass (user-requested): every line checked and corrected
 * where needed. Where the navbar's own translations already
 * had a wording (products, B2B portal), the same wording is
 * reused here.
 */
export const FOOTER_STRINGS = {
  tagline: {
    en: "Premium packaging solutions for businesses and events. Quality materials, custom designs, and exceptional service.",
    ar: "حلول تغليف متميزة للشركات والمناسبات. خامات عالية الجودة وتصاميم مخصصة وخدمة استثنائية.",
  },
  quickLinks: { en: "Quick Links", ar: "روابط سريعة" },
  products: { en: "Products", ar: "المنتجات" },
  industries: { en: "Industries", ar: "القطاعات" },
  wholesale: { en: "Wholesale", ar: "الجملة" },
  templates: { en: "Templates", ar: "قوالب" },
  sendBrief: { en: "Send Brief", ar: "إرسال طلب مخصص" },
  samples: { en: "Samples", ar: "عينات" },
  inspirations: { en: "Inspirations", ar: "إلهام" },
  solutions: { en: "Solutions", ar: "الحلول" },
  b2bPortal: { en: "B2B Portal", ar: "بوابة الشركات" },
  whiteLabel: { en: "White Label", ar: "العلامة البيضاء" },
  warehousing: { en: "Warehousing", ar: "التخزين" },
  flexiblePayments: { en: "Flexible Payments", ar: "دفع مرن" },
  sustainability: { en: "Sustainability", ar: "الاستدامة" },
  contactInfo: { en: "Contact Info", ar: "معلومات الاتصال" },
  newsletter: { en: "Newsletter", ar: "النشرة البريدية" },
  emailPlaceholder: { en: "Your email", ar: "بريدك الإلكتروني" },
  subscribe: { en: "Subscribe", ar: "اشترك" },
  privacyPolicy: { en: "Privacy Policy", ar: "سياسة الخصوصية" },
  termsOfService: { en: "Terms of Service", ar: "شروط الخدمة" },
  shippingInfo: { en: "Shipping Info", ar: "معلومات الشحن" },
} as const

export type FooterStringKey = keyof typeof FOOTER_STRINGS

export function footerText(key: FooterStringKey, language: string): string {
  const entry = FOOTER_STRINGS[key]
  return language === "ar" ? entry.ar : entry.en
}

export function copyrightLine(language: string, year: number): string {
  return language === "ar"
    ? `© ${year} PackagePro. جميع الحقوق محفوظة.`
    : `© ${year} PackagePro. All rights reserved.`
}
