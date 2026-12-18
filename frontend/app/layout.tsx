import type React from "react"
import type { Metadata } from "next"
import { Alexandria, IBM_Plex_Sans_Arabic, Inter, Manrope, JetBrains_Mono } from "next/font/google"
import "./globals.css"
import { Navbar } from "@/components/layout/navbar"
import { Footer } from "@/components/layout/footer"
import { CartProvider } from "@/providers/cart-provider"
import { AuthProvider } from "@/providers/auth-provider"
import { QueryProvider } from "@/providers/query-provider"
import { LanguageProvider } from "@/providers/language-provider"
import { SecurityProvider } from "@/providers/security-provider"
import { LiveChat } from "@/components/features/live-chat"
import { AnalyticsProvider } from "@/components/analytics/AnalyticsProvider"
import { Toaster } from "@/components/ui/toaster"
import { getPublicAppOrigin } from "@/lib/url-config.js"

const inter = Inter({ subsets: ["latin"], weight: ["400","500","600","700"], variable: "--font-inter" })
const alexandria = Alexandria({ subsets: ["latin","arabic"], weight: ["600","700"], variable: "--font-alexandria" })
const manrope = Manrope({ subsets: ["latin"], weight: ["700","800"], variable: "--font-manrope" })
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-jetbrains" })
const plexArabic = IBM_Plex_Sans_Arabic({ subsets: ["arabic"], weight: ["400","500","600","700"], variable: "--font-plex-arabic" })

export const metadata: Metadata = {
  // NEXT_PUBLIC_APP_URL is a validated origin (production builds fail
  // without an https public value), so OG/icon URLs never resolve
  // against localhost in production.
  metadataBase: new URL(getPublicAppOrigin()),
  title: "PackagePro — Packaging, managed. | تغليفك علينا",
  description:
    "حلول تغليف متميزة للشركات والمناسبات. تصاميم مخصصة، مواد صديقة للبيئة، وخدمة موثوقة | Premium packaging solutions for businesses and events",
  keywords: "تغليف, تغليف مخصص, كرتون مضلع, أكواب ورقية, علب هدايا, تغليف الشركات, تغليف المناسبات",
  icons: { icon: '/brand/assets/07-favicons/favicon-32.png', apple: '/brand/assets/07-favicons/favicon-180.png' }, openGraph: { images: ['/brand/assets/05-social-og/og-image-1200x630.png'] }
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" dir="ltr" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{
          __html: `
            (function() {
              try {
                var lang = localStorage.getItem('language');
                if (lang === 'ar') {
                  document.documentElement.lang = 'ar';
                  document.documentElement.dir = 'rtl';
                }
              } catch(e) {}
            })();
          `
        }} />
      </head>
      <body className={`${inter.variable} ${alexandria.variable} ${plexArabic.variable} ${manrope.variable} ${jetbrains.variable} bg-[#F7F5EF] text-[#29343A] antialiased`}>
        <SecurityProvider>
          <LanguageProvider>
            <AuthProvider>
              <QueryProvider>
                <CartProvider>
                  <AnalyticsProvider>
                    <Navbar />
                    <main>{children}</main>
                    <Footer />
                    <LiveChat />
                    <Toaster />
                  </AnalyticsProvider>
                </CartProvider>
              </QueryProvider>
            </AuthProvider>
          </LanguageProvider>
        </SecurityProvider>
      </body>
    </html>
  )
}
