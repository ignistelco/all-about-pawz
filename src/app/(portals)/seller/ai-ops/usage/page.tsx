'use client'

// AI usage — this seller's own AI invocations (ai_invocations is
// stamped with the seller id): calls, tokens, and cost by feature,
// with the recent log.

import { Activity } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, StatusPill, field, fmtDateTime, fmtDollars, useSellerApi,
} from "@/components/pawz/seller/SellerData"

type AiData = {
  invocations: Record<string, unknown>[]
  totals: { calls: number; inputTokens: number; outputTokens: number; cost: number }
  features: string[]
}

export default function AiUsagePage() {
  const { data, loading, error } = useSellerApi<AiData>("/api/seller/ai")

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="AI usage"
        description="Every AI call made on your store's behalf — feature, model, tokens, and cost."
      />
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : data.invocations.length === 0 ? (
        <SellerEmptyState
          icon={Activity}
          title="No AI usage yet"
          description="When AI tools act on your store — drafting listing copy, suggesting prices, summarizing reviews — each call is logged here with its tokens and cost."
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[
              { label: "Calls", value: String(data.totals.calls) },
              { label: "Input tokens", value: data.totals.inputTokens.toLocaleString() },
              { label: "Output tokens", value: data.totals.outputTokens.toLocaleString() },
              { label: "Cost", value: fmtDollars(data.totals.cost) },
            ].map((c) => (
              <div key={c.label} className="rounded-xl border bg-card p-5">
                <p className="text-sm text-muted-foreground">{c.label}</p>
                <p className="mt-2 text-3xl font-bold tracking-tight">{c.value}</p>
              </div>
            ))}
          </div>
          <SellerTable
            columns={[
              { key: "feature", label: "Feature", render: (r) => (field(r, "feature") || "ai").replace(/_/g, " ") },
              {
                key: "tokens",
                label: "Tokens",
                render: (r) => `${(Number(r.input_tokens ?? 0) + Number(r.output_tokens ?? 0)).toLocaleString()}`,
              },
              { key: "cost", label: "Cost", render: (r) => fmtDollars(r.cost) },
              { key: "status", label: "Status", render: (r) => <StatusPill status={field(r, "status")} /> },
              { key: "created_at", label: "When", render: (r) => fmtDateTime(r.created_at) },
            ]}
            rows={data.invocations.slice(0, 50)}
            empty="No invocations."
          />
        </>
      )}
    </div>
  )
}
