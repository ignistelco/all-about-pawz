'use client'

// §16.2 Integration Methods — the three real ways to integrate, each with
// its live state for this account: API (seller-type entitlement, keys
// platform-issued), CSV import, and Webhooks (real count from the API).

import { useEffect, useState } from "react"
import Link from "next/link"
import { KeyRound, Upload, Webhook, Plug } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoading } from "@/components/pawz/seller/SellerData"

export default function MethodsPage() {
  const [api, setApi] = useState<{ allowed?: boolean; sellerType?: string; error?: string } | null>(null)
  const [hookCount, setHookCount] = useState<number | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch("/api/seller/api-access", { cache: "no-store" })
      .then(async (r) => {
        const d = await r.json().catch(() => ({}))
        if (cancelled) return
        setApi(d)
        if (d.allowed) {
          const wr = await fetch("/api/seller/integrations/webhooks", { cache: "no-store" })
          const wd = await wr.json().catch(() => ({}))
          if (!cancelled) setHookCount(Array.isArray(wd.webhooks) ? wd.webhooks.length : 0)
        }
      })
      .catch((e) => { if (!cancelled) setFailed(e instanceof Error ? e.message : "Failed to load integration methods") })
    return () => { cancelled = true }
  }, [])

  const card = "block rounded-xl border bg-card p-6 hover:border-primary/50"
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <SellerPageHeader title="Integration methods" description="The ways your catalog and orders connect to the platform." />
      {!api && !failed ? <SellerLoading label="Loading integration methods…" /> : failed ? (
        <p className="text-sm text-destructive">Couldn&apos;t load integration methods: {failed}</p>
      ) : (
        <div className="grid gap-4">
          <div className={card}>
            <h2 className="flex items-center gap-2 font-semibold"><KeyRound className="h-4 w-4" /> API</h2>
            {api?.allowed ? (
              <p className="mt-2 text-sm text-muted-foreground">Included with your account type ({api.sellerType}). API credentials are issued by the platform team — there is no self-serve key generation. <Link href="/seller/settings/api-access" className="font-medium text-primary hover:underline">View your API access</Link></p>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">{api?.error || "API access isn't available for your account type."}</p>
            )}
          </div>
          <Link href="/seller/catalog/imports" className={card}>
            <h2 className="flex items-center gap-2 font-semibold"><Upload className="h-4 w-4" /> CSV import</h2>
            <p className="mt-2 text-sm text-muted-foreground">Bring your catalog in by file under Catalog → Imports — available to every account type, and the primary method for reseller and drop shipper accounts.</p>
          </Link>
          <Link href="/seller/settings/api-access/webhooks" className={card}>
            <h2 className="flex items-center gap-2 font-semibold"><Webhook className="h-4 w-4" /> Webhooks</h2>
            <p className="mt-2 text-sm text-muted-foreground">{api?.allowed ? (hookCount === null ? "Loading your webhooks…" : hookCount === 0 ? "No webhooks configured yet — add an endpoint to receive signed order, return, payout, and listing events." : `You have ${hookCount} webhook${hookCount === 1 ? "" : "s"} configured.`) : "Available with API access for manufacturer and supplier accounts."}</p>
          </Link>
          <Link href="/seller/settings/api-access/providers" className={card}>
            <h2 className="flex items-center gap-2 font-semibold"><Plug className="h-4 w-4" /> Solution providers</h2>
            <p className="mt-2 text-sm text-muted-foreground">Connect shipping, accounting, ERP, and marketing providers to your account.</p>
          </Link>
        </div>
      )}
    </div>
  )
}
