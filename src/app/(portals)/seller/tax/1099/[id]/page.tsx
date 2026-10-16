'use client'

// One issued tax document, seller side (H.7) — for a 1099-K, the form
// itself: the figures the platform's generation run computed from the
// seller's recorded orders (seller_1099k_generations), served by
// /api/seller/tax/document scoped to the signed-in seller. (The
// register row's stored document_url points at the admin portal's
// form view, which a seller session cannot open — this page is the
// seller's retrieval path.) Print renders the form for save-as-PDF.

import { use } from "react"
import Link from "next/link"
import { ArrowLeft, Printer } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, StatusPill, fmtDateTime, fmtDollars, useSellerApi,
} from "@/components/pawz/seller/SellerData"

type DocData = {
  document: Record<string, unknown>
  generation: Record<string, unknown> | null
  seller: { display_name: string | null; legal_name: string | null; tax_id_last4: string | null }
}

export default function TaxDocumentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params)
  const { data, loading, error } = useSellerApi<DocData>(`/api/seller/tax/document?id=${id}`)

  if (loading) return <SellerLoading label="Loading document…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const doc = data.document
  const gen = data.generation
  const is1099K = String(doc.doc_type || "").toUpperCase() === "1099-K"
  const sellerName = data.seller.display_name || data.seller.legal_name || "Your business"

  const Row = ({ label, value }: { label: string; value: React.ReactNode }) => (
    <div className="flex items-baseline justify-between gap-6 border-b py-3 last:border-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{value}</span>
    </div>
  )

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title={is1099K ? `Form 1099-K — ${doc.tax_year ?? ""}` : `${String(doc.doc_type || "Tax document").replace(/_/g, " ")} — ${doc.tax_year ?? ""}`}
        description="The tax document the platform issued to your seller account."
      />
      <div className="flex flex-wrap gap-2 print:hidden">
        <Link
          href="/seller/tax/1099"
          className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted"
        >
          <ArrowLeft className="h-4 w-4" /> All documents
        </Link>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          <Printer className="h-4 w-4" /> Print / save as PDF
        </button>
      </div>

      <div className="max-w-2xl rounded-xl border bg-card p-6">
        <Row label="Recipient" value={sellerName} />
        <Row
          label="Taxpayer ID on file"
          value={data.seller.tax_id_last4 ? `•••• ${data.seller.tax_id_last4} (last four only)` : "Not on file"}
        />
        <Row label="Document" value={String(doc.doc_type || "—")} />
        <Row label="Tax year" value={doc.tax_year ? String(doc.tax_year) : "—"} />
        <Row label="Status" value={<StatusPill value={doc.status} />} />
        {gen ? (
          <>
            <Row label="Gross payment transactions" value={fmtDollars(gen.gross_amount)} />
            <Row label="Transactions" value={Number(gen.transaction_count ?? 0).toLocaleString()} />
            <Row label="Computation basis" value={String(gen.basis || "—")} />
            <Row
              label="IRS filing status"
              value={String(gen.filing_status || "not_filed").replace(/_/g, " ")}
            />
            <Row label="Generated" value={fmtDateTime(gen.generated_at)} />
          </>
        ) : is1099K ? (
          <p className="pt-3 text-sm text-muted-foreground">
            This 1099-K record has no in-platform generation behind it, so there are no form
            figures to show here. If the platform issued the form as a file, it is linked from
            the documents list; otherwise contact Seller Support for your copy.
          </p>
        ) : doc.document_url && String(doc.document_url).startsWith("http") ? (
          <Row
            label="File"
            value={
              <a href={String(doc.document_url)} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                Download
              </a>
            }
          />
        ) : null}
        {gen && (
          <p className="pt-4 text-xs text-muted-foreground">
            These figures are computed by the platform from your recorded orders for the tax
            year. The platform generates this form from recorded data; it does not transmit it
            to the IRS — the filing status above reflects exactly that.
          </p>
        )}
      </div>
    </div>
  )
}
