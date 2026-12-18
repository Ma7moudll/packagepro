"use client"

import { useState } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
} from "@/components/ui/navigation-menu"
import { Menu, Package, ShoppingCart, Phone, User, LogOut, Settings, Shield, Building2, FileText, Loader2 } from "lucide-react"
import { useCart } from "@/providers/cart-provider"
import { useAuth } from "@/providers/auth-provider"
import { useLanguage } from "@/providers/language-provider"
import { LanguageSwitcher } from "@/components/features/language-switcher"

export function Navbar() {
  const [isOpen, setIsOpen] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  const [loginEmail, setLoginEmail] = useState("")
  const [loginPassword, setLoginPassword] = useState("")
  const [loginError, setLoginError] = useState("")
  const [loginLoading, setLoginLoading] = useState(false)
  const { items } = useCart()
  const { user, logout, login } = useAuth()
  const { t, isRTL } = useLanguage()
  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0)
  const pathname = usePathname()
  const router = useRouter()

  const handleLoginOpenChange = (open: boolean) => {
    if (!open && loginLoading) return
    setLoginOpen(open)
    if (!open) {
      setLoginError("")
      setLoginPassword("")
    }
  }

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoginError("")
    setLoginLoading(true)
    try {
      const { ok, reason } = await login(loginEmail, loginPassword)
      if (!ok) {
        if (reason === "EMAIL_NOT_VERIFIED") {
          setLoginError(
            isRTL
              ? "لم يتم التحقق من بريدك الإلكتروني. يرجى التحقق من بريدك قبل تسجيل الدخول."
              : "Your email is not verified. Please verify your email before signing in."
          )
        } else if (["CAPTCHA_REQUIRED", "CAPTCHA_UNAVAILABLE", "AUTH_STORAGE_UNAVAILABLE"].includes(reason || "")) {
          setLoginError(
            isRTL
              ? "تعذر التحقق الأمني من تسجيل الدخول. حاول لاحقًا أو تواصل مع الدعم."
              : "Security verification is unavailable. Try again later or contact support."
          )
        } else {
          setLoginError(
            isRTL
              ? "البريد الإلكتروني أو كلمة المرور غير صحيحة"
              : "Invalid email or password"
          )
        }
        return
      }
      setLoginPassword("")
      setLoginOpen(false)
      router.refresh()
    } catch {
      setLoginError(
        isRTL ? "حدث خطأ أثناء تسجيل الدخول" : "An error occurred during sign in"
      )
    } finally {
      setLoginLoading(false)
    }
  }

  // The design editor is a full-screen app surface: the marketing nav only
  // crowds it (Packhelp-style editor has no site chrome over the canvas).
  if (pathname?.startsWith("/editor")) return null
  // Bounded receiver workspace uses compact operator chrome at320px.
  if (pathname === "/receiving") return <header data-site-header className="border-b border-white/10 bg-[#142D3B] text-white"><nav aria-label={isRTL ? "التنقل" : "Navigation"} className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-3"><Link href="/" className="font-extrabold text-white">PackagePro</Link><LanguageSwitcher /></nav></header>

  return (
    <header data-site-header
      className={`sticky top-0 z-50 w-full border-b border-white/10 bg-[#142D3B] text-white ${isRTL ? "font-display" : ""}`}
    >
      <div className="container mx-auto px-2 min-[360px]:px-3 sm:px-4">
        <div className={`flex h-16 items-center ${isRTL ? "flex-row-reverse" : "justify-between"}`}>
          {/* Logo */}
          <Link href="/" className={`flex items-center space-x-2 ${isRTL ? "space-x-reverse" : ""}`}>
            <img src="/brand/packagepro-avatar-green-512.png" alt="PackagePro" className="h-10 w-10 rounded-xl" /><span className="text-xl font-extrabold [font-family:var(--font-manrope)] text-white">Package<span className="text-[#087F68]">Pro</span></span>
          </Link>

          {/* Desktop Navigation */}
          {/* Full nav needs ~1150px; below xl the hamburger takes over so the
              right-side actions never clip. */}
          <NavigationMenu className="hidden xl:flex mx-auto">
            <NavigationMenuList>
              <NavigationMenuItem>
                <NavigationMenuTrigger>{t("nav.products")}</NavigationMenuTrigger>
                <NavigationMenuContent>
                  <div className="grid w-[400px] gap-3 p-4">
                    <NavigationMenuLink asChild>
                      <Link
                        href="/products"
                        className="block select-none space-y-1 rounded-md p-3 leading-none no-underline outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground"
                      >
                        <div className="text-sm font-medium leading-none">{isRTL ? "جميع المنتجات" : "All Products"}</div>
                        <p className="line-clamp-2 text-sm leading-snug text-muted-foreground">
                          {isRTL
                            ? "تصفح مجموعتنا الكاملة من منتجات التغليف"
                            : "Browse our complete range of packaging products"}
                        </p>
                      </Link>
                    </NavigationMenuLink>
                    <NavigationMenuLink asChild>
                      <Link
                        href="/industries"
                        className="block select-none space-y-1 rounded-md p-3 leading-none no-underline outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground"
                      >
                        <div className="text-sm font-medium leading-none">
                          {isRTL ? "حلول الصناعات" : "Industry Solutions"}
                        </div>
                        <p className="line-clamp-2 text-sm leading-snug text-muted-foreground">
                          {isRTL
                            ? "حلول مخصصة لمختلف الصناعات"
                            : "Custom solutions for different industries"}
                        </p>
                      </Link>
                    </NavigationMenuLink>
                    <NavigationMenuLink asChild>
                      <Link
                        href="/wholesale"
                        className="block select-none space-y-1 rounded-md p-3 leading-none no-underline outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus:bg-accent focus:text-accent-foreground"
                      >
                        <div className="text-sm font-medium leading-none">{isRTL ? "تسعير الجملة" : "Wholesale"}</div>
                        <p className="line-clamp-2 text-sm leading-snug text-muted-foreground">
                          {isRTL
                            ? "خصومات خاصة للطلبات الكبيرة"
                            : "Special discounts for bulk orders"}
                        </p>
                      </Link>
                    </NavigationMenuLink>
                  </div>
                </NavigationMenuContent>
              </NavigationMenuItem>

              <NavigationMenuItem>
                <NavigationMenuLink asChild>
                  <Link
                    href="/editor"
                    className="group inline-flex h-9 w-max items-center justify-center rounded-md bg-transparent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-white/10 hover:text-white focus:bg-white/10 focus:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#142D3B] disabled:pointer-events-none disabled:opacity-50"
                  >
                    {isRTL ? "محرر التصميم" : "Design Editor"}
                  </Link>
                </NavigationMenuLink>
              </NavigationMenuItem>

              <NavigationMenuItem>
                <NavigationMenuLink asChild>
                  <Link
                    href="/contact"
                    className="group inline-flex h-9 w-max items-center justify-center rounded-md bg-transparent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-white/10 hover:text-white focus:bg-white/10 focus:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#142D3B] disabled:pointer-events-none disabled:opacity-50"
                  >
                    {t("nav.contact")}
                  </Link>
                </NavigationMenuLink>
              </NavigationMenuItem>
            </NavigationMenuList>
          </NavigationMenu>

          {/* Right side actions */}
          <div className={`flex items-center space-x-1 sm:space-x-2 2xl:space-x-4 ${isRTL ? "space-x-reverse" : ""}`}>
            {/* Language Switcher */}
            <LanguageSwitcher />

            {/* Cart */}
            <Button asChild variant="ghost" size="sm" className="relative text-white hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#142D3B]">
              <Link href="/cart">
                <ShoppingCart className="h-5 w-5" />
                {itemCount > 0 && (
                  <Badge className={`absolute -top-2 ${isRTL ? "-left-2" : "-right-2"} h-5 min-w-[20px] rounded-full px-1 py-0 flex items-center justify-center text-xs`}>
                    {itemCount}
                  </Badge>
                )}
              </Link>
            </Button>

            {/* User Menu or Auth Buttons */}
            {user ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    type="button"
                    className={`flex items-center space-x-2 cursor-pointer text-white hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#142D3B] ${isRTL ? "space-x-reverse" : ""}`}
                  >
                    <User className="h-4 w-4 shrink-0" />
                    <span className="hidden sm:inline-block whitespace-nowrap max-w-[150px] truncate">
                      {(() => {
                        let displayName = user.name || user.email?.split("@")[0] || (isRTL ? "المستخدم" : "User")
                        // Remove "Manufacturer User" or "User" and replace with email name
                        if (displayName === "Manufacturer User" || displayName === "Trader User") {
                          displayName = user.email?.split("@")[0] || displayName
                        }
                        // Capitalize first letter
                        if (typeof displayName === 'string' && displayName.length > 0) {
                          displayName = displayName.charAt(0).toUpperCase() + displayName.slice(1)
                        }
                        return displayName
                      })()}
                    </span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align={isRTL ? "start" : "end"}>
                  <DropdownMenuLabel>{isRTL ? "حسابي" : "My Account"}</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link href="/profile">
                      <User className={`h-4 w-4 ${isRTL ? "ml-2" : "mr-2"}`} />
                      {isRTL ? "الملف الشخصي" : "Profile"}
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href="/orders">
                      <ShoppingCart className={`h-4 w-4 ${isRTL ? "ml-2" : "mr-2"}`} />
                      {isRTL ? "طلباتي" : "My Orders"}
                    </Link>
                  </DropdownMenuItem>
                  {user.role === "ADMIN" && (
                    <>
                      <DropdownMenuItem asChild>
                        <Link href="/admin">
                          <Settings className={`h-4 w-4 ${isRTL ? "ml-2" : "mr-2"}`} />
                          {isRTL ? "لوحة الإدارة" : "Admin Dashboard"}
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link href="/admin/analytics">
                          <Settings className={`h-4 w-4 ${isRTL ? "ml-2" : "mr-2"}`} />
                          {isRTL ? "التحليلات" : "Analytics"}
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link href="/admin/inventory">
                          <Package className={`h-4 w-4 ${isRTL ? "ml-2" : "mr-2"}`} />
                          {isRTL ? "إدارة المخزون" : "Inventory"}
                        </Link>
                      </DropdownMenuItem>
                    </>
                  )}
                  {user.role === "VENDOR" && (
                    <>
                      <DropdownMenuItem asChild>
                        <Link href="/manufacturer">
                          <Building2 className={`h-4 w-4 ${isRTL ? "ml-2" : "mr-2"}`} />
                          {isRTL ? "لوحة التحكم" : "Manufacturer Dashboard"}
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link href="/manufacturer/products">
                          <Package className={`h-4 w-4 ${isRTL ? "ml-2" : "mr-2"}`} />
                          {isRTL ? "المنتجات" : "Products"}
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link href="/manufacturer/orders">
                          <ShoppingCart className={`h-4 w-4 ${isRTL ? "ml-2" : "mr-2"}`} />
                          {isRTL ? "الطلبات" : "Orders"}
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link href="/manufacturer/quotes">
                          <FileText className={`h-4 w-4 ${isRTL ? "ml-2" : "mr-2"}`} />
                          {isRTL ? "عروض الأسعار" : "Quotes"}
                        </Link>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem asChild>
                        <Link href="/b2b">
                          <Building2 className={`h-4 w-4 ${isRTL ? "ml-2" : "mr-2"}`} />
                          {isRTL ? "بوابة B2B" : "B2B Portal"}
                        </Link>
                      </DropdownMenuItem>
                    </>
                  )}
                  <DropdownMenuItem asChild>
                    <Link href="/security">
                      <Shield className={`h-4 w-4 ${isRTL ? "ml-2" : "mr-2"}`} />
                      {isRTL ? "الأمان" : "Security"}
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={logout}>
                    <LogOut className={`h-4 w-4 ${isRTL ? "ml-2" : "mr-2"}`} />
                    {isRTL ? "تسجيل الخروج" : "Logout"}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <div className={`hidden sm:flex items-center space-x-2 ${isRTL ? "space-x-reverse" : ""}`}>
                <Button
                  size="sm"
                  type="button"
                  className="bg-[#087F68] hover:bg-[#055E4D] text-white"
                  onClick={() => setLoginOpen(true)}
                >
                  {t("nav.login")}
                </Button>

              </div>
            )}

            {/* Contact Button */}
            <Button asChild className="hidden 2xl:flex bg-[#087F68] hover:bg-[#055E4D]">
              <Link href="/contact">
                <Phone className={`h-4 w-4 ${isRTL ? "ml-2" : "mr-2"}`} />
                {isRTL ? "احصل على عرض سعر" : "Get Quote"}
              </Link>
            </Button>

            {/* Mobile Menu */}
            <Sheet open={isOpen} onOpenChange={setIsOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="sm" className="xl:hidden text-white hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#142D3B]">
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side={isRTL ? "left" : "right"} className="w-[300px] sm:w-[400px] text-[#29343A]">
                <nav className={`flex flex-col space-y-4 mt-8 px-6 text-[#29343A] ${isRTL ? "text-right" : ""}`}>
                  <Link href="/products" className="text-lg font-medium text-[#29343A] hover:text-[#055E4D]" onClick={() => setIsOpen(false)}>
                    {t("nav.products")}
                  </Link>
                  <Link href="/b2b" className="text-lg font-medium text-[#29343A] hover:text-[#055E4D]" onClick={() => setIsOpen(false)}>
                    {t("nav.b2b")}
                  </Link>
                  <Link href="/editor" className="text-lg font-medium text-[#29343A] hover:text-[#055E4D]" onClick={() => setIsOpen(false)}>
                    {isRTL ? "محرر التصميم" : "Design Editor"}
                  </Link>

                  <Link href="/about" className="text-lg font-medium text-[#29343A] hover:text-[#055E4D]" onClick={() => setIsOpen(false)}>
                    {t("nav.about")}
                  </Link>
                  <Link href="/blog" className="text-lg font-medium text-[#29343A] hover:text-[#055E4D]" onClick={() => setIsOpen(false)}>
                    {t("nav.blog")}
                  </Link>
                  <Link href="/contact" className="text-lg font-medium text-[#29343A] hover:text-[#055E4D]" onClick={() => setIsOpen(false)}>
                    {t("nav.contact")}
                  </Link>
                  {!user && (
                    <>
                      <button
                        type="button"
                        className={`text-lg font-medium text-[#29343A] hover:text-[#055E4D] ${isRTL ? "text-right" : "text-left"}`}
                        onClick={() => {
                          setIsOpen(false)
                          setLoginOpen(true)
                        }}
                      >
                        {t("nav.login")}
                      </button>
                      <Link href="/signup" className="text-lg font-medium text-[#29343A] hover:text-[#055E4D]" onClick={() => setIsOpen(false)}>
                        {t("nav.register")}
                      </Link>
                    </>
                  )}
                  <Button asChild className="mt-4 bg-[#087F68] hover:bg-[#055E4D]">
                    <Link href="/contact" onClick={() => setIsOpen(false)}>
                      {isRTL ? "احصل على عرض سعر" : "Get Quote"}
                    </Link>
                  </Button>
                </nav>
              </SheetContent>
            </Sheet>
          </div>
        </div>
      </div>

      {/* Login popup (existing auth via useAuth().login) */}
      <Dialog open={loginOpen} onOpenChange={handleLoginOpenChange}>
        <DialogContent
          dir={isRTL ? "rtl" : "ltr"}
          className="text-[#29343A] sm:max-w-md"
        >
          <DialogHeader className={isRTL ? "text-right sm:text-right" : ""}>
            <DialogTitle>{t("nav.login")}</DialogTitle>
            <DialogDescription>
              {isRTL
                ? "أدخل بياناتك للوصول إلى حسابك"
                : "Enter your credentials to access your account"}
            </DialogDescription>
          </DialogHeader>

          {loginError && (
            <div
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
            >
              {loginError}
            </div>
          )}

          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="navbar-login-email">
                {isRTL ? "البريد الإلكتروني" : "Email"}
              </Label>
              <Input
                id="navbar-login-email"
                type="email"
                autoComplete="email"
                autoFocus
                placeholder="example@email.com"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                required
                disabled={loginLoading}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="navbar-login-password">
                {isRTL ? "كلمة المرور" : "Password"}
              </Label>
              <Input
                id="navbar-login-password"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                required
                disabled={loginLoading}
              />
            </div>

            <div className="flex items-center justify-end">
              <Link
                href="/reset-password"
                className="text-sm text-[#087F68] hover:underline"
                onClick={() => setLoginOpen(false)}
              >
                {isRTL ? "نسيت كلمة المرور؟" : "Forgot password?"}
              </Link>
            </div>

            <Button
              type="submit"
              className="w-full bg-[#087F68] hover:bg-[#055E4D] text-white"
              disabled={loginLoading}
              aria-busy={loginLoading}
            >
              {loginLoading ? (
                <>
                  <Loader2 className={`h-4 w-4 animate-spin ${isRTL ? "ml-2" : "mr-2"}`} />
                  {isRTL ? "جارٍ تسجيل الدخول..." : "Signing in..."}
                </>
              ) : (
                t("nav.login")
              )}
            </Button>
          </form>

          <div className="text-center text-sm">
            <span className="text-slate-500">
              {isRTL ? "ليس لديك حساب؟" : "Don't have an account?"}{" "}
            </span>
            <Link
              href="/signup"
              className="text-[#087F68] hover:underline"
              onClick={() => setLoginOpen(false)}
            >
              {t("nav.register")}
            </Link>
          </div>
        </DialogContent>
      </Dialog>
    </header>
  )
}
