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

export default function ApiAccessPage() {
  const [data, setData] = useState<ApiAccessData | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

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
            Your account type integrates through the API. Keys are issued by the platform
            team while self-serve key management is being built — contact seller support
            and an integration credential will be provisioned for your account.
          </p>
          <Link
            href="/seller/communication/support"
            className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            Ask support about API credentials
          </Link>
        </div>
      ) : null}
    </div>
  )
}
