import Link from "next/link"
import { Upload, Plus } from "lucide-react"

export default function CatalogImportsPage() {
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

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/50 text-left">
              <th className="px-4 py-3 font-medium text-muted-foreground">Import</th>
              <th className="px-4 py-3 font-medium text-muted-foreground">Source</th>
              <th className="px-4 py-3 font-medium text-muted-foreground">Started</th>
              <th className="px-4 py-3 font-medium text-muted-foreground">Status</th>
              <th className="px-4 py-3 font-medium text-muted-foreground">Rows</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td colSpan={5} className="px-4 py-12 text-center">
                <Upload className="mx-auto h-8 w-8 text-muted-foreground/50" />
                <p className="mt-3 font-medium">No imports yet</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  The catalog_imports table isn&rsquo;t connected yet — import runs will
                  appear here once it&rsquo;s wired up.
                </p>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}
