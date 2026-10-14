'use client'

// AI disclosures — the marketplace's AI policies the seller is bound
// by (from the published policy store, via /api/seller/policies),
// the AI features actually in use on their store (from their own
// invocation log), and their acceptance state for each disclosure
// policy.

import Link from "next/link"
import { FileWarning } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoading, field, useSellerApi } from "@/components/pawz/seller/SellerData"

type PoliciesData = {
  policies: Record<string, unknown>[]
  acceptances: Record<string, unknown>[]
}
type AiData = {
  features: string[]
  disclosures: Record<string, unknown>[]
}

export default function AiDisclosuresPage() {
  const policies = useSellerApi<PoliciesData>("/api/seller/policies")
  const ai = useSellerApi<AiData>("/api/seller/ai")

  const aiPolicies = (policies.data?.policies ?? []).filter((p) =>
    `${field(p, "title")} ${field(p, "category")} ${field(p, "slug")}`.toLowerCase().match(/ai|artificial|automat|disclos/)
  )
  const acceptedIds = new Set((policies.data?.acceptances ?? []).map((a) => String(a.policy_id)))

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="AI disclosures"
        description="What the marketplace requires you to disclose about AI-generated content — and what AI is doing on your store."
      />
      {policies.loading || ai.loading ? (
        <SellerLoading />
      ) : (
        <>
          <div className="rounded-xl border bg-card p-5">
            <h3 className="font-semibold">AI features active on your store</h3>
            {(ai.data?.features.length ?? 0) === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                No AI features have run on your store yet. When one does — listing assistance, pricing
                suggestions, review summaries — it will be named here, and the disclosure rules below apply to its output.
              </p>
            ) : (
              <div className="mt-3 flex flex-wrap gap-2">
                {(ai.data?.features ?? []).map((f) => {
                  const ack = (ai.data?.disclosures ?? []).find((d) => field(d, "feature") === f)
                  return ack ? (
                    <span key={f} className="rounded-full bg-emerald-100 px-3 py-1 text-sm capitalize text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
                      {f.replace(/_/g, " ")} · disclosure acknowledged
                    </span>
                  ) : (
                    <span key={f} className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm capitalize">
                      {f.replace(/_/g, " ")}
                      <button
                        type="button"
                        className="font-medium text-primary underline"
                        onClick={async () => {
                          await fetch("/api/seller/ai", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ feature: f }),
                          }).catch(() => {})
                          ai.reload()
                        }}
                      >
                        Acknowledge disclosure
                      </button>
                    </span>
                  )
                })}
              </div>
            )}
          </div>

          {aiPolicies.length === 0 ? (
            <SellerEmptyState
              icon={FileWarning}
              title="No AI disclosure policies published"
              description="The platform hasn't published AI-specific disclosure policies yet. The general seller policies still govern AI-generated content on your listings — review them under Governance → Policies."
              actionLabel="Review policies"
              actionHref="/seller/governance/policies"
            />
          ) : (
            <div className="divide-y rounded-xl border bg-card">
              {aiPolicies.map((p) => (
                <div key={String(p.id)} className="flex items-start justify-between gap-3 px-5 py-4">
                  <div>
                    <p className="font-medium">{field(p, "title")}</p>
                    <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{field(p, "body")}</p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${
                      acceptedIds.has(String(p.id))
                        ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                        : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200"
                    }`}
                  >
                    {acceptedIds.has(String(p.id)) ? "Accepted" : "Not accepted"}
                  </span>
                </div>
              ))}
            </div>
          )}
          <p className="text-sm text-muted-foreground">
            Accept disclosure policies under{" "}
            <Link href="/seller/governance/policies" className="font-medium text-primary underline">
              Governance → Policies
            </Link>
            .
          </p>
        </>
      )}
    </div>
  )
}
