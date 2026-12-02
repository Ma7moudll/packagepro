"use client"

import Link from "next/link"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { TrendingDown, DollarSign, ArrowRight } from "lucide-react"
import { useLanguage } from "@/providers/language-provider"
import { useToast } from "@/hooks/use-toast"


export default function WholesalePage() {
  const { language } = useLanguage()
  const { toast } = useToast()
  return (
    <div className="container mx-auto px-4 py-12">
      {/* Header */}
      <div className="text-center mb-12">
        <Badge className="mb-4 bg-blue-100 text-blue-800">
          <TrendingDown className="h-4 w-4 mr-2" />
          {language === "ar" ? "تسعير الجملة" : "Wholesale Pricing"}
        </Badge>
        <h1 className="text-4xl lg:text-5xl font-bold text-slate-900 mb-4">
          {language === "ar" ? "خفض التكاليف مع تسعير الجملة" : "Lower Your Costs with Wholesale Packaging"}
        </h1>
        <p className="text-xl text-slate-600 max-w-3xl mx-auto">
          {language === "ar"
            ? "اشترِ المزيد ووفّر المزيد - كلما كان الطلب أكبر، وفّرت أكثر"
            : "Buy more, save more - the bigger your order, the more you save"}
        </p>
      </div>

      {/* Benefits Grid */}
      <div className="grid md:grid-cols-3 gap-6 mb-12">
        <Card>
          <CardContent className="pt-6">
            <TrendingDown className="h-8 w-8 text-blue-600 mb-4" />
            <h3 className="font-semibold text-lg mb-2">
              {language === "ar" ? "أسعار الكميات" : "Volume Pricing"}
            </h3>
            <p className="text-sm text-slate-600">
              {language === "ar"
                ? "أسعار أفضل للكميات الكبيرة تُؤكَّد في عرض السعر"
                : "Better unit prices for larger orders, confirmed in your quote"}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <DollarSign className="h-8 w-8 text-blue-600 mb-4" />
            <h3 className="font-semibold text-lg mb-2">
              {language === "ar" ? "تسعير شفاف" : "Transparent Pricing"}
            </h3>
            <p className="text-sm text-slate-600">
              {language === "ar"
                ? "أسعار واضحة بدون مفاجآت"
                : "Clear prices with no surprises"}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* CTA */}
      <Card className="mt-12 bg-gradient-to-r from-blue-50 to-emerald-50 border-blue-200">
        <CardContent className="pt-6">
          <div className="text-center">
            <h2 className="text-2xl font-bold text-slate-900 mb-4">
              {language === "ar" ? "جاهز للبدء؟" : "Ready to Get Started?"}
            </h2>
            <p className="text-slate-600 mb-6 max-w-2xl mx-auto">
              {language === "ar"
                ? "تواصل معنا للحصول على عرض سعر مخصص لتسعير الجملة"
                : "Contact us to get a custom quote for wholesale pricing"}
            </p>
            <div className="flex justify-center gap-4">
              <Button asChild className="bg-blue-600 hover:bg-blue-700">
                <Link href="/contact">
                  {language === "ar" ? "طلب عرض سعر" : "Request Quote"}
                </Link>
              </Button>
              <Button variant="outline" asChild>
                <Link href="/products">
                  {language === "ar" ? "تصفح المنتجات" : "Browse Products"}
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

