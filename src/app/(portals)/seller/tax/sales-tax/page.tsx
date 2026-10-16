'use client'

// Sales tax — the rates actually applied to this seller's sales,
// from the tenant's live acct_tax_rules, plus the platform's
// remittance filings per jurisdiction (seller_tax_remittance_filings
// — a tenant-level record: the platform files, sellers read).
// acct_tax_rules.rate is a PERCENT (the live Tennessee state rule
// reads 7.000 = 7%); the previous version rendered rate × 100 and
// showed 700%.

import { ReceiptText } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, StatusPill, field, fmtDate, fmtDollars, useSellerApi,
} from "@/components/pawz/seller/SellerData"

type TaxData = {
  rules: Record<string, unknown>[]
  filings: Record<string, unknown>[]
}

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
            { key: "rate", label: "Rate", render: (r) => `${Number(r.rate ?? 0).toFixed(2)}%` },
            { key: "is_active", label: "Status", render: (r) => <StatusPill status={r.is_active === false ? "inactive" : "active"} /> },
          ]}
          rows={data.rules}
          empty="No tax rules."
        />
      )}

      <section className="space-y-3">
        <h3 className="font-semibold">Remittance filings</h3>
        <p className="text-sm text-muted-foreground">
          Sales tax the platform collected and remitted per jurisdiction and period. Filings are
          made by the platform for the whole marketplace — this is the filing record behind the
          rates above.
        </p>
        {loading || error || !data ? null : data.filings.length === 0 ? (
          <p className="text-sm text-muted-foreground">No remittance filings recorded yet.</p>
        ) : (
          <SellerTable
            columns={[
              { key: "jurisdiction", label: "Jurisdiction", render: (r) => field(r, "jurisdiction") || "—" },
              {
                key: "period",
                label: "Period",
                render: (r) => `${fmtDate(r.period_start)} – ${fmtDate(r.period_end)}`,
              },
              { key: "tax_collected", label: "Collected", render: (r) => fmtDollars(r.tax_collected) },
              { key: "amount_remitted", label: "Remitted", render: (r) => fmtDollars(r.amount_remitted) },
              { key: "filed_at", label: "Filed", render: (r) => fmtDate(r.filed_at) },
              { key: "status", label: "Status", render: (r) => <StatusPill status={field(r, "status")} /> },
            ]}
            rows={data.filings}
            empty="No remittance filings recorded yet."
          />
        )}
      </section>
    </div>
  )
}
