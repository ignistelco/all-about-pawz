'use client'

// Imports — the seller's real import history (seller_catalog_imports):
// every spreadsheet and supplier run with its row counts and outcome.

import Link from "next/link"
import { Upload, Plus } from "lucide-react"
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

export default function CatalogImportsPage() {
  const { data, loading, error } = useSellerApi<ImportsData>("/api/seller/imports")

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Imports</h2>
          <p className="text-sm text-muted-foreground">
            History of spreadsheet and supplier imports into your catalog.
          </p>
        </div>
        <Link
          href="/seller/catalog/listings/new/spreadsheet"
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          <Plus className="h-4 w-4" /> New import
        </Link>
      </div>

      {loading ? (
        <SellerLoading label="Loading import history…" />
      ) : error || !data ? (
        <SellerLoadError error={error || "Failed to load"} />
      ) : (
        <SellerTable
          rows={data.imports}
          empty={
            <div className="rounded-xl border bg-card px-4 py-12 text-center">
              <Upload className="mx-auto h-8 w-8 text-muted-foreground/50" />
              <p className="mt-3 font-medium">No imports yet</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Import runs will appear here with their row counts and outcomes. Bulk import is
                available when the bulk-import grant is enabled on your account.
              </p>
            </div>
          }
          columns={[
            { header: "Import", cell: (r) => <span className="font-medium">{field(r, "filename")}</span> },
            { header: "Source", cell: (r) => <span className="capitalize">{field(r, "source")}</span> },
            { header: "Started", cell: (r) => fmtDate(r.created_at) },
            { header: "Status", cell: (r) => <StatusPill value={r.status} /> },
            {
              header: "Rows",
              cell: (r) =>
                `${String(r.success_rows ?? 0)} of ${String(r.total_rows ?? 0)} imported${
                  Number(r.error_count ?? 0) > 0 ? ` · ${String(r.error_count)} errors` : ""
                }`,
            },
          ]}
        />
      )}
    </div>
  )
}
