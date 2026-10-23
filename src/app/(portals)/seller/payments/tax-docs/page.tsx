'use client'

// Tax Documents — the tax documents the platform has issued to this
// seller (seller_tax_documents, data-graph E3): 1099-K and related
// forms per tax year, with their document links and status. The two
// explainer cards from the original design stay — they describe the
// forms; the issued documents themselves render from the table.

import { ReceiptText, FileCheck, FileText } from "lucide-react"
import { SellerPageHeader, SellerEmptyState } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  StatusPill,
  field,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface PaymentsData {
  taxDocuments: Record<string, unknown>[]
}

const FORM_INFO = [
  {
    id: "1099-k",
    icon: ReceiptText,
    name: "1099-K",
    desc: "Reports your gross payment transactions for the tax year. Issued when your sales meet the IRS reporting threshold.",
  },
  {
    id: "w9",
    icon: FileCheck,
    name: "W-9",
    desc: "Your taxpayer identification information on file, used to issue tax forms and verify your identity for payouts.",
  },
]

export default function TaxDocsPage() {
  const { data, loading, error } = useSellerApi<PaymentsData>("/api/seller/payments")

  if (loading) return <SellerLoading label="Loading tax documents…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Tax Documents"
        description="Tax forms issued to your seller account by the platform."
      />

      <SellerTable
        rows={data.taxDocuments}
        empty={
          <div className="rounded-xl border bg-card p-6">
            <SellerEmptyState
              icon={FileText}
              title="No tax documents issued yet"
              description="When the platform issues a tax document for your account (for example a 1099-K for a tax year), it will appear here with a download link."
            />
          </div>
        }
        columns={[
          { header: "Document", cell: (d) => <span className="font-medium uppercase">{field(d, "doc_type")}</span> },
          { header: "Tax year", cell: (d) => field(d, "tax_year") },
          { header: "Status", cell: (d) => <StatusPill value={d.status} /> },
          {
            header: "File",
            cell: (d) =>
              // A 1099-K's stored document_url points at the ADMIN form
              // view, which a seller session cannot open — the seller's
              // copy is the in-portal document page (same record).
              String(d.doc_type || "").toUpperCase() === "1099-K" ? (
                <a
                  href={`/seller/tax/1099/${String(d.id)}`}
                  className="font-medium text-primary hover:underline"
                >
                  View form
                </a>
              ) : d.document_url ? (
                // Uploaded documents (the W-9) carry a private storage
                // path, not a public link — the seller's copy is served
                // by the tax document route, which signs it on request.
                <a
                  href={`/api/seller/tax/document?id=${String(d.id)}&download=1`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-medium text-primary hover:underline"
                >
                  Download
                </a>
              ) : (
                "—"
              ),
          },
        ]}
      />

      <div className="grid gap-3 sm:grid-cols-2">
        {FORM_INFO.map((f) => (
          <div key={f.id} className="rounded-xl border bg-card p-5">
            <div className="flex items-center gap-2 font-medium">
              <f.icon className="h-4 w-4 text-muted-foreground" /> {f.name}
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{f.desc}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
