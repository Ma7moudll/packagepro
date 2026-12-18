"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { useLanguage } from "@/providers/language-provider"

// Native React port of the former /brand/hero-exact.html iframe (same markup,
// classes and copy). Styling comes from the local Tailwind build; no CDN.
const pillars = [
  {
    titleAr: "تسعير موحّد",
    titleEn: "Unified Pricing",
    descAr: "عرض واحد معتمد بلا دوشة موردين",
    descEn: "One approved quote, no vendor hassle",
    icon: (
      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /><path d="m9 15 2 2 4-4" /></svg>
    ),
    tone: "bg-[#5ED4BA]/15 text-[#5ED4BA]",
  },
  {
    titleAr: "تخصيص وتصميم",
    titleEn: "Design & Die-cut",
    descAr: "معاينة 2D/3D مع خطوط القص",
    descEn: "2D/3D preview with cut lines",
    icon: (
      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /><polyline points="3.27 6.96 12 12.01 20.73 6.96" /><line x1="12" y1="22.08" x2="12" y2="12" /></svg>
    ),
    tone: "bg-[#5ED4BA]/15 text-[#5ED4BA]",
  },
  {
    titleAr: "إشراف وجودة",
    titleEn: "QC & Supervision",
    descAr: "متابعة الإنتاج وفحص قبل الشحن",
    descEn: "Inspected prior to dispatch",
    icon: (
      <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" /></svg>
    ),
    tone: "bg-[#D8C5A5]/20 text-[#D8C5A5]",
  },
]

export function HeroSection() {
  const router = useRouter()
  const { language } = useLanguage()
  const ar = language === "ar"
  const [query, setQuery] = useState("")

  return (
    <section className="bg-[#142D3B] text-[#F7F5EF]">
      <div className="max-w-7xl mx-auto px-5 py-20 lg:py-28 grid lg:grid-cols-12 gap-16 lg:gap-20 items-center min-h-[calc(100vh-4rem)]">
        <div className="lg:col-span-6 space-y-14">
          <div className="inline-flex items-center gap-2 bg-white/10 border border-white/15 text-[#5ED4BA] text-xs font-semibold px-3.5 py-1.5 rounded-full">
            <span className="w-2 h-2 rounded-full bg-[#5ED4BA]"></span>
            <span>{ar ? "إدارة كاملة للتغليف المخصص في مصر" : "Managed Custom Packaging in Egypt"}</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-bold text-white leading-[1.9] tracking-tight">
            {ar ? (
              <>اطلب تغليفك مرة واحدة،<br />وخلّي الباقي <span className="text-[#5ED4BA]">علينا.</span></>
            ) : (
              <>Request your packaging once.<br />We manage <span className="text-[#5ED4BA]">the rest.</span></>
            )}
          </h1>

          <p className="text-[#C7D6DE] text-base sm:text-lg leading-relaxed max-w-xl">
            {ar
              ? "نستبدل دوشة المصانع وتفاوت الأسعار بمنصة واحدة: مراجعة مواصفات، تصميم خطوط القص، تسعير معتمد واحد، وفحص جودة قبل الشحن."
              : "Skip supplier chaos. One managed platform for spec review, die-line preparation, a single approved quote, and quality checks before dispatch."}
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              const q = query.trim()
              router.push(q ? `/products?search=${encodeURIComponent(q)}` : "/products")
            }}
            className="bg-[#F7F5EF] p-2 rounded-xl flex flex-col gap-2 max-w-xl"
          >
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={ar ? "ابحث عن علبة، كيس، شريط تغليف..." : "Search for a box, bag, packaging tape..."}
              className="flex-1 bg-transparent text-[#142D3B] text-sm font-medium px-3 py-2.5 outline-none"
            />
            <div className="flex gap-2">
              <button type="submit" className="bg-[#087F68] hover:bg-[#055E4D] text-white text-sm font-semibold px-6 py-2.5 rounded-lg transition shrink-0">
                {ar ? "ابدأ طلب السعر ←" : "Start Quote →"}
              </button>
            </div>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-white/15 max-w-xl">
            {pillars.map((p) => (
              <div key={p.titleEn} className="flex items-start gap-2.5 bg-white/5 border border-white/10 rounded-xl p-3">
                <span className={`w-8 h-8 rounded-lg ${p.tone} flex items-center justify-center shrink-0`}>{p.icon}</span>
                <div>
                  <div className="text-xs font-bold text-white">{ar ? p.titleAr : p.titleEn}</div>
                  <div className="text-[11px] text-[#9BB3BF] leading-snug mt-0.5">{ar ? p.descAr : p.descEn}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-6 relative">
          <div className="rounded-2xl overflow-hidden border border-white/15 shadow-2xl bg-[#F7F5EF]">
            <img src="/brand/hero-collection.jpg" alt={ar ? "تطبيقات تغليف PackagePro" : "PackagePro packaging applications"} className="w-full h-[360px] sm:h-[430px] object-cover" />
          </div>

          <div className="pp-float-a hidden sm:flex items-center gap-3 bg-white text-[#142D3B] px-4 py-3 rounded-xl shadow-xl border border-[#D6D0C2] absolute -bottom-5 -right-4">
            <div className="w-9 h-9 rounded-lg bg-[#DDF1E9] text-[#055E4D] flex items-center justify-center font-bold text-sm">✓</div>
            <div>
              <div className="text-[11px] font-bold text-[#055E4D]">{ar ? "عرض سعر واحد معتمد" : "One approved quote"}</div>
              <div className="text-xs font-bold text-[#142D3B]">{ar ? "عرض السعر المعتمد جاهز" : "Approved quote is ready"}</div>
            </div>
          </div>

          <div className="pp-float-b hidden sm:flex items-center gap-2.5 bg-[#142D3B]/95 text-white px-4 py-2.5 rounded-xl shadow-xl border border-white/15 absolute -top-4 -left-3 backdrop-blur">
            <span className="w-2.5 h-2.5 rounded-full bg-[#5ED4BA]"></span>
            <span className="text-xs font-semibold">{ar ? "فحص الجودة: مطابق للمواصفات" : "QC Inspection: Passed"}</span>
          </div>
        </div>
      </div>
    </section>
  )
}
