'use client'

// Gen-AI Edit — the Success Hub door to the Gen-AI listing editor
// (census SH.9 / List B6.3). The editor itself lives inside each
// listing's editor (Catalog → Listings → a listing → "Gen-AI listing
// edit", backed by POST /api/seller/catalog/gen-ai) — it is a
// per-listing tool, so this door is the seller's real listings, each
// linking into its own editor. Nothing here is a poster: the list is
// the seller's live catalog from /api/seller/products.

import Link from "next/link"
import { ArrowLeft, ArrowRight, Wand2 } from "lucide-react"
import { SellerPageHeader, SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError,
  SellerLoading,
  field,
  fmtCents,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

type ProductsData = { products: Record<string, unknown>[] }

export default function Page() {
  const { data, loading, error } = useSellerApi<ProductsData>("/api/seller/products")
  const listings = data?.products ?? []

  return (
    <div>
      <Link
        href="/seller/analytics/success-hub"
        className="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to Success Hub
      </Link>
      <SellerPageHeader
        title="Gen-AI Edit"
        description="AI-assisted listing copy lives in each listing's editor. Pick a listing to open it — the Gen-AI panel is on the editor, working on that listing's real record."
      />
      {loading ? (
        <SellerLoading label="Loading your listings…" />
      ) : error ? (
        <SellerLoadError error={error} />
      ) : listings.length === 0 ? (
        <SellerEmptyState
          icon={Wand2}
          title="No listings to edit yet"
          description="The Gen-AI editor works on a listing — create your first listing and it will appear here with a door into its editor."
        />
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {listings.map((p) => (
            <li key={String(p.id)}>
              <Link
                href={`/seller/catalog/listings/${String(p.id)}`}
                className="flex items-center justify-between gap-3 px-5 py-3.5 text-sm transition-colors hover:bg-muted/40"
              >
                <span>
                  <span className="font-medium">{field(p, "name")}</span>
                  <span className="block text-xs text-muted-foreground">
                    {field(p, "sku") !== "—" ? `SKU ${field(p, "sku")} · ` : ""}
                    {typeof p.price_cents === "number" && p.price_cents > 0
                      ? fmtCents(p.price_cents)
                      : "Not priced"}
                    {p.active === false ? " · Inactive" : ""}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-primary">
                  <Wand2 className="h-4 w-4" /> Open editor <ArrowRight className="h-4 w-4" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
