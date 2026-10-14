'use client'

// Listing quality — Listing Quality score + fix queue (original tree:
// /seller/catalog/quality → kpi_snapshots (listing_quality), insights).
// The scores are the platform's recorded seller_listings.health_score
// values; the headline KPI is the latest listing_quality snapshot in
// seller_kpi_snapshots against its definition; the fix queue is derived
// from each listing's own stored fields (missing title, description,
// price, category, GTIN, or image) — never an invented metric.

import Link from "next/link"
import { Gauge, ListChecks, Lightbulb } from "lucide-react"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  StatusPill,
  fmtDate,
  field,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface ListingIssue {
  listing_id: string
  title: string
  sku: string
  status: unknown
  health_score: unknown
  product_id: unknown
  issues: string[]
}

interface CatalogData {
  listings: Record<string, unknown>[]
  qualityKpi: {
    value: unknown
    snapshot_date?: string
    name?: string
    target?: unknown
    threshold?: unknown
    unit?: string
  } | null
  listingIssues: ListingIssue[]
  insights: Record<string, unknown>[]
}

export default function CatalogQualityPage() {
  const { data, loading, error } = useSellerApi<CatalogData>("/api/seller/catalog")

  if (loading) return <SellerLoading label="Loading listing quality…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const scored = data.listings
    .filter((l) => l.health_score !== null && l.health_score !== undefined)
    .sort((a, b) => Number(a.health_score) - Number(b.health_score))
  const fixQueue = Array.isArray(data.listingIssues) ? data.listingIssues : []
  const qualityInsights = (Array.isArray(data.insights) ? data.insights : []).filter((i) => {
    const t = String(i.insight_type || "").toLowerCase()
    return t.includes("quality") || t.includes("listing")
  })
  const kpi = data.qualityKpi

  const nothing =
    scored.length === 0 && fixQueue.length === 0 && qualityInsights.length === 0 && !kpi

  return (
    <div className="space-y-6">
      {kpi && (
        <div className="rounded-xl border bg-card p-5">
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
            <h3 className="font-semibold">{kpi.name || "Listing quality"}</h3>
            <span className="text-2xl font-bold">
              {String(kpi.value ?? "—")}
              {kpi.unit ? <span className="ml-1 text-sm font-medium text-muted-foreground">{kpi.unit}</span> : null}
            </span>
            {kpi.target !== null && kpi.target !== undefined && (
              <span className="text-sm text-muted-foreground">Target {String(kpi.target)}</span>
            )}
            {kpi.snapshot_date && (
              <span className="text-sm text-muted-foreground">Recorded {fmtDate(kpi.snapshot_date)}</span>
            )}
          </div>
        </div>
      )}

      {nothing ? (
        <SellerLeafEmpty
          icon={Gauge}
          title="No quality scores yet"
          description="Listing quality measures how complete and discoverable each listing is. Scores are recorded when the platform reviews your listings — none have been scored yet."
        />
      ) : (
        <>
          {scored.length > 0 && (
            <SellerTable
              rows={scored}
              empty={<></>}
              columns={[
                { header: "Listing", cell: (l) => <span className="font-medium">{field(l, "title")}</span> },
                { header: "SKU", cell: (l) => field(l, "sku") },
                {
                  header: "Health score",
                  cell: (l) => <span className="font-semibold">{String(l.health_score)}</span>,
                },
                { header: "Status", cell: (l) => <StatusPill value={l.status} /> },
              ]}
            />
          )}

          {fixQueue.length > 0 && (
            <div>
              <h3 className="mb-3 flex items-center gap-2 font-semibold">
                <ListChecks className="h-4 w-4" /> Fix queue
              </h3>
              <SellerTable
                rows={fixQueue as unknown as Record<string, unknown>[]}
                empty={<></>}
                columns={[
                  {
                    header: "Listing",
                    cell: (q) => {
                      const row = q as unknown as ListingIssue
                      return row.product_id ? (
                        <Link href={`/seller/products/${String(row.product_id)}`} className="font-medium hover:underline">
                          {row.title}
                        </Link>
                      ) : (
                        <span className="font-medium">{row.title}</span>
                      )
                    },
                  },
                  { header: "SKU", cell: (q) => (q as unknown as ListingIssue).sku || "—" },
                  {
                    header: "Health score",
                    cell: (q) => {
                      const v = (q as unknown as ListingIssue).health_score
                      return v === null || v === undefined ? "Not scored" : String(v)
                    },
                  },
                  {
                    header: "What to fix",
                    cell: (q) => (
                      <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
                        {(q as unknown as ListingIssue).issues.map((i) => (
                          <li key={i}>{i}</li>
                        ))}
                      </ul>
                    ),
                  },
                ]}
              />
            </div>
          )}

          {qualityInsights.length > 0 && (
            <div>
              <h3 className="mb-3 flex items-center gap-2 font-semibold">
                <Lightbulb className="h-4 w-4" /> Insights
              </h3>
              <div className="space-y-3">
                {qualityInsights.map((i, idx) => (
                  <div key={String(i.id ?? idx)} className="rounded-xl border bg-card p-4">
                    <p className="text-sm font-medium">{field(i, "title")}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{field(i, "body")}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      <div className="rounded-xl border bg-card p-5">
        <h3 className="font-semibold">What listing quality covers</h3>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Completeness of required fields (title, description, images, price)</li>
          <li>Image quality and count per listing</li>
          <li>Correct category assignment</li>
          <li>Attribute coverage for variant-eligible listings</li>
          <li>Policy-sensitive content flags before review</li>
        </ul>
      </div>
    </div>
  )
}
