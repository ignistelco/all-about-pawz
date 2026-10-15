'use client'

// Authorizations — the seller's brand authorizations
// (seller_brand_authorizations): which brands they may sell, under
// what type of authorization, its validity window, and review state.
// Admin grants and reviews these; the seller sees the decision here
// (data graph leg B4: brand status reaches the seller).

import { useState } from "react"
import { ShieldCheck } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, useSellerApi,
} from "@/components/pawz/seller/SellerData"
import { AUTH_COLUMNS } from "../_components/AuthColumns"

type BrandsData = { authorizations: Record<string, unknown>[] }

const TYPE_OPTIONS = [
  { id: "", label: "Let the platform determine my type" },
  { id: "brand_owner", label: "Brand owner — I own this brand" },
  { id: "authorized_reseller", label: "Authorized reseller — I buy through authorized channels" },
  { id: "distributor", label: "Distributor — I distribute this brand's products" },
]

export default function BrandAuthorizationsPage() {
  const { data, loading, error, reload } = useSellerApi<BrandsData>("/api/seller/brands")
  const [brandName, setBrandName] = useState("")
  const [authType, setAuthType] = useState("")
  const [evidenceUrl, setEvidenceUrl] = useState("")
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const request = async () => {
    if (!brandName.trim()) return
    setSaving(true)
    setNotice(null)
    try {
      const r = await fetch("/api/seller/brands", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brand_name: brandName.trim(),
          authorization_type: authType || undefined,
          evidence_url: evidenceUrl.trim() || undefined,
        }),
      })
      const d = await r.json()
      if (!r.ok || d.error) throw new Error(d.error || "Request failed")
      setNotice(
        d.outcome === "created"
          ? `Authorization requested for ${d.brand?.name ?? brandName.trim()} — it's now pending platform review.`
          : d.outcome === "already_approved"
            ? `You're already approved to sell ${d.brand?.name ?? brandName.trim()}.`
            : `A request for ${d.brand?.name ?? brandName.trim()} is already pending review.`,
      )
      setBrandName("")
      setEvidenceUrl("")
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Failed to request authorization")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Authorizations"
        description="Your standing permission to sell each brand — granted and reviewed by the platform."
      />

      <div className="max-w-xl rounded-xl border bg-card p-6">
        <h2 className="font-semibold">Request authorization for a brand</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Declare a brand you want to sell. The platform verifies your authorization before
          you can list under that brand — that's what keeps the catalog canonical.
        </p>
        <div className="mt-4 grid gap-3">
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Brand name</span>
            <input
              value={brandName}
              onChange={(e) => setBrandName(e.target.value)}
              placeholder="e.g. Acme Pet Co."
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Authorization type</span>
            <select
              value={authType}
              onChange={(e) => setAuthType(e.target.value)}
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            >
              {TYPE_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>{o.label}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Evidence link (optional)</span>
            <input
              value={evidenceUrl}
              onChange={(e) => setEvidenceUrl(e.target.value)}
              placeholder="Link to your authorization letter or reseller agreement"
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
            />
          </label>
          <div>
            <button
              onClick={request}
              disabled={saving || !brandName.trim()}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {saving ? "Requesting…" : "Request authorization"}
            </button>
          </div>
          {notice && <p className="rounded-md bg-muted px-4 py-2 text-sm text-muted-foreground">{notice}</p>}
        </div>
      </div>

      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : data.authorizations.length === 0 ? (
        <SellerEmptyState
          icon={ShieldCheck}
          title="No brand authorizations yet"
          description="If you sell brands you don't own, the platform records your authorization here — with its type, validity, and review state. Authorizations are requested during onboarding (Step 4) with your brand evidence."
        />
      ) : (
        <SellerTable columns={AUTH_COLUMNS} rows={data.authorizations} empty="No authorizations." />
      )}
    </div>
  )
}
