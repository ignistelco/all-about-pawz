'use client'

// Sales tax — the rates actually applied to this seller's sales,
// from the tenant's live acct_tax_rules.

import { ReceiptText } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, StatusPill, field, useSellerApi,
} from "@/components/pawz/seller/SellerData"

type TaxData = { rules: Record<string, unknown>[] }

export default function SalesTaxPage() {
  const { data, loading, error } = useSellerApi<TaxData>("/api/seller/tax")

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Sales tax"
        description="The sales-tax rules applied to your orders at checkout, by jurisdiction."
      />
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : data.rules.length === 0 ? (
        <SellerEmptyState
          icon={ReceiptText}
          title="No sales-tax rules yet"
          description="No tax rules are configured for this marketplace yet, so no sales tax is being calculated from a rule set. Configured rules will appear here the moment they exist."
        />
      ) : (
        <SellerTable
          columns={[
            { key: "jurisdiction", label: "Jurisdiction", render: (r) => field(r, "jurisdiction") || "—" },
            { key: "state_code", label: "State", render: (r) => field(r, "state_code") || "—" },
            { key: "tax_type", label: "Type", render: (r) => (field(r, "tax_type") || "—").replace(/_/g, " ") },
            { key: "classification", label: "Classification", render: (r) => (field(r, "classification") || "—").replace(/_/g, " ") },
            { key: "rate", label: "Rate", render: (r) => `${(Number(r.rate ?? 0) * 100).toFixed(2)}%` },
            { key: "is_active", label: "Status", render: (r) => <StatusPill status={r.is_active === false ? "inactive" : "active"} /> },
          ]}
          rows={data.rules}
          empty="No tax rules."
        />
      )}
    </div>
  )
}
