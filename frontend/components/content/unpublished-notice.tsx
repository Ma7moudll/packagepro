"use client"

import { Card, CardContent } from "@/components/ui/card"
import { useLanguage } from "@/providers/language-provider"

/**
 * The honest state of a content page that has no real content yet
 * (blog, inspirations, samples, sustainability, loyalty, about,
 * market-insights): say so up front instead of rendering fabricated
 * posts, stock-photo galleries, invented products with invented
 * prices, unverified certifications and partnerships, a fabricated
 * loyalty account, invented people and company history, or invented
 * market data.
 */
export function UnpublishedNotice({ what }: { what: "blog" | "inspirations" | "samples" | "sustainability" | "loyalty" | "about" | "market-insights" }) {
  const { language } = useLanguage()
  const text =
    what === "blog"
      ? language === "ar"
        ? { title: "المدونة غير متاحة بعد", description: "لا توجد مقالات منشورة حتى الآن." }
        : { title: "The blog is not available yet", description: "No articles have been published yet." }
      : what === "samples"
        ? language === "ar"
          ? { title: "طلب العينات غير متاح بعد", description: "لا توجد منتجات عينات حقيقية معروضة حتى الآن." }
          : { title: "Sample packs are not available yet", description: "No real sample products are listed yet." }
        : what === "sustainability"
          ? language === "ar"
            ? { title: "معلومات الاستدامة غير متاحة بعد", description: "لم يتم نشر معلومات استدامة موثقة حتى الآن." }
            : { title: "Sustainability details are not available yet", description: "No verified sustainability information has been published yet." }
          : what === "loyalty"
            ? language === "ar"
              ? { title: "برنامج الولاء غير متاح بعد", description: "لم يتم إطلاق برنامج ولاء حتى الآن." }
              : { title: "The loyalty program is not available yet", description: "No loyalty program has launched yet." }
            : what === "about"
              ? language === "ar"
                ? { title: "معلومات الشركة غير متاحة بعد", description: "لم يتم نشر معلومات موثقة عن الشركة حتى الآن." }
                : { title: "Company details are not available yet", description: "No verified company information has been published yet." }
              : what === "market-insights"
                ? language === "ar"
                  ? { title: "تحليلات السوق غير متاحة بعد", description: "لم يتم نشر بيانات سوق موثقة حتى الآن." }
                  : { title: "Market insights are not available yet", description: "No verified market data has been published yet." }
                : language === "ar"
                  ? { title: "صفحة الإلهام غير متاحة بعد", description: "لا يوجد محتوى منشور حتى الآن." }
                  : { title: "Inspirations are not available yet", description: "No content has been published yet." }
  return (
    <div className="container mx-auto px-4 py-20">
      <Card className="max-w-xl mx-auto text-center">
        <CardContent className="pt-8 pb-8">
          <h1 className="text-2xl font-bold text-slate-900 mb-3">{text.title}</h1>
          <p className="text-slate-600">{text.description}</p>
        </CardContent>
      </Card>
    </div>
  )
}
