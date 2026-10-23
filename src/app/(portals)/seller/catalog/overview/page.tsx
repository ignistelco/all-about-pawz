'use client'

import { useEffect, useState } from "react"
import Link from "next/link"
import {
  Package,
  CheckCircle2,
  Clock,
  EyeOff,
  Plus,
  Layers,
  Boxes,
  Image as ImageIcon,
  FolderTree,
  Upload,
  Gauge,
  ArrowRight,
  Loader2,
} from "lucide-react"
import { SellerLoadError } from "@/components/pawz/seller/SellerData"

type Stats = {
  total: number
  active: number
  pending: number
  suppressed: number
}

const QUICK_LINKS = [
  { label: "Manage listings", description: "Search, filter, and edit your listings", href: "/seller/catalog/listings", icon: Package },
  { label: "Add a listing", description: "Choose from 5 creation methods", href: "/seller/catalog/listings/new", icon: Plus },
  { label: "Variant groups", description: "Group size, color, and flavor variants", href: "/seller/catalog/variants", icon: Layers },
  { label: "Bundles", description: "Sell products together as a bundle", href: "/seller/catalog/bundles", icon: Boxes },
  { label: "Media library", description: "Images and videos for your listings", href: "/seller/catalog/media", icon: ImageIcon },
  { label: "Categories", description: "Browse the category tree", href: "/seller/catalog/categories", icon: FolderTree },
  { label: "Imports", description: "Spreadsheet and supplier import history", href: "/seller/catalog/imports", icon: Upload },
  { label: "Listing quality", description: "Fix issues hurting your listing health", href: "/seller/catalog/quality", icon: Gauge },
  { label: "Suppressions", description: "Listings hidden from the storefront", href: "/seller/catalog/suppression", icon: EyeOff },
]

export default function CatalogOverviewPage() {
  const [stats, setStats] = useState<Stats | null>(null)
  const [brands, setBrands] = useState<{ brand_name?: string; status?: string }[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([
      fetch("/api/seller/products", { cache: "no-store" }).then((r) => {
        if (!r.ok) throw new Error(`Products failed to load (${r.status})`)
        return r.json()
      }),
      fetch("/api/seller/catalog", { cache: "no-store" }).then((r) => {
        if (!r.ok) throw new Error(`Catalog failed to load (${r.status})`)
        return r.json()
      }),
    ])
      .then(([d, cat]) => {
        if (d.error || cat.error) throw new Error(d.error || cat.error)
        const products = Array.isArray(d.products) ? d.products : []
        // Status now comes from the products API (metadata status), and
        // suppressions from the governed seller_listings record — both real.
        const governed = Array.isArray(cat.listings) ? cat.listings : []
        setBrands(Array.isArray(cat.brands) ? cat.brands : [])
        setStats({
          total: products.length,
          active: products.filter((p: any) => p.status === "active").length,
          pending: products.filter((p: any) => p.status === "pending_review").length,
          suppressed: governed.filter(
            (l: any) => l.suppression_reason || String(l.status || "") === "suppressed"
          ).length,
        })
      })
      .catch((e) => {
        // A failed read is an error state, never zeroed stats under a
        // "Counts are live" claim. (Census fix, 2026-10-23.)
        setLoadError(e instanceof Error ? e.message : "Catalog counts failed to load")
      })
      .finally(() => setLoading(false))
  }, [])

  const cards = [
    { label: "Total listings", value: stats?.total ?? 0, icon: Package, tone: "text-primary" },
    { label: "Active", value: stats?.active ?? 0, icon: CheckCircle2, tone: "text-green-600" },
    { label: "Pending review", value: stats?.pending ?? 0, icon: Clock, tone: "text-amber-600" },
    { label: "Suppressed", value: stats?.suppressed ?? 0, icon: EyeOff, tone: "text-red-600" },
  ]

  if (!loading && loadError) {
    return (
      <div className="space-y-8">
        <SellerLoadError error={loadError} />
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="rounded-xl border bg-card p-5">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium text-muted-foreground">{c.label}</p>
              <c.icon className={`h-5 w-5 ${c.tone}`} />
            </div>
            <p className="mt-2 text-3xl font-bold">
              {loading ? <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /> : c.value}
            </p>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        Counts are live: totals and review status from your catalog items, suppressions from the
        platform&apos;s listing review record.
      </p>

      <div>
        <h2 className="text-lg font-semibold">Quick links</h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {QUICK_LINKS.map((q) => (
            <Link
              key={q.href}
              href={q.href}
              className="group rounded-xl border bg-card p-5 transition hover:shadow-md"
            >
              <div className="flex items-center justify-between">
                <q.icon className="h-5 w-5 text-muted-foreground group-hover:text-primary" />
                <ArrowRight className="h-4 w-4 text-muted-foreground opacity-0 transition group-hover:opacity-100" />
              </div>
              <h3 className="mt-3 font-semibold">{q.label}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{q.description}</p>
            </Link>
          ))}
        </div>
      </div>

      {/* Brand authorizations (B4): the brands this seller is authorized
          to sell, with the platform's decision on each. */}
      <div>
        <h2 className="text-lg font-semibold">Brand authorizations</h2>
        {brands.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">
            No brand authorizations on file. Brand authorization is reviewed by the platform when
            you list branded products — decisions will appear here.
          </p>
        ) : (
          <ul className="mt-3 divide-y rounded-xl border bg-card">
            {brands.map((b, i) => (
              <li key={i} className="flex items-center justify-between px-5 py-3 text-sm">
                <span className="font-medium">{b.brand_name || "Brand"}</span>
                <span className="capitalize text-muted-foreground">{b.status || "—"}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
