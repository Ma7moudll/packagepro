"use client"

import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { buildHomeStatCounts, homeStatsUnavailable, UNAVAILABLE_STAT, type HomeStatCounts } from "@/lib/home-stats"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  Search,
  Package,
  Leaf,
  Users,
  Sparkles,
  Award,
  Shield,
  ArrowRight,
  Factory,
  ShoppingBag,
  CheckCircle,
  Globe,
  Zap,
  Heart,
  Truck,
  Phone,
  Mail,
  MapPin,
  Code,
  Sticker,
  Coffee,
  MailOpen,
  ScrollText,
  CreditCard,
  Archive,
  Plug,
  Store,
  Calculator,
} from "lucide-react"
import Link from "next/link"
import { useLanguage } from "@/providers/language-provider"
import { HeroSection } from "@/components/home/hero-section"
import { OrderStagesSection } from "@/components/home/order-stages-section"

export default function HomePage() {
  const router = useRouter()
  const { language } = useLanguage()
  const [searchQuery, setSearchQuery] = useState("")
  const [selectedCategory, setSelectedCategory] = useState("all")
  const [statCounts, setStatCounts] = useState<HomeStatCounts>(UNAVAILABLE_STAT)
  const [statsLoading, setStatsLoading] = useState(true)
  // Transaction volume is not shown: its currency is not established (see lib/home-stats.ts).
  const stats = [
    {
      label: "صفقة مكتملة",
      labelEn: "Completed Deals",
      value: statCounts.completedDeals,
      icon: CheckCircle,
      color: "text-[#087F68]",
    },
    {
      label: "موردون مسجلون",
      labelEn: "Registered Vendors",
      value: statCounts.registeredFactories,
      icon: Factory,
      color: "text-blue-600",
    },
    {
      label: "عملاء مسجلون",
      labelEn: "Registered Customers",
      value: statCounts.activeTraders,
      icon: Users,
      color: "text-[#055E4D]",
    },
  ]

  // Fetch statistics on component mount
  useEffect(() => {
    const fetchStats = async () => {
      try {
        setStatsLoading(true)
        const response = await fetch("/api/stats")
        const data = await response.json()

        setStatCounts(buildHomeStatCounts(data))
      } catch (error) {
        console.error("Error fetching stats:", error)
      } finally {
        setStatsLoading(false)
      }
    }

    fetchStats()
  }, [])

  // Real catalogue categories (slugs from shared/catalog/products.ts, served by GET /api/catalog).
  const categories = [
    { name: "علب", nameEn: "Boxes", categoryKey: "boxes", icon: Package, description: "علب بريد ومنتجات وشحن مطبوعة بأبعادك", descriptionEn: "Custom printed mailing, product and shipping boxes", color: "bg-[#142D3B]" },
    { name: "أكياس", nameEn: "Bags", categoryKey: "bags", icon: ShoppingBag, description: "أكياس ورقية للحمل وأكياس بريد بعلامتك", descriptionEn: "Paper carrier bags and mailing bags with your branding", color: "bg-[#087F68]" },
    { name: "ملصقات", nameEn: "Labels & Stickers", categoryKey: "labels-stickers", icon: Sticker, description: "ملصقات وبطاقات مقصوصة للمنتجات", descriptionEn: "Die-cut labels and stickers", color: "bg-[#055E4D]" },
    { name: "أكياس بوتش", nameEn: "Pouches", categoryKey: "pouches", icon: Archive, description: "أكياس بوتش قائمة للأغذية والقهوة والتجزئة", descriptionEn: "Stand-up and doypack pouches", color: "bg-[#087F68]" },
    { name: "أكواب وأنابيب", nameEn: "Cups & Tubes", categoryKey: "cups-tubes", icon: Coffee, description: "أكواب ورقية وأنابيب كرتون مطبوعة", descriptionEn: "Printed paper cups and cardboard tubes", color: "bg-[#142D3B]" },
    { name: "مظاريف", nameEn: "Envelopes", categoryKey: "envelopes", icon: MailOpen, description: "مظاريف كرتون ومضلعة للمستندات والكتب", descriptionEn: "Cardboard and corrugated envelopes", color: "bg-[#087F68]" },
    { name: "ورق وشريط", nameEn: "Paper & Tape", categoryKey: "paper-tape", icon: ScrollText, description: "ورق تغليف وورق حرير وأشرطة لاصقة", descriptionEn: "Wrapping paper, tissue and adhesive tapes", color: "bg-[#055E4D]" },
    { name: "بطاقات", nameEn: "Cards", categoryKey: "cards", icon: CreditCard, description: "بطاقات أعمال وولاء وشكر وقوائم", descriptionEn: "Business, loyalty, thank-you and menu cards", color: "bg-[#142D3B]" },
  ]


  const productTypes = [
    "أكياس بلاستيك",
    "علب كرتون",
    "أطباق فويل",
    "أغلفة مرنة",
    "مواد مستدامة",
    "علب معدنية",
    "أكواب ورقية",
    "مناديل",
  ]

  const handleSearch = () => {
    // Build query parameters
    const params = new URLSearchParams()

    if (searchQuery.trim()) {
      params.set("search", searchQuery.trim())
    }

    if (selectedCategory && selectedCategory !== "all" && selectedCategory.trim()) {
      params.set("category", selectedCategory.trim())
    }

    // Navigate to products page with search params
    const queryString = params.toString()
    router.push(`/products${queryString ? `?${queryString}` : ""}`)
  }


  return (
    <div className="min-h-screen">
      <HeroSection />
      {/* Stats Section: hidden entirely when real counts are unavailable */}
      {(statsLoading || !homeStatsUnavailable(statCounts)) && (
      <section className="py-16 bg-white">
        <div className="container mx-auto px-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-8">
            {stats.map((stat, index) => (
              <div key={index} className="text-center group">
                <div className="flex justify-center mb-4">
                  <div className="w-16 h-16 bg-slate-100 rounded-xl flex items-center justify-center group-hover:scale-110 transition-transform">
                    <stat.icon className={`w-8 h-8 ${stat.color}`} />
                  </div>
                </div>
                <div className="text-4xl lg:text-6xl font-bold text-slate-900 mb-2">
                  {statsLoading ? (
                    <span className="inline-block h-10 w-20 bg-slate-200 rounded animate-pulse"></span>
                  ) : (
                    stat.value ?? "-"
                  )}
                </div>
                <div className="text-gray-600 font-medium">{language === "ar" ? stat.label : stat.labelEn}</div>
              </div>
            ))}
          </div>
        </div>
      </section>
      )}

      {/* Main Categories */}
      <section className="py-20 bg-slate-50">
        <div className="container mx-auto px-4">
          <div className="text-center mb-16">
            <h2 className="text-4xl lg:text-6xl font-bold text-slate-900 mb-4">
              {language === "ar" ? "الأقسام الرئيسية" : "Main Categories"}
            </h2>
            <p className="text-xl text-slate-600 max-w-6xl mx-auto">
              {language === "ar"
                ? "اكتشف مجموعتنا من منتجات التعبئة والتغليف"
                : "Discover our range of packaging products"}
            </p>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-8">
            {categories.map((category, index) => (
              <Card
                key={index}
                className="group hover:shadow-xl transition-all cursor-pointer border-0 shadow-lg hover:-translate-y-2"
              >
                <CardContent className="p-6 text-center"><div className={`w-16 h-16 ${category.color} rounded-xl flex items-center justify-center mx-auto mb-6`}><category.icon className="w-8 h-8 text-white" /></div>

                  <h3 className="text-xl font-bold text-slate-900 mb-2">
                    {language === "ar" ? category.name : category.nameEn}
                  </h3>
                  <p className="text-sm text-slate-500 mb-4">
                    {language === "ar" ? category.description : category.descriptionEn}
                  </p>

                  <Button
                    variant="outline"
                    className="w-full group-hover:bg-[#F7F5EF] group-hover:border-[#D8C5A5] bg-transparent transition-colors"
                    asChild
                  >
                    <Link href={`/products?category=${category.categoryKey}`}>
                      {language === "ar" ? "تصفح المنتجات" : "Browse Products"}
                      <ArrowRight className="w-4 h-4 me-2 rtl:-scale-x-100" />
                    </Link>
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      {/* How an order is handled */}
      <OrderStagesSection />

      {/* Materials (only what the product configurator offers) */}
      <section className="py-20 bg-green-50">
        <div className="container mx-auto px-4">
          <div className="max-w-6xl mx-auto text-center">
            <Badge className="bg-[#087F68] text-white mb-6 px-4 py-2">
              <Leaf className="w-4 h-4 mr-2" />
              {language === "ar" ? "الخامات" : "Materials"}
            </Badge>

            <h2 className="text-4xl lg:text-6xl font-bold text-slate-900 mb-6">
              {language === "ar" ? "اختر الخامة المناسبة" : "Choose the right material"}
            </h2>

            <p className="text-lg text-slate-600 mb-8">
              {language === "ar"
                ? "تتضمن خيارات الخامة في المنتجات الورق الكرافت. اطلع على الخيارات المتاحة لكل منتج في صفحته."
                : "Product material options include kraft paper. See the options available for each product on its page."}
            </p>

            <div className="mb-8 grid gap-4 text-start sm:grid-cols-2 lg:grid-cols-4">{[["ورق كرافت","صناديق شحن وأكياس"],["كرتون مضلع","حماية وشحن"],["ورق أبيض مستورد","علب مطوية فاخرة"],["ورق أبيض مصري","خيار اقتصادي"],["كرتون صلب","علب هدايا"],["بلاستيك مرن","أكياس وباوتش"],["شريط لاصق","إغلاق وتثبيت"],["ملصقات","هوية وتسمية"]].map(([t,d])=>(<div key={t} className="rounded-xl bg-white p-5"><h3 className="mb-1 font-bold text-[#142D3B]">{t}</h3><p className="text-sm text-slate-500">{d}</p></div>))}</div><Button asChild size="lg" className="bg-[#087F68] hover:bg-[#055E4D] max-w-full whitespace-normal h-auto min-h-10 text-center">
              <Link href="/products">
                {language === "ar" ? "تصفح المنتجات" : "Browse Products"}
                <ArrowRight className="w-5 h-5 me-2 rtl:-scale-x-100" />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* How It Works */}
      <section className="py-20 bg-[#142D3B]">
        <div className="container mx-auto px-4">
          <div className="text-center mb-12">
            <h2 className="text-4xl lg:text-6xl font-bold text-white mb-4">{language === "ar" ? "كيف يعمل النظام" : "How It Works"}</h2>
            <p className="text-xl text-[#DDF1E9]">{language === "ar" ? "خطوات طلب منتجات التغليف المخصصة" : "Steps for a custom packaging order"}</p>
          </div>
          <div className="grid items-center gap-12 lg:grid-cols-2">
            <ol className="space-y-4">
              {["اختيار المنتج","التصميم وخطوط القص","عرض سعر واحد","التصنيع والإنتاج","فحص الجودة","الشحن والتسليم"].map((step,i)=>(
                <li key={step} className="flex items-center gap-4 rounded-xl border border-white/15 p-4 text-white"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#087F68] font-bold">{i+1}</span><span className="text-lg font-semibold">{step}</span></li>
              ))}
            </ol>
            <div><img src="/brand/orbit.svg" alt="مراحل الطلب" className="mx-auto w-full max-w-md" /></div>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="py-20 bg-gradient-to-r from-[#087F68] to-[#055E4D] text-white">
        <div className="container mx-auto px-4 text-center">
          <h2 className="text-4xl lg:text-6xl font-bold mb-4">
            {language === "ar" ? "جاهز للبدء؟" : "Ready to Get Started?"}
          </h2>
          <p className="text-xl mb-8 max-w-2xl mx-auto text-slate-100">
            {language === "ar"
              ? "ابدأ طلب التغليف المخصص الخاص بك"
              : "Start your custom packaging order"}
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Button asChild size="lg" variant="secondary" className="text-[#087F68]">
              <Link href="/products">
                {language === "ar" ? "تصفح المنتجات" : "Browse Products"}
                <ArrowRight className="w-5 h-5 me-2 rtl:-scale-x-100" />
              </Link>
            </Button>
            <Button asChild size="lg" className="bg-[#142D3B] text-white hover:bg-[#055E4D]">
              <Link href="/contact">
                <Phone className="w-5 h-5 mr-2" />
                {language === "ar" ? "اتصل بنا" : "Contact Us"}
              </Link>
            </Button>
          </div>
        </div>
      </section>
    </div>
  )
}
