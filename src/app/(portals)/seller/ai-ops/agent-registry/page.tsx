'use client'

// Agent registry — the AI models registered for this marketplace
// (ai_models). Sellers see which models exist and their state; the
// registry itself is platform-managed.

import { Bot } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, StatusPill, field, useSellerApi,
} from "@/components/pawz/seller/SellerData"

type AiData = { models: Record<string, unknown>[] }

export default function AgentRegistryPage() {
  const { data, loading, error } = useSellerApi<AiData>("/api/seller/ai")

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Agent registry"
        description="The AI models and agents registered on this platform."
      />
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : data.models.length === 0 ? (
        <SellerEmptyState
          icon={Bot}
          title="No AI agents registered"
          description="No AI models are registered for this marketplace yet. When the platform registers models — for listing assistance, pricing, or support — they'll be listed here with their provider and version."
        />
      ) : (
        <SellerTable
          columns={[
            { key: "name", label: "Model", render: (r) => field(r, "name") || "Model" },
            { key: "provider", label: "Provider", render: (r) => field(r, "provider") || "—" },
            { key: "model_ref", label: "Reference", render: (r) => field(r, "model_ref") || "—" },
            { key: "version", label: "Version", render: (r) => field(r, "version") || "—" },
            { key: "status", label: "Status", render: (r) => <StatusPill status={field(r, "status")} /> },
          ]}
          rows={data.models}
          empty="No models registered."
        />
      )}
    </div>
  )
}
