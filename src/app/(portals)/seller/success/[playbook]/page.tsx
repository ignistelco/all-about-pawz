'use client'

// A Success Hub playbook — the program explained, plus the seller's
// REAL standing in it, computed from the same live APIs the program's
// working surface uses (inventory, pricing, promotions, AI usage,
// capabilities). No standing is ever invented: an empty panel means
// the program has no activity for this seller yet.

import { use } from "react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowRight } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoading, fmtCents, useSellerApi } from "@/components/pawz/seller/SellerData"
import { getPlaybook, type Playbook } from "@/lib/sellers/playbooks"

type InvData = {
  inventory: Record<string, unknown>[]
  recommendations: Record<string, unknown>[]
  inbound: Record<string, unknown>[]
}
type PricingData = { autopriceRules: Record<string, unknown>[] }
type ProductsData = { products: Record<string, unknown>[] }
type PromoData = { promotions: Record<string, unknown>[] }
type AiData = { totals: { calls: number }; features: string[] }
type ShellData = { capabilities: { can_advertise: boolean } | null }

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-card p-5">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-2 text-3xl font-bold tracking-tight">{value}</p>
    </div>
  )
}

function Standing({ playbook }: { playbook: Playbook }) {
  const inv = useSellerApi<InvData>("/api/seller/inventory")
  const pricing = useSellerApi<PricingData>("/api/seller/pricing")
  const products = useSellerApi<ProductsData>("/api/seller/products")
  const promos = useSellerApi<PromoData>("/api/seller/promotions")
  const ai = useSellerApi<AiData>("/api/seller/ai")
  const shell = useSellerApi<ShellData>("/api/seller/shell")

  switch (playbook.kind) {
    case "wfs":
      return (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          <Stat label="Inbound shipments" value={String(inv.data?.inbound.length ?? 0)} />
          <Stat label="Tracked listings" value={String(inv.data?.inventory.length ?? 0)} />
        </div>
      )
    case "restock-wfs":
      return (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          <Stat label="Inbound shipments" value={String(inv.data?.inbound.length ?? 0)} />
          <Stat label="Replenishment recommendations" value={String(inv.data?.recommendations.length ?? 0)} />
        </div>
      )
    case "restock-sf": {
      const low = (inv.data?.inventory ?? []).filter((r) => (Number(r.available) || 0) <= 5).length
      return (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          <Stat label="Listings at low stock (≤5)" value={String(low)} />
          <Stat label="Recommendations waiting" value={String(inv.data?.recommendations.length ?? 0)} />
        </div>
      )
    }
    case "match-price":
    case "buy-box": {
      const prices = (products.data?.products ?? []).map((p) => Number(p.price_cents) || 0).filter((n) => n > 0)
      return (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          <Stat label="Priced listings" value={String(prices.length)} />
          <Stat
            label="Average price"
            value={prices.length ? fmtCents(Math.round(prices.reduce((s, n) => s + n, 0) / prices.length)) : "—"}
          />
        </div>
      )
    }
    case "autoprice": {
      const active = (pricing.data?.autopriceRules ?? []).filter((r) => r.is_active !== false).length
      return (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          <Stat label="Active AutoPrice rules" value={String(active)} />
        </div>
      )
    }
    case "sem":
      return (
        <div className="rounded-xl border bg-card p-5">
          <p className="text-sm text-muted-foreground">Advertising capability</p>
          <p className="mt-2 text-lg font-semibold">
            {shell.data?.capabilities?.can_advertise ? "Granted — advertising is available to your account" : "Not granted yet"}
          </p>
          {!shell.data?.capabilities?.can_advertise && (
            <p className="mt-1 text-sm text-muted-foreground">
              Sponsored placement requires the advertising capability, granted by the platform. Your standing
              appears here the moment it's granted.
            </p>
          )}
        </div>
      )
    case "genai":
      return (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          <Stat label="AI calls on your store" value={String(ai.data?.totals.calls ?? 0)} />
          <Stat label="AI features used" value={String(ai.data?.features.length ?? 0)} />
        </div>
      )
    case "flash-deals": {
      const flash = (promos.data?.promotions ?? []).filter((p) => {
        if (p.active === false || !p.end_at) return false
        const ends = new Date(String(p.end_at)).getTime()
        return ends >= Date.now() && ends <= Date.now() + 7 * 24 * 3600 * 1000
      })
      return (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          <Stat label="Flash deals live now" value={String(flash.length)} />
          <Stat label="Campaigns on the record" value={String(promos.data?.promotions.length ?? 0)} />
        </div>
      )
    }
    default:
      return (
        <div className="rounded-xl border bg-card p-5">
          <p className="text-sm text-muted-foreground">
            Your standing in this program is tracked on its working surface — open it below. Activity there
            is the record; nothing about this program is estimated here.
          </p>
        </div>
      )
  }
}

export default function PlaybookPage({ params }: { params: Promise<{ playbook: string }> }) {
  const { playbook: id } = use(params)
  const playbook = getPlaybook(id)
  if (!playbook) notFound()

  return (
    <div className="space-y-6">
      <SellerPageHeader title={playbook.name} description={playbook.desc} />
      <Standing playbook={playbook} />
      <Link
        href={playbook.href}
        className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
      >
        {playbook.hrefLabel} <ArrowRight className="h-4 w-4" />
      </Link>
      <p className="text-sm text-muted-foreground">
        <Link href="/seller/success" className="font-medium text-primary underline">
          All playbooks
        </Link>
      </p>
    </div>
  )
}
