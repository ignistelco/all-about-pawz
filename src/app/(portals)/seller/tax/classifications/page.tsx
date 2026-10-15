'use client'

// Tax classifications — the classification system applied to sales
// on this marketplace, from the tenant's live tax rules
// (acct_tax_rules carry classification + tax_code). Classifications
// are platform tax configuration: they decide how categories of
// goods and services are taxed in each jurisdiction.

import { Tags } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, field, useSellerApi,
} from "@/components/pawz/seller/SellerData"

type TaxData = { rules: Record<string, unknown>[] }

export default function TaxClassificationsPage() {
  const { data, loading, error } = useSellerApi<TaxData>("/api/seller/tax")

  const byClass = new Map<string, Record<string, unknown>[]>()
  for (const r of data?.rules ?? []) {
    const key = field(r, "classification") || field(r, "tax_type") || "General"
    byClass.set(key, [...(byClass.get(key) ?? []), r])
  }

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Tax classifications"
        description="How products and services are classified for tax on this marketplace."
      />
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : data.rules.length === 0 ? (
        <SellerEmptyState
          icon={Tags}
          title="No tax classifications configured"
          description="The platform hasn't published tax rules for this marketplace yet. When rules are configured, each classification — and the rate it carries per jurisdiction — will be listed here."
        />
      ) : (
        [...byClass.entries()].map(([klass, rules]) => (
          <section key={klass} className="space-y-3">
            <h3 className="font-semibold capitalize">{klass.replace(/_/g, " ")}</h3>
            <SellerTable
              columns={[
                { key: "jurisdiction", label: "Jurisdiction", render: (r) => field(r, "jurisdiction") || "—" },
                { key: "tax_code", label: "Tax code", render: (r) => field(r, "tax_code") || "—" },
                { key: "rate", label: "Rate", render: (r) => `${(Number(r.rate ?? 0) * 100).toFixed(2)}%` },
                { key: "auto_calc", label: "Calculation", render: (r) => (r.auto_calc ? "Automatic" : "Manual") },
              ]}
              rows={rules}
              empty="No rules in this classification."
            />
          </section>
        ))
      )}
      <p className="text-xs text-muted-foreground">
        Classifications are set by the platform's tax configuration and applied automatically at checkout.
        If a product of yours is classified wrong, contact support from the Help section with the listing and the correct classification.
      </p>
    </div>
  )
}
