'use client'

// Settings — API access (seller-type entitlement: manufacturer_brand
// and supplier accounts; the route enforces it — this page renders
// what the route answers). There is no seller API-key store in the
// designed schema, so entitled accounts see their entitlement and the
// provisioning path — no keys are invented here.

import { useEffect, useState } from "react"
import Link from "next/link"
import { KeyRound, Upload } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoading } from "@/components/pawz/seller/SellerData"

type ApiAccessData = {
  allowed: boolean
  sellerType: string
  provisioning?: string
  keys?: unknown[]
  error?: string
}

const TYPE_LABELS: Record<string, string> = {
  manufacturer_brand: "Manufacturer brand",
  supplier: "Supplier",
  reseller: "Reseller",
  drop_shipper: "Drop shipper",
}

type IntegrationSummary = { providers: number | null; webhooks: number | null; dpa: string | null }

export default function ApiAccessPage() {
  const [data, setData] = useState<ApiAccessData | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const [summary, setSummary] = useState<IntegrationSummary>({ providers: null, webhooks: null, dpa: null })

  // §16.1 summary: real integration state from the §16 GET routes.
  // A route that is not available yet (e.g. its migration is unapplied)
  // leaves its count null and renders as "not available yet" — never 0.
  useEffect(() => {
    if (!data?.allowed) return
    let cancelled = false
    const get = (p: string) => fetch(p, { cache: "no-store" }).then(async (r) => (r.ok ? r.json().catch(() => ({})) : null)).catch(() => null)
    Promise.all([
      get("/api/seller/integrations/providers"),
      get("/api/seller/integrations/webhooks"),
      get("/api/seller/integrations/data-processing"),
    ]).then(([p, w, d]) => {
      if (cancelled) return
      setSummary({
        providers: Array.isArray(p?.providers) ? p.providers.filter((x: { status?: string }) => x.status === "connected").length : null,
        webhooks: Array.isArray(w?.webhooks) ? w.webhooks.length : null,
        dpa: d ? (Array.isArray(d.acceptances) && d.acceptances.length > 0 ? "Signed" : d.publishedAddendum ? "Addendum published — not signed yet" : d.declaration ? "Declaration on file — no addendum published yet" : "No declaration yet") : null,
      })
    })
    return () => { cancelled = true }
  }, [data])

  useEffect(() => {
    let cancelled = false
    fetch("/api/seller/api-access", { cache: "no-store" })
      .then(async (r) => {
        const d = (await r.json().catch(() => ({}))) as ApiAccessData
        if (!cancelled) setData(d)
      })
      .catch((e) => {
        if (!cancelled) setFailed(e instanceof Error ? e.message : "Failed to load API access")
      })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <SellerPageHeader
        title="API access"
        description="Programmatic access to your catalog and orders."
      />
      {!data && !failed ? (
        <SellerLoading label="Loading your API access…" />
      ) : failed ? (
        <p className="text-sm text-destructive">Couldn't load API access: {failed}</p>
      ) : data && !data.allowed ? (
        <div className="space-y-4 rounded-xl border bg-card p-6">
          <h2 className="flex items-center gap-2 font-semibold">
            <Upload className="h-4 w-4" /> Not part of your account type
          </h2>
          <p className="text-sm text-muted-foreground">
            {data.error ||
              "API access isn't available for your account type."}
          </p>
          <p className="text-sm text-muted-foreground">
            Your account type ({TYPE_LABELS[data.sellerType] || data.sellerType || "—"})
            manages its catalog with CSV upload instead — bring your products in under
            Catalog → Imports, and matched products attach to the canonical catalog
            automatically.
          </p>
          <Link
            href="/seller/catalog/imports"
            className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            Open Catalog → Imports
          </Link>
        </div>
      ) : data ? (
        <div className="space-y-4 rounded-xl border bg-card p-6">
          <h2 className="flex items-center gap-2 font-semibold">
            <KeyRound className="h-4 w-4" /> API access is included with your account
          </h2>
          <div className="grid gap-3 rounded-md bg-muted/50 p-4 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Account type</span>
              <span>{TYPE_LABELS[data.sellerType] || data.sellerType}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Credential provisioning</span>
              <span>Issued by the platform team</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Active API keys</span>
              <span>None issued yet</span>
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            Your account type integrates through the API. API access is platform-issued
            and type-gated — manufacturer brand and supplier accounts only, for importing
            data — and there is no self-serve key generation or rotation. Contact seller
            support and an integration credential will be provisioned for your account.
          </p>
          <Link
            href="/seller/communication/support"
            className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            Ask support about API credentials
          </Link>
        </div>
      ) : null}
      {data?.allowed && (
        <div className="space-y-4">
          <div className="grid gap-3 rounded-xl border bg-card p-6 text-sm sm:grid-cols-3">
            <div><p className="text-muted-foreground">Providers connected</p><p className="mt-1 text-base font-semibold">{summary.providers === null ? "Not available yet" : summary.providers}</p></div>
            <div><p className="text-muted-foreground">Webhooks</p><p className="mt-1 text-base font-semibold">{summary.webhooks === null ? "Not available yet" : summary.webhooks}</p></div>
            <div><p className="text-muted-foreground">Data processing</p><p className="mt-1 text-base font-semibold">{summary.dpa === null ? "Not available yet" : summary.dpa}</p></div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              { href: "/seller/settings/api-access/methods", title: "Integration methods", desc: "API, CSV import, and webhooks — how each works for your account." },
              { href: "/seller/settings/api-access/providers", title: "Solution providers", desc: "Connect shipping, accounting, ERP, and marketing providers." },
              { href: "/seller/settings/api-access/webhooks", title: "Webhooks", desc: "Endpoints, signing secrets, test deliveries, and delivery history." },
              { href: "/seller/settings/api-access/data-processing", title: "Data processing", desc: "Your declaration and the data processing addendum." },
            ].map((c) => (
              <Link key={c.href} href={c.href} className="rounded-xl border bg-card p-5 hover:border-primary/50">
                <p className="font-semibold">{c.title}</p>
                <p className="mt-1 text-sm text-muted-foreground">{c.desc}</p>
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
