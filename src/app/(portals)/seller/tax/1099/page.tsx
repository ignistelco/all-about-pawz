'use client'

// 1099 & tax documents — every tax document the platform has issued
// to this seller (seller_tax_documents): 1099s at year end, plus any
// other filing documents, each with its download when published.

import { Download, FileText } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, StatusPill, field, useSellerApi,
} from "@/components/pawz/seller/SellerData"

type TaxData = { documents: Record<string, unknown>[] }

export default function TaxDocumentsPage() {
  const { data, loading, error } = useSellerApi<TaxData>("/api/seller/tax")

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="1099 & tax documents"
        description="Year-end forms and tax documents issued to your business."
      />
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : data.documents.length === 0 ? (
        <SellerEmptyState
          icon={FileText}
          title="No tax documents issued yet"
          description="Your 1099 and other tax documents will appear here when the platform issues them — 1099s are published after each tax year closes, once your payouts cross the reporting threshold."
        />
      ) : (
        <SellerTable
          columns={[
            { key: "doc_type", label: "Document", render: (r) => (field(r, "doc_type") || "Document").replace(/_/g, " ") },
            { key: "tax_year", label: "Tax year", render: (r) => (r.tax_year ? String(r.tax_year) : "—") },
            { key: "status", label: "Status", render: (r) => <StatusPill status={field(r, "status")} /> },
            {
              key: "document_url",
              label: "",
              render: (r) => {
                // A 1099-K's stored document_url points at the ADMIN
                // form view — a portal a seller session cannot open.
                // The seller's copy is the in-portal document page,
                // served from the same generation record.
                if ((field(r, "doc_type") || "").toUpperCase() === "1099-K") {
                  return (
                    <a
                      href={`/seller/tax/1099/${String(r.id)}`}
                      className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted"
                    >
                      <Download className="h-3 w-3" /> View form
                    </a>
                  )
                }
                return field(r, "document_url") ? (
                  <a
                    href={field(r, "document_url")}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs font-medium hover:bg-muted"
                  >
                    <Download className="h-3 w-3" /> Download
                  </a>
                ) : (
                  "—"
                )
              },
            },
          ]}
          rows={data.documents}
          empty="No tax documents issued yet."
        />
      )}
    </div>
  )
}
