'use client'

import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { ReceiptText, FileCheck, Download } from "lucide-react"

const DOCS = [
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
  return (
    <div>
      <SellerPageHeader
        title="Tax Documents"
        description="Forms related to your seller earnings and tax identity."
      />
      <div className="space-y-6">
        {DOCS.map((doc) => (
          <section key={doc.id} id={doc.id} className="rounded-xl border bg-card">
            <div className="flex items-center justify-between border-b px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted">
                  <doc.icon className="h-5 w-5 text-muted-foreground" />
                </div>
                <h2 className="font-semibold">{doc.name}</h2>
              </div>
              <span
                className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium text-muted-foreground opacity-60"
                title="No tax documents available yet"
              >
                <Download className="h-4 w-4" /> Download
              </span>
            </div>
            <div className="px-6 py-8 text-center">
              <p className="text-sm text-muted-foreground">No {doc.name} documents yet.</p>
              <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">{doc.desc}</p>
            </div>
          </section>
        ))}
      </div>
      <p className="mt-6 text-sm text-muted-foreground">
        Tax documents are generated at the end of each tax year once the tax-document tables are
        wired up. Consult a tax professional for advice about your specific situation.
      </p>
    </div>
  )
}
