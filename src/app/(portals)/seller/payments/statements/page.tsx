'use client'

// Statements — the seller's periodic statements (seller_statements):
// gross sales, fees, and net per period, with the statement document
// link when the platform has issued one.

import { FileText } from "lucide-react"
import { SellerPageHeader, SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  StatusPill,
  fmtDate,
  fmtDollars,
  field,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface PaymentsData {
  statements: Record<string, unknown>[]
}

export default function StatementsPage() {
  const { data, loading, error } = useSellerApi<PaymentsData>("/api/seller/payments")

  if (loading) return <SellerLoading label="Loading statements…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  return (
    <div>
      <SellerPageHeader
        title="Statements"
        description="Periodic statements summarizing your sales, fees, and payouts."
      />
      <SellerTable
        rows={data.statements}
        empty={
          <div className="rounded-xl border bg-card p-6">
            <SellerEmptyState
              icon={FileText}
              title="No statements yet"
              description="Statements are issued per period once you have settled sales. Each statement will show gross sales, fees deducted, and your net."
            />
          </div>
        }
        columns={[
          {
            header: "Period",
            cell: (s) => (
              <span className="font-medium">
                {fmtDate(s.period_start)} – {fmtDate(s.period_end)}
              </span>
            ),
          },
          { header: "Gross", cell: (s) => fmtDollars(s.gross) },
          { header: "Fees", cell: (s) => fmtDollars(s.fees) },
          { header: "Net", cell: (s) => <span className="font-medium">{fmtDollars(s.net)}</span> },
          { header: "Status", cell: (s) => <StatusPill value={s.status} /> },
          {
            header: "Document",
            cell: (s) =>
              s.statement_url ? (
                <a
                  href={String(s.statement_url)}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-primary hover:underline"
                >
                  Download
                </a>
              ) : (
                <span className="text-muted-foreground">{field(s, "statement_url")}</span>
              ),
          },
        ]}
      />
    </div>
  )
}
