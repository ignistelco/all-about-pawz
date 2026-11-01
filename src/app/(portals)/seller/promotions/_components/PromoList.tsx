'use client'

// Shared promotions list over /api/seller/promotions (the live
// commerce_promotions record). Variants filter the same rows:
// all campaigns, discount-type only, or flash deals (ending within
// 7 days). The pricing surface (sellerCreate) additionally splits the
// seller's own promotions (mine=true — seller_id stamped by migration
// 20261097) from platform campaigns, with a create form wired to
// POST /api/seller/promotions and an active toggle wired to PATCH on
// the seller's own rows only. Until that migration is applied, every
// row reads mine=false and creation answers an honest 503 from the
// API, which the form surfaces — nothing is faked.

import { useState } from "react"
import { Plus, Tag, X } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, StatusPill, field, fmtDate, sellerPost, sellerSend, useSellerApi,
} from "@/components/pawz/seller/SellerData"

type PromoData = { promotions: Record<string, unknown>[] }

export function promoDiscount(r: Record<string, unknown>): string {
  const type = field(r, "promotion_type")
  const value = r.value != null ? Number(r.value) : null
  if (value == null) return type ? type.replace(/_/g, " ") : "—"
  if (type === "percentage" || type === "percent_off") return `${value}% off`
  if (type === "fixed_amount" || type === "amount_off") return `$${value.toFixed(2)} off`
  if (type === "set_price") return `Set price $${value.toFixed(2)}`
  return `${type ? type.replace(/_/g, " ") + " " : ""}${value}`
}

export const PROMO_COLUMNS = [
  { key: "name", label: "Promotion", render: (r: Record<string, unknown>) => field(r, "name") || "Promotion" },
  { key: "code", label: "Code", render: (r: Record<string, unknown>) => field(r, "code") || (r.is_automatic ? "Automatic" : "—") },
  { key: "discount", label: "Discount", render: (r: Record<string, unknown>) => promoDiscount(r) },
  {
    key: "usage",
    label: "Used",
    render: (r: Record<string, unknown>) =>
      `${Number(r.usage_count ?? 0)}${r.usage_limit ? ` / ${Number(r.usage_limit)}` : ""}`,
  },
  { key: "active", label: "Status", render: (r: Record<string, unknown>) => <StatusPill status={r.active === false ? "inactive" : "active"} /> },
  { key: "end_at", label: "Ends", render: (r: Record<string, unknown>) => fmtDate(r.end_at) },
]

const TYPE_OPTIONS = [
  { value: "percent_off", label: "Percent off" },
  { value: "amount_off", label: "Amount off" },
  { value: "bogo", label: "Buy one get one" },
  { value: "set_price", label: "Set price" },
]

export default function PromoList({
  title,
  description,
  filter,
  emptyTitle,
  emptyDescription,
  sellerCreate = false,
}: {
  title: string
  description: string
  filter: "all" | "discounts" | "flash"
  emptyTitle: string
  emptyDescription: string
  sellerCreate?: boolean
}) {
  const { data, loading, error, reload } = useSellerApi<PromoData>("/api/seller/promotions")

  const [creating, setCreating] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState("")
  const [code, setCode] = useState("")
  const [promotionType, setPromotionType] = useState("percent_off")
  const [value, setValue] = useState("")
  const [minimumSubtotal, setMinimumSubtotal] = useState("")
  const [maximumDiscount, setMaximumDiscount] = useState("")
  const [startAt, setStartAt] = useState("")
  const [endAt, setEndAt] = useState("")
  const [usageLimit, setUsageLimit] = useState("")
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const rows = (data?.promotions ?? []).filter((p) => {
    if (filter === "all") return true
    if (filter === "discounts") return field(p, "promotion_type") !== "set_price"
    // flash: active and ending within 7 days
    if (p.active === false || !p.end_at) return false
    const ends = new Date(String(p.end_at)).getTime()
    return ends >= Date.now() && ends <= Date.now() + 7 * 24 * 3600 * 1000
  })

  const mine = rows.filter((p) => p.mine === true)
  const platform = rows.filter((p) => p.mine !== true)

  const openCreate = () => {
    setCreating(true)
    setEditingId(null)
    setName("")
    setCode("")
    setPromotionType("percent_off")
    setValue("")
    setMinimumSubtotal("")
    setMaximumDiscount("")
    setStartAt("")
    setEndAt("")
    setUsageLimit("")
    setFormError(null)
  }

  const toLocalInput = (v: unknown): string => {
    if (!v) return ""
    const d = new Date(String(v))
    return isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 16)
  }

  // Edit one of the seller's OWN promotions: the form reopens
  // prefilled from the row, and saving PATCHes the same record the
  // toggle uses (the API refuses anyone else's promotion with a 404).
  // Code and type are fixed after creation — the API's edit contract
  // covers name, value, window, limits, and active state.
  const openEdit = (r: Record<string, unknown>) => {
    setEditingId(String(r.id))
    setCreating(true)
    setName(field(r, "name") === "—" ? "" : field(r, "name"))
    setCode(field(r, "code") === "—" ? "" : field(r, "code"))
    setPromotionType(field(r, "promotion_type") === "—" ? "percent_off" : field(r, "promotion_type"))
    setValue(r.value != null ? String(r.value) : "")
    setMinimumSubtotal(r.minimum_subtotal != null ? String(r.minimum_subtotal) : "")
    setMaximumDiscount(r.maximum_discount != null ? String(r.maximum_discount) : "")
    setStartAt(toLocalInput(r.start_at))
    setEndAt(toLocalInput(r.end_at))
    setUsageLimit(r.usage_limit != null ? String(r.usage_limit) : "")
    setFormError(null)
  }

  const save = async () => {
    setSaving(true)
    setFormError(null)
    try {
      if (editingId) {
        await sellerSend("PATCH", "/api/seller/promotions", {
          id: editingId,
          name: name.trim(),
          value: Number(value),
          minimum_subtotal: minimumSubtotal.trim() ? Number(minimumSubtotal) : null,
          maximum_discount: maximumDiscount.trim() ? Number(maximumDiscount) : null,
          start_at: startAt || null,
          end_at: endAt || null,
          usage_limit: usageLimit.trim() ? Number(usageLimit) : null,
        })
      } else {
        await sellerPost("/api/seller/promotions", {
          name: name.trim(),
          ...(code.trim() ? { code: code.trim() } : {}),
          promotion_type: promotionType,
          value: Number(value),
          ...(minimumSubtotal.trim() ? { minimum_subtotal: Number(minimumSubtotal) } : {}),
          ...(maximumDiscount.trim() ? { maximum_discount: Number(maximumDiscount) } : {}),
          ...(startAt ? { start_at: startAt } : {}),
          ...(endAt ? { end_at: endAt } : {}),
          ...(usageLimit.trim() ? { usage_limit: Number(usageLimit) } : {}),
        })
      }
      setCreating(false)
      setEditingId(null)
      reload()
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Failed to save promotion")
    } finally {
      setSaving(false)
    }
  }

  const toggleActive = async (r: Record<string, unknown>) => {
    setFormError(null)
    try {
      await sellerSend("PATCH", "/api/seller/promotions", { id: String(r.id), active: r.active === false })
      reload()
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Failed to update promotion")
    }
  }

  const mineColumns = [
    ...PROMO_COLUMNS,
    {
      key: "toggle",
      label: "",
      render: (r: Record<string, unknown>) => (
        <span className="inline-flex items-center gap-3">
          <button
            onClick={() => openEdit(r)}
            className="text-muted-foreground hover:text-foreground"
          >
            Edit
          </button>
          <button
            onClick={() => toggleActive(r)}
            className="text-muted-foreground hover:text-foreground"
          >
            {r.active === false ? "Activate" : "Deactivate"}
          </button>
        </span>
      ),
    },
  ]

  const inputCls = "w-full rounded-lg border bg-background px-3 py-2 text-sm"

  return (
    <div className="space-y-6">
      <SellerPageHeader title={title} description={description} />
      {sellerCreate && !creating && (
        <div className="flex justify-end">
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" /> Create promotion
          </button>
        </div>
      )}

      {formError && !creating && (
        <p className="rounded-lg bg-destructive/10 px-4 py-2 text-sm text-destructive">{formError}</p>
      )}

      {sellerCreate && creating && (
        <div className="rounded-xl border bg-card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-semibold">{editingId ? "Edit promotion" : "New promotion"}</h3>
            <button onClick={() => { setCreating(false); setEditingId(null) }} className="text-muted-foreground hover:text-foreground" aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          </div>
          {editingId && (
            <p className="mb-4 text-sm text-muted-foreground">
              Code and type are fixed once a promotion is created; name, value, window, and limits can change.
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="e.g. Spring grooming sale" />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Code (optional)</span>
              <input value={code} onChange={(e) => setCode(e.target.value)} disabled={!!editingId} className={inputCls} placeholder="Derived from the name if left blank" />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Type</span>
              <select value={promotionType} onChange={(e) => setPromotionType(e.target.value)} disabled={!!editingId} className={inputCls}>
                {TYPE_OPTIONS.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Value</span>
              <input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" className={inputCls} placeholder={promotionType === "percent_off" ? "Percent (e.g. 15)" : "Amount in dollars"} />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Minimum subtotal (optional)</span>
              <input value={minimumSubtotal} onChange={(e) => setMinimumSubtotal(e.target.value)} inputMode="decimal" className={inputCls} />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Maximum discount (optional)</span>
              <input value={maximumDiscount} onChange={(e) => setMaximumDiscount(e.target.value)} inputMode="decimal" className={inputCls} />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Starts (optional)</span>
              <input type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} className={inputCls} />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Ends (optional)</span>
              <input type="datetime-local" value={endAt} onChange={(e) => setEndAt(e.target.value)} className={inputCls} />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Usage limit (optional)</span>
              <input type="number" min={1} value={usageLimit} onChange={(e) => setUsageLimit(e.target.value)} className={inputCls} />
            </label>
          </div>
          {formError && <p className="mt-4 rounded-lg bg-destructive/10 px-4 py-2 text-sm text-destructive">{formError}</p>}
          <div className="mt-5 flex gap-3">
            <button
              onClick={save}
              disabled={saving || !name.trim() || !value.trim() || !(Number(value) > 0)}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {saving ? "Saving…" : editingId ? "Save changes" : "Create promotion"}
            </button>
            <button onClick={() => { setCreating(false); setEditingId(null) }} className="rounded-lg border px-4 py-2 text-sm hover:bg-muted">
              Cancel
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : sellerCreate ? (
        <div className="space-y-8">
          <section className="space-y-3">
            <h2 className="text-base font-semibold">Your promotions</h2>
            {mine.length === 0 ? (
              <SellerEmptyState
                icon={Tag}
                title="No promotions of your own yet"
                description="Promotions you create with the button above are stamped as yours and appear here, where you can switch them on and off."
              />
            ) : (
              <SellerTable columns={mineColumns} rows={mine} empty="No promotions." />
            )}
          </section>
          <section className="space-y-3">
            <h2 className="text-base font-semibold">Platform campaigns</h2>
            {platform.length === 0 ? (
              <SellerEmptyState
                icon={Tag}
                title="No platform campaigns running"
                description="Marketplace-wide campaigns appear here with their code, value, and window when they run."
              />
            ) : (
              <SellerTable columns={PROMO_COLUMNS} rows={platform} empty="No promotions." />
            )}
          </section>
        </div>
      ) : rows.length === 0 ? (
        <SellerEmptyState
          icon={Tag}
          title={emptyTitle}
          description={emptyDescription}
          actionLabel="Go to catalog"
          actionHref="/seller/catalog/overview"
        />
      ) : (
        <SellerTable columns={PROMO_COLUMNS} rows={rows} empty="No promotions." />
      )}
    </div>
  )
}
