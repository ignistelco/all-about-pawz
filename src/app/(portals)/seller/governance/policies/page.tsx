'use client'

// Policies — the marketplace policies published for sellers
// (seller_policies), with the seller's own acceptance state per policy.
// Accepting WRITES seller_policy_acceptances at the policy's current
// version (data-graph H3): the acceptance the admin side reads, recorded
// — never a local checkbox that evaporates.

import { useState } from "react"
import { CheckCircle2, ScrollText } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  fmtDate,
  sellerPost,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface PoliciesData {
  policies: Record<string, unknown>[]
  acceptances: Record<string, unknown>[]
}

export default function PoliciesPage() {
  const { data, loading, error, reload } = useSellerApi<PoliciesData>("/api/seller/policies")
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if (loading) return <SellerLoading label="Loading policies…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const acceptedAt = (p: Record<string, unknown>) => {
    const a = data.acceptances.find(
      (x) => String(x.policy_id) === String(p.id) && Number(x.policy_version) === Number(p.current_version ?? 1),
    )
    return a ? String(a.accepted_at) : null
  }

  async function accept(p: Record<string, unknown>) {
    setBusy(String(p.id))
    setNotice(null)
    try {
      await sellerPost("/api/seller/policies", { policy_id: String(p.id) })
      setNotice(`Accepted "${String(p.title)}" — your acceptance is on record.`)
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Failed to record acceptance")
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Policies"
        description="The marketplace policies that govern your seller account, and your acceptance of each."
      />
      {notice && (
        <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      {data.policies.length === 0 ? (
        <div className="rounded-xl border bg-card p-6">
          <SellerEmptyState
            icon={ScrollText}
            title="No policies published yet"
            description="Marketplace policies published by the platform will appear here for your review and acceptance. None have been published yet."
          />
        </div>
      ) : (
        <div className="space-y-3">
          {data.policies.map((p) => {
            const accepted = acceptedAt(p)
            return (
              <div key={String(p.id)} className="rounded-xl border bg-card p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-semibold">{String(p.title)}</h3>
                  <Badge variant="outline">v{String(p.current_version ?? 1)}</Badge>
                  {p.category ? <Badge variant="secondary">{String(p.category)}</Badge> : null}
                  {accepted ? (
                    <Badge variant="default" className="ml-auto">
                      Accepted {fmtDate(accepted)}
                    </Badge>
                  ) : (
                    <button
                      type="button"
                      disabled={busy === String(p.id)}
                      onClick={() => accept(p)}
                      className="ml-auto rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                    >
                      {busy === String(p.id) ? "Recording…" : "Accept policy"}
                    </button>
                  )}
                </div>
                {p.body ? (
                  <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">
                    {String(p.body)}
                  </p>
                ) : null}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
