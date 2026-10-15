'use client'

// Shared promotions list over /api/seller/promotions (the live
// commerce_promotions record). Variants filter the same rows:
// all campaigns, discount-type only, or flash deals (ending within
// 7 days). Promotions are created in the catalog product workflow —
// the platform's one promotions system — and land here automatically.

import { Tag } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, StatusPill, field, fmtDate, useSellerApi,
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

export default function PromoList({
  title,
  description,
  filter,
  emptyTitle,
  emptyDescription,
}: {
  title: string
  description: string
  filter: "all" | "discounts" | "flash"
  emptyTitle: string
  emptyDescription: string
}) {
  const { data, loading, error } = useSellerApi<PromoData>("/api/seller/promotions")

  const rows = (data?.promotions ?? []).filter((p) => {
    if (filter === "all") return true
    if (filter === "discounts") return field(p, "promotion_type") !== "set_price"
    // flash: active and ending within 7 days
    if (p.active === false || !p.end_at) return false
    const ends = new Date(String(p.end_at)).getTime()
    return ends >= Date.now() && ends <= Date.now() + 7 * 24 * 3600 * 1000
  })

  return (
    <div className="space-y-6">
      <SellerPageHeader title={title} description={description} />
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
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
