'use client'

// Supplier Import — supplier-fed import runs recorded against this
// seller (seller_catalog_imports with a supplier source). Connected
// supplier feeds (for example the platform's dropship feeds) write
// these runs; this page lists them truthfully and says what happens
// when no supplier feed is connected to the account.

import Link from "next/link"
import { ArrowLeft, Truck } from "lucide-react"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  StatusPill,
  fmtDate,
  field,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface ImportsData {
  imports: Record<string, unknown>[]
}

export default function SupplierImportPage() {
  const { data, loading, error } = useSellerApi<ImportsData>("/api/seller/imports")

  return (
    <div className="mx-auto max-w-2xl">
      <Link
        href="/seller/catalog/listings/new"
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to creation methods
      </Link>
      <div className="mb-6">
        <h2 className="text-lg font-semibold">Add Listing — Supplier Import</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Import products directly from a connected supplier&apos;s catalog.
        </p>
      </div>

      {loading ? (
        <SellerLoading label="Loading supplier imports…" />
      ) : error || !data ? (
        <SellerLoadError error={error || "Failed to load"} />
      ) : (
        (() => {
          const supplierRuns = data.imports.filter(
            (r) => String(r.source || "").toLowerCase() !== "spreadsheet",
          )
          if (supplierRuns.length === 0) {
            return (
              <SellerLeafEmpty
                icon={Truck}
                title="No supplier imports yet"
                description="No supplier feed has imported products into your catalog. When a connected supplier feed runs for your account, its imports will be recorded here with row counts and outcomes. Use the single or express form to create listings in the meantime."
              />
            )
          }
          return (
            <SellerTable
              rows={supplierRuns}
              empty={<></>}
              columns={[
                { header: "Import", cell: (r) => <span className="font-medium">{field(r, "filename")}</span> },
                { header: "Source", cell: (r) => <span className="capitalize">{field(r, "source")}</span> },
                { header: "Status", cell: (r) => <StatusPill value={r.status} /> },
                {
                  header: "Rows",
                  cell: (r) => `${String(r.success_rows ?? 0)} of ${String(r.total_rows ?? 0)}`,
                },
                { header: "Ran", cell: (r) => fmtDate(r.created_at) },
              ]}
            />
          )
        })()
      )}
    </div>
  )
}
