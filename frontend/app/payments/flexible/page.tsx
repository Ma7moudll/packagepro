"use client"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { CreditCard, Clock, CheckCircle } from "lucide-react"
import { useLanguage } from "@/providers/language-provider"
import Link from "next/link"

export default function FlexiblePaymentsPage() {
  const { language } = useLanguage()
  const ar = language === "ar"

  const paymentOptions = [
    {
      icon: CheckCircle,
      title: ar ? "التحويل البنكي" : "Bank Transfer",
      status: ar ? "متاح الآن" : "Available now",
      available: true,
      description: ar
        ? "أكّد طلبك وستظهر تفاصيل التحويل ومرجع الدفع في صفحة الطلب."
        : "Place your order and the transfer details and payment reference appear on the order page.",
    },
    {
      icon: CreditCard,
      title: "Fawry & InstaPay",
      status: ar ? "قريبًا" : "Coming soon",
      available: false,
      description: ar
        ? "الدفع عبر فوري وانستاباي قريبًا."
        : "Payment through Fawry and InstaPay is coming soon.",
    },
    {
      icon: Clock,
      title: ar ? "valU والتقسيط عبر البنوك" : "valU & Bank Installments",
      status: ar ? "قريبًا" : "Coming soon",
      available: false,
      description: ar
        ? "الدفع عبر valU والتقسيط عن طريق البنوك قريبًا."
        : "Payment through valU and installments through banks are coming soon.",
    },
  ]

  return (
    <div className="container mx-auto px-4 py-12">
      <div className="text-center mb-12">
        <Badge className="mb-4 bg-emerald-100 text-emerald-800">
          <CreditCard className="h-4 w-4 mr-2" />
          {ar ? "طرق الدفع" : "Payment Options"}
        </Badge>
        <h1 className="text-4xl lg:text-5xl font-bold text-slate-900 mb-4">
          {ar ? "طرق الدفع" : "Ways to Pay"}
        </h1>
        <p className="text-xl text-slate-600 max-w-3xl mx-auto">
          {ar
            ? "التحويل البنكي متاح الآن، وطرق دفع أخرى قريبًا."
            : "Bank transfer is available now. More ways to pay are coming soon."}
        </p>
      </div>

      <div className="grid md:grid-cols-3 gap-6 mb-12">
        {paymentOptions.map((option) => {
          const Icon = option.icon
          return (
            <Card key={option.title} className="hover:shadow-lg transition-shadow">
              <CardHeader>
                <div className="flex items-center gap-3 mb-2">
                  <div className="p-3 bg-emerald-100 rounded-lg">
                    <Icon className="h-6 w-6 text-emerald-600" />
                  </div>
                  <CardTitle>{option.title}</CardTitle>
                </div>
                <CardDescription>{option.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <Badge variant={option.available ? "default" : "secondary"}>{option.status}</Badge>
              </CardContent>
            </Card>
          )
        })}
      </div>

      <Card className="bg-gradient-to-r from-emerald-50 to-blue-50 border-emerald-200">
        <CardContent className="pt-6">
          <div className="text-center">
            <h2 className="text-2xl font-bold text-slate-900 mb-4">
              {ar ? "جاهز للبدء؟" : "Ready to Get Started?"}
            </h2>
            <p className="text-slate-600 mb-6 max-w-2xl mx-auto">
              {ar
                ? "اختر طريقة الدفع المتاحة عند إنشاء طلب جديد"
                : "Choose an available payment method when creating a new order"}
            </p>
            <div className="flex justify-center gap-4">
              <Button asChild className="bg-emerald-600 hover:bg-emerald-700">
                <Link href="/products">{ar ? "تصفح المنتجات" : "Browse Products"}</Link>
              </Button>
              <Button variant="outline" asChild>
                <Link href="/contact">{ar ? "اتصل بنا" : "Contact Us"}</Link>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
