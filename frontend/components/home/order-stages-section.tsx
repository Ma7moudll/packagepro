"use client"

import { useEffect, useState } from "react"

// Native React port of the former /brand/order-stages.html iframe (same markup,
// classes, copy and 3.2s autoplay). Local Tailwind build; no CDN.
const stages = [
  {
    "num": 1,
    "title": "الإعداد والتسعير",
    "en": "Setup & Pricing",
    "desc": "اختر المنتج وخياراته. يظهر السعر للمنتجات التي لها شرائح أسعار، وتُسعَّر المنتجات الأخرى بعرض سعر.",
    "badge": "حالة الطلب: مسودة / قيد التسعير",
    "rule": "السعر التلقائي فقط للشرائح المعتمدة، وغير ذلك بعرض سعر واحد من PackagePro.",
    "svg": "<svg viewBox=\"0 0 260 150\" width=\"100%\" dir=\"ltr\" xmlns=\"http://www.w3.org/2000/svg\">\n            <rect x=\"20\" y=\"20\" width=\"220\" height=\"110\" rx=\"12\" fill=\"#142D3B\" stroke=\"#5ED4BA\" stroke-width=\"1.8\"/>\n            <g class=\"anim-float\">\n              <rect x=\"40\" y=\"42\" width=\"84\" height=\"66\" rx=\"8\" fill=\"#D8C5A5\"/>\n              <rect x=\"74\" y=\"42\" width=\"16\" height=\"66\" fill=\"#087F68\"/>\n            </g>\n            <rect x=\"140\" y=\"44\" width=\"80\" height=\"16\" rx=\"4\" fill=\"#5ED4BA\" opacity=\"0.9\"/>\n            <rect x=\"140\" y=\"68\" width=\"60\" height=\"10\" rx=\"3\" fill=\"#FFFFFF\" opacity=\"0.5\"/>\n            <rect x=\"140\" y=\"88\" width=\"76\" height=\"20\" rx=\"5\" fill=\"#087F68\"/>\n            <text x=\"178\" y=\"102\" text-anchor=\"middle\" font-family=\"Manrope,sans-serif\" font-size=\"9.5\" font-weight=\"800\" fill=\"#FFFFFF\">QUOTE / PRICE</text>\n          </svg>"
  },
  {
    "num": 2,
    "title": "فحص ملف الطباعة",
    "en": "Pre-press Check",
    "desc": "يتوفر فحص ما قبل الطباعة لملف التصميم المرفوع.",
    "badge": "حالة الطلب: قيد فحص الملف",
    "rule": "مراجعة خطوط القص (Die-cut)، الهوامش الآمنة، ودقة الألوان قبل الطباعة.",
    "svg": "<svg viewBox=\"0 0 260 150\" width=\"100%\" dir=\"ltr\" xmlns=\"http://www.w3.org/2000/svg\">\n            <rect x=\"64\" y=\"18\" width=\"132\" height=\"114\" rx=\"10\" fill=\"#F7F5EF\" stroke=\"#142D3B\" stroke-width=\"2\"/>\n            <rect x=\"82\" y=\"34\" width=\"96\" height=\"82\" rx=\"4\" fill=\"none\" stroke=\"#087F68\" stroke-width=\"1.6\" stroke-dasharray=\"5 4\"/>\n            <text x=\"130\" y=\"79\" text-anchor=\"middle\" font-family=\"Manrope,sans-serif\" font-size=\"13\" font-weight=\"800\" fill=\"#142D3B\">DIE-LINE</text>\n            <rect class=\"anim-scan\" x=\"56\" y=\"30\" width=\"148\" height=\"4\" rx=\"2\" fill=\"#5ED4BA\"/>\n            <rect class=\"anim-scan\" x=\"56\" y=\"30\" width=\"148\" height=\"14\" fill=\"#5ED4BA\" opacity=\"0.22\"/>\n          </svg>"
  },
  {
    "num": 3,
    "title": "اعتماد التصميم",
    "en": "Design Approval",
    "desc": "لا يمكن توجيه الطلب إلى مصنع قبل أن يمر بمرحلة اعتماد التصميم.",
    "badge": "بوابة إلزامية قبل التصنيع",
    "rule": "يُمنع إصدار أمر الشراء لأي مصنع قبل تأكيد اعتماد التصميم رسميًا.",
    "svg": "<svg viewBox=\"0 0 260 150\" width=\"100%\" dir=\"ltr\" xmlns=\"http://www.w3.org/2000/svg\">\n            <rect x=\"52\" y=\"22\" width=\"156\" height=\"106\" rx=\"10\" fill=\"#142D3B\" stroke=\"#D8C5A5\" stroke-width=\"1.8\"/>\n            <line x1=\"74\" y1=\"54\" x2=\"186\" y2=\"54\" stroke=\"#F7F5EF\" stroke-width=\"3\" opacity=\"0.25\" stroke-linecap=\"round\"/>\n            <line x1=\"74\" y1=\"74\" x2=\"160\" y2=\"74\" stroke=\"#F7F5EF\" stroke-width=\"3\" opacity=\"0.25\" stroke-linecap=\"round\"/>\n            <g class=\"anim-stamp\">\n              <circle cx=\"130\" cy=\"78\" r=\"32\" fill=\"#087F68\" stroke=\"#5ED4BA\" stroke-width=\"3\"/>\n              <path d=\"M117 78 l9 9 l18 -18\" fill=\"none\" stroke=\"#FFFFFF\" stroke-width=\"4.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n            </g>\n          </svg>"
  },
  {
    "num": 4,
    "title": "الإنتاج وفحص الجودة",
    "en": "Production & QC",
    "desc": "يمر الطلب بمرحلة فحص الجودة قبل أن يصبح جاهزًا للشحن.",
    "badge": "حالة الطلب: قيد الإنتاج ← QC",
    "rule": "إنتاج فعلي بإشراف المصنع الشريك يتبعه فحص مطابقة المواصفات قبل الشحن.",
    "svg": "<svg viewBox=\"0 0 260 150\" width=\"100%\" dir=\"ltr\" xmlns=\"http://www.w3.org/2000/svg\">\n            <g transform=\"translate(96, 75)\">\n              <g class=\"anim-spin\" fill=\"none\" stroke=\"#D8C5A5\" stroke-width=\"5\">\n                <circle r=\"24\"/>\n                <path d=\"M0 -34 v9 M0 25 v9 M-34 0 h9 M25 0 h9 M-24 -24 l7 7 M17 17 l7 7 M24 -24 l-7 7 M-17 17 l-7 7\" stroke-linecap=\"round\"/>\n              </g>\n            </g>\n            <g transform=\"translate(174, 75)\">\n              <circle r=\"26\" fill=\"#5ED4BA\" stroke=\"#142D3B\" stroke-width=\"3\"/>\n              <path d=\"M-10 0 l7 7 l14 -14\" fill=\"none\" stroke=\"#142D3B\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>\n            </g>\n          </svg>"
  },
  {
    "num": 5,
    "title": "الشحن",
    "en": "Shipping & Tracking",
    "desc": "بعد إنشاء الشحنة تظهر حالتها على الطلب.",
    "badge": "حالة الطلب: تم الشحن والتتبع",
    "rule": "يظهر تحديث حالة الشحنة مباشرة داخل لوحة العميل حتى التسليم النهائي.",
    "svg": "<svg viewBox=\"0 0 260 150\" width=\"100%\" dir=\"ltr\" xmlns=\"http://www.w3.org/2000/svg\">\n            <line x1=\"24\" y1=\"112\" x2=\"236\" y2=\"112\" stroke=\"#5ED4BA\" stroke-width=\"3\" class=\"anim-dash\"/>\n            <g class=\"anim-truck\">\n              <rect x=\"66\" y=\"48\" width=\"84\" height=\"48\" rx=\"6\" fill=\"#D8C5A5\" stroke=\"#142D3B\" stroke-width=\"2.5\"/>\n              <rect x=\"98\" y=\"48\" width=\"18\" height=\"48\" fill=\"#087F68\"/>\n              <path d=\"M150 62 h28 l16 18 v16 h-44 z\" fill=\"#087F68\" stroke=\"#142D3B\" stroke-width=\"2.5\" stroke-linejoin=\"round\"/>\n              <circle cx=\"94\" cy=\"100\" r=\"10\" fill=\"#F7F5EF\" stroke=\"#142D3B\" stroke-width=\"3\"/>\n              <circle cx=\"174\" cy=\"100\" r=\"10\" fill=\"#F7F5EF\" stroke=\"#142D3B\" stroke-width=\"3\"/>\n            </g>\n          </svg>"
  }
]

export function OrderStagesSection() {
  const [current, setCurrent] = useState(0)

  useEffect(() => {
    const timer = setInterval(() => setCurrent((c) => (c + 1) % stages.length), 3200)
    return () => clearInterval(timer)
  }, [current])

  const st = stages[current]
  const pct = (current / (stages.length - 1)) * 100

  return (
    <section className="bg-[#F7F5EF] text-[#29343A] py-10 px-4 sm:px-8" dir="rtl">
      <div className="max-w-6xl mx-auto space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-2 bg-[#DDF1E9] text-[#055E4D] text-xs font-semibold px-3 py-1 rounded-full mb-3">
              <span className="w-2 h-2 rounded-full bg-[#087F68]"></span>
              <span>مراحل الطلب</span>
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold text-[#142D3B] leading-tight">كيف يُنفَّذ طلبك</h2>
            <p className="text-sm sm:text-base text-[#4A5A62] mt-2 leading-relaxed">
              تتبع الطلبات في المنصة مراحل محددة لا يمكن تخطيها، ويظهر على الطلب مرحلته الحالية.
            </p>
          </div>
        </div>

        <div className="relative pt-2 pb-1">
          <div className="hidden sm:block absolute top-[26px] right-10 left-10 h-1.5 bg-[#D6D0C2] rounded-full overflow-hidden">
            <div className="h-full bg-[#087F68] rounded-full transition-all duration-700 ease-out" style={{ width: `${pct}%` }}></div>
          </div>
          <div className="grid grid-cols-5 gap-2 relative z-10">
            {stages.map((s, idx) => {
              const isActive = idx === current
              const isDone = idx < current
              const nodeCls = isActive
                ? "bg-[#087F68] text-white border-[#087F68] scale-110 pp-node-pulse"
                : isDone
                  ? "bg-[#142D3B] text-[#5ED4BA] border-[#142D3B]"
                  : "bg-white text-[#4A5A62] border-[#D6D0C2]"
              return (
                <button key={s.num} type="button" onClick={() => setCurrent(idx)} className="flex flex-col items-center gap-2 focus:outline-none">
                  <span className={`pp-stage-node w-11 h-11 rounded-full border-2 flex items-center justify-center font-bold text-sm ${nodeCls}`}>
                    {isDone ? "✓" : s.num}
                  </span>
                  <span className={`hidden sm:block text-xs font-semibold ${isActive ? "text-[#055E4D]" : "text-[#4A5A62]"}`}>{s.title}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="bg-[#142D3B] rounded-2xl p-6 sm:p-8 grid lg:grid-cols-12 gap-6 items-center shadow-lg">
          <div key={`copy-${current}`} className="lg:col-span-6 space-y-3 text-white pp-panel-fade">
            <div className="flex items-center gap-2.5">
              <span className="bg-[#087F68] text-white text-xs font-bold px-2.5 py-1 rounded">مرحلة {st.num} من 5</span>
              <span className="text-xs text-[#5ED4BA] font-semibold">{st.badge}</span>
            </div>
            <h3 className="text-2xl sm:text-3xl font-bold text-white">{st.title}</h3>
            <p className="text-[#D2DFE5] text-sm sm:text-base leading-relaxed">{st.desc}</p>
            <div className="pt-3 border-t border-white/15 text-xs text-[#9BB3BF]">
              <strong className="text-[#D8C5A5]">ضابط المرحلة:</strong> {st.rule}
            </div>
          </div>
          <div className="lg:col-span-6 bg-[#1A394A] border border-white/10 rounded-xl p-6 flex items-center justify-center min-h-[210px]">
            <div key={`visual-${current}`} className="w-full max-w-[300px] pp-panel-fade" dangerouslySetInnerHTML={{ __html: st.svg }} />
          </div>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {stages.map((s, idx) => {
            const isActive = idx === current
            const isDone = idx < current
            return (
              <button
                key={s.num}
                type="button"
                onClick={() => setCurrent(idx)}
                className={`pp-stage-card text-right border-2 rounded-xl p-4 flex flex-col justify-between gap-2 ${isActive ? "pp-stage-card-active" : isDone ? "pp-stage-card-done" : "border-[#D6D0C2] bg-[#FAF8F4] hover:border-[#087F68]/50"}`}
              >
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className={`w-7 h-7 rounded-lg text-xs font-bold flex items-center justify-center ${isActive ? "bg-[#087F68] text-white" : isDone ? "bg-[#DDF1E9] text-[#055E4D]" : "bg-[#EFECE3] text-[#4A5A62]"}`}>{isDone ? "✓" : s.num}</span>
                    <span className={`text-[10px] font-bold ${isActive ? "text-[#087F68]" : "text-[#4A5A62]/70"}`} dir="ltr">{s.en}</span>
                  </div>
                  <div className="text-sm font-bold text-[#142D3B] mb-1">{s.title}</div>
                  <p className="text-xs text-[#4A5A62] leading-relaxed">{s.desc}</p>
                </div>
              </button>
            )
          })}
        </div>
      </div>
    </section>
  )
}
