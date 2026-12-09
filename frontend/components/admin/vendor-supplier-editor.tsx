"use client"

// Batch T210m — roadmap step 1 (T205m §5.3.1): the admin
// supplier-profile editor, opened from the vendors directory.
// It maintains the internal supplier profile the managed
// platform model needs: classification, verification status,
// monthly capacity, the capability (specialization) mapping,
// and the per-supplier price list. The price list is INTERNAL
// — a supplier price is never shown to a customer, and this
// component is mounted only on the admin vendors page.
// Validation mirrors the backend's rules (lib/admin/
// vendor-supplier) and a backend refusal is rendered verbatim.
// Bilingual via the admin pages' pattern; Arabic strings are
// suggestions, not native-reviewed.

import { useCallback, useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Loader2, Plus, Trash2, X } from "lucide-react"
import { useLanguage } from "@/providers/language-provider"
import { useToast } from "@/hooks/use-toast"
import { adminApi, type AdminVendor } from "@/lib/api/admin"
import {
  classificationLabel,
  emptyTierDraft,
  statusLabel,
  tierDraftToBody,
  tierRangeLabel,
  tierRowToDraft,
  validateCapabilityDraft,
  validateTierDraft,
  PRICING_FAMILIES,
  VENDOR_CLASSIFICATIONS,
  VENDOR_STATUSES,
  type VendorCapabilityDraft,
  type VendorPriceTierDraft,
  type VendorSupplierView,
} from "@/lib/admin/vendor-supplier"

const selectClass =
  "h-9 rounded-md border border-slate-300 bg-white px-2 text-sm text-slate-800"

export function VendorSupplierEditor({
  vendor,
  onClose,
  onChanged,
}: {
  vendor: AdminVendor
  onClose: () => void
  onChanged: () => void
}) {
  const { language } = useLanguage()
  const t = (en: string, ar: string) => (language === "ar" ? ar : en)
  const { toast } = useToast()

  const [view, setView] = useState<VendorSupplierView | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [classification, setClassification] = useState("")
  const [status, setStatus] = useState("pending")
  const [capacityText, setCapacityText] = useState("")
  const [savingProfile, setSavingProfile] = useState(false)
  const [profileError, setProfileError] = useState<string | null>(null)

  const [capDrafts, setCapDrafts] = useState<VendorCapabilityDraft[]>([])
  const [savingCaps, setSavingCaps] = useState(false)
  const [capsError, setCapsError] = useState<string | null>(null)

  const [tierDraft, setTierDraft] = useState<VendorPriceTierDraft>(emptyTierDraft)
  const [editingTierId, setEditingTierId] = useState<string | null>(null)
  const [savingTier, setSavingTier] = useState(false)
  const [tierError, setTierError] = useState<string | null>(null)
  const [busyTierId, setBusyTierId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const res = await adminApi.getVendorSupplier(vendor.id)
      if (!res.success || !res.data) throw new Error("load failed")
      const data = res.data
      setView(data)
      setClassification(data.classification ?? "")
      setStatus(data.status)
      setCapacityText(data.monthlyCapacity === null ? "" : String(data.monthlyCapacity))
      setCapDrafts(
        data.capabilities.map((row) => ({
          productId: row.productId ?? "",
          boxType: row.boxType ?? "",
          pricingFamily: row.pricingFamily ?? "",
          materialCode: row.materialCode ?? "",
        })),
      )
    } catch {
      setLoadError(t("Failed to load the supplier profile. Please try again.", "تعذر تحميل ملف المورّد. حاول مرة أخرى."))
    } finally {
      setLoading(false)
    }
  }, [vendor.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    load()
  }, [load])

  const saveProfile = async () => {
    setProfileError(null)
    const capacity = capacityText.trim()
    if (capacity !== "" && (!Number.isInteger(Number(capacity)) || Number(capacity) < 0)) {
      setProfileError("monthlyCapacity must be a non-negative integer (units per month) or blank")
      return
    }
    setSavingProfile(true)
    try {
      const res = await adminApi.updateVendorSupplierProfile(vendor.id, {
        classification: classification === "" ? null : classification,
        status,
        monthlyCapacity: capacity === "" ? null : Number(capacity),
      })
      if (!res.success) throw new Error("save failed")
      toast({ title: t("Supplier profile saved", "تم حفظ ملف المورّد") })
      onChanged()
      load()
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : t("Save failed", "فشل الحفظ"))
    } finally {
      setSavingProfile(false)
    }
  }

  const saveCapabilities = async () => {
    setCapsError(null)
    const rows = capDrafts.filter(
      (row) =>
        row.productId.trim() !== "" ||
        row.boxType.trim() !== "" ||
        row.pricingFamily.trim() !== "" ||
        row.materialCode.trim() !== "",
    )
    for (const row of rows) {
      const problem = validateCapabilityDraft(row)
      if (problem) {
        setCapsError(problem)
        return
      }
    }
    setSavingCaps(true)
    try {
      const res = await adminApi.replaceVendorCapabilities(
        vendor.id,
        rows.map((row) => ({
          productId: row.productId.trim() === "" ? null : row.productId.trim(),
          boxType: row.boxType.trim() === "" ? null : row.boxType.trim(),
          pricingFamily: row.pricingFamily.trim() === "" ? null : row.pricingFamily.trim(),
          materialCode: row.materialCode.trim() === "" ? null : row.materialCode.trim(),
          isActive: true,
        })),
      )
      if (!res.success) throw new Error("save failed")
      toast({ title: t("Capabilities saved", "تم حفظ القدرات") })
      load()
    } catch (err) {
      setCapsError(err instanceof Error ? err.message : t("Save failed", "فشل الحفظ"))
    } finally {
      setSavingCaps(false)
    }
  }

  const saveTier = async () => {
    setTierError(null)
    const problem = validateTierDraft(tierDraft)
    if (problem) {
      setTierError(problem)
      return
    }
    setSavingTier(true)
    try {
      const body = tierDraftToBody(tierDraft)
      const res = editingTierId
        ? await adminApi.updateVendorPriceTier(vendor.id, editingTierId, body)
        : await adminApi.createVendorPriceTier(vendor.id, body)
      if (!res.success) throw new Error("save failed")
      toast({ title: t("Price tier saved", "تم حفظ شريحة السعر") })
      setTierDraft(emptyTierDraft)
      setEditingTierId(null)
      load()
    } catch (err) {
      setTierError(err instanceof Error ? err.message : t("Save failed", "فشل الحفظ"))
    } finally {
      setSavingTier(false)
    }
  }

  const deleteTier = async (tierId: string) => {
    setBusyTierId(tierId)
    try {
      const res = await adminApi.deleteVendorPriceTier(vendor.id, tierId)
      if (!res.success) throw new Error("delete failed")
      toast({ title: t("Price tier removed", "تم حذف شريحة السعر") })
      if (editingTierId === tierId) {
        setEditingTierId(null)
        setTierDraft(emptyTierDraft)
      }
      load()
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : t("Delete failed", "فشل الحذف"),
        variant: "destructive",
      })
    } finally {
      setBusyTierId(null)
    }
  }

  return (
    <Card className="mt-6">
      <CardHeader className="flex flex-row items-start justify-between">
        <div>
          <CardTitle className="text-lg">
            {t("Supplier profile", "ملف المورّد")} — {vendor.companyName}
          </CardTitle>
          <p className="mt-1 text-sm text-slate-500">
            {t(
              "Internal production-partner profile. Price tiers are PackagePro's agreed cost basis and are never shown to customers.",
              "ملف داخلي لشريك الإنتاج. شرائح الأسعار هي أساس التكلفة المتفق عليه ولا تظهر للعملاء أبدًا.",
            )}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={onClose} aria-label={t("Close", "إغلاق")}>
          <X className="h-4 w-4" />
        </Button>
      </CardHeader>
      <CardContent>
        {loading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
          </div>
        ) : loadError ? (
          <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {loadError}
          </div>
        ) : view ? (
          <div className="space-y-8">
            {/* Profile fields */}
            <section>
              <h3 className="mb-3 text-sm font-semibold text-slate-800">
                {t("Classification, status and capacity", "التصنيف والحالة والطاقة الشهرية")}
              </h3>
              <div className="flex flex-wrap items-end gap-3">
                <label className="text-sm text-slate-600">
                  {t("Classification", "التصنيف")}
                  <select
                    className={`${selectClass} mt-1 block`}
                    value={classification}
                    onChange={(e) => setClassification(e.target.value)}
                  >
                    <option value="">{classificationLabel(null, language)}</option>
                    {VENDOR_CLASSIFICATIONS.map((value) => (
                      <option key={value} value={value}>
                        {classificationLabel(value, language)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm text-slate-600">
                  {t("Status", "الحالة")}
                  <select
                    className={`${selectClass} mt-1 block`}
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                  >
                    {VENDOR_STATUSES.map((value) => (
                      <option key={value} value={value}>
                        {statusLabel(value, language)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-sm text-slate-600">
                  {t("Monthly capacity (units)", "الطاقة الشهرية (وحدة)")}
                  <Input
                    className="mt-1 w-44"
                    inputMode="numeric"
                    value={capacityText}
                    onChange={(e) => setCapacityText(e.target.value)}
                    placeholder={t("Not set", "غير محددة")}
                  />
                </label>
                <Button onClick={saveProfile} disabled={savingProfile}>
                  {savingProfile ? <Loader2 className="h-4 w-4 animate-spin" /> : t("Save profile", "حفظ الملف")}
                </Button>
              </div>
              {profileError && (
                <p role="alert" className="mt-2 text-sm text-rose-600">{profileError}</p>
              )}
            </section>

            {/* Capabilities */}
            <section>
              <h3 className="mb-3 text-sm font-semibold text-slate-800">
                {t("Capabilities (what this partner can make)", "القدرات (ما يستطيع هذا الشريك تصنيعه)")}
              </h3>
              <div className="space-y-2">
                {capDrafts.map((row, index) => (
                  <div key={index} className="flex flex-wrap items-center gap-2">
                    <Input
                      className="w-52"
                      value={row.productId}
                      onChange={(e) =>
                        setCapDrafts((prev) => prev.map((r, i) => (i === index ? { ...r, productId: e.target.value } : r)))
                      }
                      placeholder={t("Product ID (optional)", "معرّف المنتج (اختياري)")}
                    />
                    <Input
                      className="w-44"
                      value={row.boxType}
                      onChange={(e) =>
                        setCapDrafts((prev) => prev.map((r, i) => (i === index ? { ...r, boxType: e.target.value } : r)))
                      }
                      placeholder={t("Box type, e.g. mailer-box", "نوع العلبة، مثل mailer-box")}
                    />
                    <select
                      className={selectClass}
                      value={row.pricingFamily}
                      onChange={(e) =>
                        setCapDrafts((prev) => prev.map((r, i) => (i === index ? { ...r, pricingFamily: e.target.value } : r)))
                      }
                    >
                      <option value="">{t("Family (any)", "العائلة (أي)")}</option>
                      {PRICING_FAMILIES.map((family) => (
                        <option key={family} value={family}>{family}</option>
                      ))}
                    </select>
                    <Input
                      className="w-44"
                      value={row.materialCode}
                      onChange={(e) =>
                        setCapDrafts((prev) => prev.map((r, i) => (i === index ? { ...r, materialCode: e.target.value } : r)))
                      }
                      placeholder={t("Material code (optional)", "كود الخامة (اختياري)")}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setCapDrafts((prev) => prev.filter((_, i) => i !== index))}
                      aria-label={t("Remove capability", "حذف القدرة")}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
              <div className="mt-3 flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCapDrafts((prev) => [...prev, { productId: "", boxType: "", pricingFamily: "", materialCode: "" }])}
                >
                  <Plus className="mr-1 h-4 w-4" /> {t("Add capability", "إضافة قدرة")}
                </Button>
                <Button size="sm" onClick={saveCapabilities} disabled={savingCaps}>
                  {savingCaps ? <Loader2 className="h-4 w-4 animate-spin" /> : t("Save capabilities", "حفظ القدرات")}
                </Button>
              </div>
              {capsError && (
                <p role="alert" className="mt-2 text-sm text-rose-600">{capsError}</p>
              )}
            </section>

            {/* Price tiers */}
            <section>
              <h3 className="mb-3 text-sm font-semibold text-slate-800">
                {t("Price list (internal agreed costs)", "قائمة الأسعار (تكاليف داخلية متفق عليها)")}
              </h3>
              {view.priceTiers.length === 0 ? (
                <p className="text-sm text-slate-500">
                  {t("No price tiers recorded yet. Until a tier exists, this partner has no agreed price basis.", "لا توجد شرائح أسعار مسجلة بعد. حتى توجد شريحة، لا يملك هذا الشريك أساس سعر متفقًا عليه.")}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b text-left text-slate-500">
                        <th className="py-2 pr-3 font-medium">{t("Quantity", "الكمية")}</th>
                        <th className="py-2 pr-3 font-medium">{t("Scope", "النطاق")}</th>
                        <th className="py-2 pr-3 font-medium">{t("Unit cost", "تكلفة الوحدة")}</th>
                        <th className="py-2 pr-3 font-medium">{t("Lead time", "مدة التنفيذ")}</th>
                        <th className="py-2 pr-3 font-medium">{t("Status", "الحالة")}</th>
                        <th className="py-2 font-medium"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {view.priceTiers.map((tier) => (
                        <tr key={tier.id} className="border-b last:border-0">
                          <td className="py-2 pr-3">{tierRangeLabel(tier, language)}</td>
                          <td className="py-2 pr-3 text-slate-600">
                            {[tier.productId, tier.materialCode].filter(Boolean).join(" · ") || t("Any product / material", "أي منتج / خامة")}
                          </td>
                          <td className="py-2 pr-3">{tier.unitCost.toFixed(2)} EGP</td>
                          <td className="py-2 pr-3">{tier.leadTimeDays === null ? "—" : `${tier.leadTimeDays}d`}</td>
                          <td className="py-2 pr-3">
                            {tier.isActive ? (
                              <Badge variant="secondary">{t("Active", "نشطة")}</Badge>
                            ) : (
                              <Badge variant="outline">{t("Inactive", "غير نشطة")}</Badge>
                            )}
                          </td>
                          <td className="py-2">
                            <div className="flex gap-1">
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                  setEditingTierId(tier.id)
                                  setTierDraft(tierRowToDraft(tier))
                                }}
                              >
                                {t("Edit", "تعديل")}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={busyTierId === tier.id}
                                onClick={() => deleteTier(tier.id)}
                                aria-label={t("Remove tier", "حذف الشريحة")}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="mt-4 rounded-md border border-slate-200 p-3">
                <p className="mb-2 text-sm font-medium text-slate-700">
                  {editingTierId ? t("Edit price tier", "تعديل شريحة السعر") : t("Add a price tier", "إضافة شريحة سعر")}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Input className="w-40" placeholder={t("Product ID (optional)", "معرّف المنتج (اختياري)")} value={tierDraft.productId} onChange={(e) => setTierDraft((d) => ({ ...d, productId: e.target.value }))} />
                  <Input className="w-40" placeholder={t("Material code (optional)", "كود الخامة (اختياري)")} value={tierDraft.materialCode} onChange={(e) => setTierDraft((d) => ({ ...d, materialCode: e.target.value }))} />
                  <Input className="w-28" placeholder={t("Min qty", "الحد الأدنى")} inputMode="numeric" value={tierDraft.minQuantity} onChange={(e) => setTierDraft((d) => ({ ...d, minQuantity: e.target.value }))} />
                  <Input className="w-28" placeholder={t("Max qty (blank = open)", "الحد الأقصى (فارغ = مفتوح)")} inputMode="numeric" value={tierDraft.maxQuantity} onChange={(e) => setTierDraft((d) => ({ ...d, maxQuantity: e.target.value }))} />
                  <Input className="w-32" placeholder={t("Unit cost EGP", "تكلفة الوحدة بالجنيه")} inputMode="decimal" value={tierDraft.unitCost} onChange={(e) => setTierDraft((d) => ({ ...d, unitCost: e.target.value }))} />
                  <Input className="w-28" placeholder={t("Lead days", "أيام التنفيذ")} inputMode="numeric" value={tierDraft.leadTimeDays} onChange={(e) => setTierDraft((d) => ({ ...d, leadTimeDays: e.target.value }))} />
                  <Input className="w-40" type="date" aria-label={t("Valid from", "سارية من")} value={tierDraft.validFrom} onChange={(e) => setTierDraft((d) => ({ ...d, validFrom: e.target.value }))} />
                  <Input className="w-40" type="date" aria-label={t("Valid until", "سارية حتى")} value={tierDraft.validUntil} onChange={(e) => setTierDraft((d) => ({ ...d, validUntil: e.target.value }))} />
                </div>
                <div className="mt-3 flex gap-2">
                  <Button size="sm" onClick={saveTier} disabled={savingTier}>
                    {savingTier ? <Loader2 className="h-4 w-4 animate-spin" /> : editingTierId ? t("Save tier", "حفظ الشريحة") : t("Add tier", "إضافة الشريحة")}
                  </Button>
                  {editingTierId && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditingTierId(null)
                        setTierDraft(emptyTierDraft)
                      }}
                    >
                      {t("Cancel edit", "إلغاء التعديل")}
                    </Button>
                  )}
                </div>
                {tierError && (
                  <p role="alert" className="mt-2 text-sm text-rose-600">{tierError}</p>
                )}
              </div>
            </section>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
