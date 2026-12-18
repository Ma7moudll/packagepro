"use client"
import {useEffect, useState} from "react"
import {usePathname} from "next/navigation"
import Link from "next/link"
import { Package, Mail, Phone, MapPin, MessageCircle, Camera, MessageSquare } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useLanguage } from "@/providers/language-provider"
import { copyrightLine, footerText } from "@/components/layout/footer-strings"
import { resolveSiteContact, type SiteContact } from "@/lib/site-contact"
import { siteContactPublicApi } from "@/lib/api/site-contact-settings"

export function Footer() {
  const pathname=usePathname()
  const { language } = useLanguage()
  // Batch T101: the contact block reads the admin-saved
  // values (public endpoint). A field with no saved value
  // renders no row; with nothing saved at all the block is
  // just the newsletter (no placeholder contact data).
  const [savedContact, setSavedContact] = useState<SiteContact | null>(null)
  useEffect(() => {
    let cancelled = false
    siteContactPublicApi
      .get()
      .then((res) => {
        if (!cancelled && res.data) setSavedContact(res.data)
      })
      .catch(() => {
        // Placeholders stay — a failed read must not break the footer.
      })
    return () => {
      cancelled = true
    }
  }, [])
  const contact = resolveSiteContact(savedContact, language)
  const hasContact = Boolean(contact.phone || contact.email || contact.address)
  if(pathname === "/receiving") return null
  return (
    <footer className="bg-[#142D3B] text-[#F7F5EF]">
      <div className="container mx-auto px-4 py-16">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
          {/* Company Info */}
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <img src="/brand/packagepro-avatar-green-512.png" alt="PackagePro" className="h-10 w-10 rounded-xl" /><span className="text-xl font-extrabold [font-family:var(--font-manrope)] text-white">Package<span className="text-[#087F68]">Pro</span></span>
            </div>
            <p className="text-slate-300">{footerText("tagline", language)}</p>
            <div className="flex gap-4">
              <Button variant="ghost" size="sm" className="text-slate-300 hover:text-white">
                <MessageCircle className="h-5 w-5" />
              </Button>
              <Button variant="ghost" size="sm" className="text-slate-300 hover:text-white">
                <Camera className="h-5 w-5" />
              </Button>
              <Button variant="ghost" size="sm" className="text-slate-300 hover:text-white">
                <MessageSquare className="h-5 w-5" />
              </Button>
            </div>
          </div>

          {/* Quick Links */}
          <div className="space-y-4">
            <h3 className="text-lg font-semibold">{footerText("quickLinks", language)}</h3>
            <nav className="flex flex-col space-y-2">
              <Link href="/products" className="text-slate-300 hover:text-white transition-colors">
                {footerText("products", language)}
              </Link>
              <Link href="/industries" className="text-slate-300 hover:text-white transition-colors">
                {footerText("industries", language)}
              </Link>
              <Link href="/wholesale" className="text-slate-300 hover:text-white transition-colors">
                {footerText("wholesale", language)}
              </Link>

              <Link href="/templates" className="text-slate-300 hover:text-white transition-colors">
                {footerText("templates", language)}
              </Link>
              <Link href="/brief" className="text-slate-300 hover:text-white transition-colors">
                {footerText("sendBrief", language)}
              </Link>
              <Link href="/samples" className="text-slate-300 hover:text-white transition-colors">
                {footerText("samples", language)}
              </Link>
              <Link href="/inspirations" className="text-slate-300 hover:text-white transition-colors">
                {footerText("inspirations", language)}
              </Link>
            </nav>
          </div>

          {/* Solutions */}
          <div className="space-y-4">
            <h3 className="text-lg font-semibold">{footerText("solutions", language)}</h3>
            <nav className="flex flex-col space-y-2">
              <Link href="/b2b" className="text-slate-300 hover:text-white transition-colors">
                {footerText("b2bPortal", language)}
              </Link>
              <Link href="/white-label" className="text-slate-300 hover:text-white transition-colors">
                {footerText("whiteLabel", language)}
              </Link>
              <Link href="/warehousing" className="text-slate-300 hover:text-white transition-colors">
                {footerText("warehousing", language)}
              </Link>
              <Link href="/payments/flexible" className="text-slate-300 hover:text-white transition-colors">
                {footerText("flexiblePayments", language)}
              </Link>
              <Link href="/sustainable" className="text-slate-300 hover:text-white transition-colors">
                {footerText("sustainability", language)}
              </Link>
            </nav>
          </div>

          {/* Contact Info */}
          <div className="space-y-4">
            {hasContact && (
              <>
                <h3 className="text-lg font-semibold">{footerText("contactInfo", language)}</h3>
                <div className="space-y-3">
                  {contact.phone && (
                    <div className="flex items-center gap-3">
                      <Phone className="h-5 w-5 text-[#087F68]" />
                      <span className="text-slate-300" dir="ltr">{contact.phone}</span>
                    </div>
                  )}
                  {contact.email && (
                    <div className="flex items-center gap-3">
                      <Mail className="h-5 w-5 text-[#087F68]" />
                      <span className="text-slate-300">{contact.email}</span>
                    </div>
                  )}
                  {contact.address && (
                    <div className="flex items-center gap-3">
                      <MapPin className="h-5 w-5 text-[#087F68]" />
                      <span className="text-slate-300">{contact.address}</span>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Newsletter */}
            <div className="space-y-2">
              <h4 className="font-medium">{footerText("newsletter", language)}</h4>
              <div className="flex gap-2">
                <Input
                  aria-label={footerText("emailPlaceholder", language)}
                  placeholder={footerText("emailPlaceholder", language)}
                  className="bg-slate-800 border-slate-700 text-white placeholder:text-[#D8C5A5]"
                />
                <Button className="bg-[#087F68] hover:bg-[#055E4D]">{footerText("subscribe", language)}</Button>
              </div>
            </div>
          </div>
        </div>

        <div className="border-t border-slate-800 mt-12 pt-8 flex flex-col md:flex-row justify-between items-center">
          <p className="text-[#D8C5A5] text-sm">{copyrightLine(language, new Date().getFullYear())}</p>
          <div className="flex gap-6 mt-4 md:mt-0">
            <Link href="/privacy" className="text-[#D8C5A5] hover:text-white text-sm transition-colors">
              {footerText("privacyPolicy", language)}
            </Link>
            <Link href="/terms" className="text-[#D8C5A5] hover:text-white text-sm transition-colors">
              {footerText("termsOfService", language)}
            </Link>
            <Link href="/shipping" className="text-[#D8C5A5] hover:text-white text-sm transition-colors">
              {footerText("shippingInfo", language)}
            </Link>
          </div>
        </div>
      </div>
    </footer>
  )
}
