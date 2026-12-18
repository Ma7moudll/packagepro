"use client"

import { use } from "react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Phone, Mail, MapPin, MessageSquare } from "lucide-react"
import { IntakeForm } from "@/components/forms/intake-form"
import { useLanguage } from "@/providers/language-provider"

export default function ContactPage({ searchParams }: { searchParams?: Promise<{ product?: string; qty?: string }> }) {
  const { language, isRTL } = useLanguage()
  const params = searchParams ? use(searchParams) : {}
  const productSlug = typeof params.product === "string" ? params.product.slice(0, 120) : ""
  const qty = typeof params.qty === "string" ? params.qty.slice(0, 20) : ""
  return (
    <div dir={isRTL ? "rtl" : "ltr"} className="container mx-auto px-4 py-8">
      {/* Header */}
      <div className="text-center mb-12">
        <h1 className="text-3xl lg:text-4xl font-bold text-slate-900 mb-4">{language === "ar" ? "تغليف مخصص، بعروض أسعار واضحة." : "Get in Touch"}</h1>
        <p className="text-xl text-slate-600 max-w-3xl mx-auto">
          {language === "ar"
            ? "أرسل تفاصيل طلبك، وسنراجع المواصفات ونقدم لك عرض سعر مناسبًا قبل بدء الإنتاج."
            : "Have a question? We'd love to hear from you. Need a custom quote? We're here to help you find the perfect packaging for your needs."}
        </p>
      </div>

      <div className="grid lg:grid-cols-3 gap-8">
        {/* Contact Form */}
        <div className="lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>{language === "ar" ? "أرسل لنا رسالة" : "Send us a Message"}</CardTitle>
              <CardDescription>
                {language === "ar"
                  ? "نحن هنا لمساعدتك! أرسل لنا رسالة وسنرد عليك في أقرب وقت ممكن."
                  : "We're here to help! Send us a message and we'll get back to you as soon as possible."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <IntakeForm
                source="contact"
                className="space-y-6"
                successTitle={language === "ar" ? "تم الإرسال" : "Sent"}
                successDescription={language === "ar" ? "سيتم التواصل معك" : "We'll contact you"}
                errorTitle={language === "ar" ? "خطأ" : "Error"}
                errorDescription={language === "ar" ? "فشل الإرسال. حاول مرة أخرى." : "Failed to submit. Please try again."}
              >
              {productSlug && (
                <div className="rounded-lg border border-[#D8C5A5] bg-[#DDF1E9] p-3 text-sm text-[#142D3B]">
                  {language === "ar" ? "طلب عرض سعر لـ:" : "Quote request for:"} <strong>{productSlug}</strong>
                  {qty ? (language === "ar" ? ` · الكمية: ${qty}` : ` · Quantity: ${qty}`) : ""}
                  <input type="hidden" name="product" value={productSlug} />
                  {qty && <input type="hidden" name="quantity" value={qty} />}
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <Label htmlFor="firstName">{language === "ar" ? "الاسم الأول *" : "First Name *"}</Label>
                  <Input id="firstName" name="firstName" placeholder={language === "ar" ? "أحمد" : "John"} required />
                </div>
                <div className="space-y-3">
                  <Label htmlFor="lastName">{language === "ar" ? "اسم العائلة *" : "Last Name *"}</Label>
                  <Input id="lastName" name="lastName" placeholder={language === "ar" ? "محمد" : "Doe"} required />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <Label htmlFor="email">{language === "ar" ? "البريد الإلكتروني *" : "Email *"}</Label>
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    placeholder={language === "ar" ? "ahmed@example.com" : "john@example.com"}
                    required
                  />
                </div>
                <div className="space-y-3">
                  <Label htmlFor="phone">{language === "ar" ? "الهاتف" : "Phone"}</Label>
                  <Input id="phone" name="phone" placeholder={language === "ar" ? "رقم الهاتف" : "Phone number"} />
                </div>
              </div>

              <div className="space-y-3">
                <Label htmlFor="company">{language === "ar" ? "الشركة (اختياري)" : "Company (Optional)"}</Label>
                <Input id="company" name="company" placeholder={language === "ar" ? "اسم شركتك" : "Your Company Name"} />
              </div>

              <div className="space-y-3">
                <Label htmlFor="inquiry-type">{language === "ar" ? "نوع الاستفسار" : "Inquiry Type"}</Label>
                <Select name="inquiryType">
                  <SelectTrigger>
                    <SelectValue placeholder={language === "ar" ? "بماذا يمكننا مساعدتك؟" : "What can we help you with?"} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="quote">{language === "ar" ? "طلب عرض سعر" : "Request a Quote"}</SelectItem>
                    <SelectItem value="customization">{language === "ar" ? "استفسار عن تصميم مخصص" : "Custom Design Inquiry"}</SelectItem>
                    <SelectItem value="bulk-order">{language === "ar" ? "طلب بالجملة" : "Bulk Order"}</SelectItem>
                    <SelectItem value="product-info">{language === "ar" ? "معلومات عن المنتج" : "Product Information"}</SelectItem>
                    <SelectItem value="support">{language === "ar" ? "دعم العملاء" : "Customer Support"}</SelectItem>
                    <SelectItem value="partnership">{language === "ar" ? "فرصة شراكة" : "Partnership Opportunity"}</SelectItem>
                    <SelectItem value="other">{language === "ar" ? "أخرى" : "Other"}</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-3">
                <Label htmlFor="message">{language === "ar" ? "الرسالة *" : "Message *"}</Label>
                <Textarea
                  id="message"
                  name="message"
                  placeholder={
                    language === "ar"
                      ? "حدّثنا عن احتياجاتك من التغليف، والكميات المطلوبة، والجدول الزمني، أو أي تفاصيل أخرى..."
                      : "Tell us about your packaging needs, quantity requirements, timeline, or any other details..."
                  }
                  rows={6}
                  required
                />
              </div>

              <Button type="submit" className="w-full bg-[#087F68] hover:bg-[#055E4D]">
                {language === "ar" ? "اطلب عرض سعر" : "Send Message"}
              </Button>
              </IntakeForm>
            </CardContent>
          </Card>
        </div>

        {/* Contact Information */}
        <div className="space-y-6">
          {/* Contact Details */}
          <Card>
            <CardHeader>
              <CardTitle>{language === "ar" ? "معلومات التواصل" : "Contact Information"}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className={`flex items-center space-x-3 ${isRTL ? "space-x-reverse" : ""}`}>
                <div className="w-10 h-10 bg-[#DDF1E9] rounded-lg flex items-center justify-center">
                  <Phone className="h-5 w-5 text-[#087F68]" />
                </div>
                <div>
                  <p className="font-medium">{language === "ar" ? "الهاتف" : "Phone"}</p>
                  <p className="text-slate-600">{language === "ar" ? "بيانات التواصل ستتوفر قريبًا" : "Contact details coming soon"}</p>
                </div>
              </div>

              <div className={`flex items-center space-x-3 ${isRTL ? "space-x-reverse" : ""}`}>
                <div className="w-10 h-10 bg-blue-100 rounded-lg flex items-center justify-center">
                  <Mail className="h-5 w-5 text-blue-600" />
                </div>
                <div>
                  <p className="font-medium">{language === "ar" ? "البريد الإلكتروني" : "Email"}</p>
                  <p className="text-slate-600">{language === "ar" ? "بيانات التواصل ستتوفر قريبًا" : "Contact details coming soon"}</p>
                </div>
              </div>

              <div className={`flex items-center space-x-3 ${isRTL ? "space-x-reverse" : ""}`}>
                <div className="w-10 h-10 bg-purple-100 rounded-lg flex items-center justify-center">
                  <MapPin className="h-5 w-5 text-purple-600" />
                </div>
                <div>
                  <p className="font-medium">{language === "ar" ? "العنوان" : "Address"}</p>
                  <p className="text-slate-600">
                    {language === "ar" ? "بيانات التواصل ستتوفر قريبًا" : "Contact details coming soon"}
                  </p>
                </div>
              </div>

              <div className={`flex items-center space-x-3 ${isRTL ? "space-x-reverse" : ""}`}>
                <div className="w-10 h-10 bg-orange-100 rounded-lg flex items-center justify-center">
                  <MessageSquare className="h-5 w-5 text-orange-600" />
                </div>
                <div>
                  <p className="font-medium">{language === "ar" ? "واتساب" : "WhatsApp"}</p>
                  <p className="text-slate-600">{language === "ar" ? "بيانات التواصل ستتوفر قريبًا" : "Contact details coming soon"}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
