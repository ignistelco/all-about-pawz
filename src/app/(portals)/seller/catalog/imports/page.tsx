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

interface ImportRowError {
  id: string
  import_id: string
  row_number: number | null
  sku: string | null
  error_message: string | null
  created_at: string
}

interface ImportsData {
  imports: Record<string, unknown>[]
  errors?: ImportRowError[]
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

      {!loading && !error && data && (data.errors?.length ?? 0) > 0 && (
        <div className="rounded-xl border bg-card">
          <div className="border-b px-4 py-3">
            <h3 className="font-semibold">Rejected rows</h3>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Every row an import refused, with the reason — fix the row in your file and re-import;
              SKUs that already imported update in place.
            </p>
          </div>
          <ul className="max-h-96 divide-y overflow-auto">
            {data.errors!.map((e) => {
              const imp = data.imports.find((i) => String(i.id) === e.import_id)
              return (
                <li key={e.id} className="px-4 py-2.5 text-sm">
                  <span className="font-medium">
                    {imp ? String(imp.filename ?? "import") : "Import"} · Row {e.row_number ?? "—"}
                    {e.sku ? ` · ${e.sku}` : ""}
                  </span>
                  <span className="block text-red-700 dark:text-red-300">{e.error_message}</span>
                  <span className="block text-xs text-muted-foreground">{fmtDate(e.created_at)}</span>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}
