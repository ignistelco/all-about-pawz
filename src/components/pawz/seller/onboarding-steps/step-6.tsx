'use client'

// Step 6 — Upload item spreadsheet (Tree A). The real bulk import:
// the CSV is parsed in the browser and posted to /api/seller/imports,
// which records the run (seller_catalog_imports) and creates each
// valid item in review. Importing is capability-gated — the API
// refuses sellers without the bulk-import grant, and says so here.

import { useRef, useState } from "react"
import { Loader2, Upload } from "lucide-react"
import { OnboardingShell } from "@/components/pawz/seller/OnboardingWizard"
import { sellerPost } from "@/components/pawz/seller/SellerData"
import { parseCsv as parseCsvGrid } from "@/lib/sellers/bulk-csv"

interface ImportResult {
  importId: string
  total: number
  success: number
  created: number
  matched: { row: number; product_id: string; product_name: string; matched_by: string }[]
  errors: { row: number; error: string }[]
}

function parseCsv(text: string): Record<string, string>[] {
  // The shared RFC 4180 parser (lib/sellers/bulk-csv) — quoted fields,
  // embedded commas/quotes/newlines — so a product name or description
  // containing a comma imports as one field, not several broken ones.
  // (The naive split(",") this replaced corrupted exactly those rows.)
  const grid = parseCsvGrid(text)
  if (grid.length < 2) return []
  const headers = grid[0].map((h) => h.trim().toLowerCase())
  return grid.slice(1).map((cells) => {
    const row: Record<string, string> = {}
    headers.forEach((h, i) => {
      row[h] = (cells[i] ?? "").trim()
    })
    return row
  })
}

export default function Step6Page() {
  const fileRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  const runImport = async () => {
    const file = fileRef.current?.files?.[0]
    if (!file) {
      setError("Choose a CSV file first.")
      return
    }
    setImporting(true)
    setError(null)
    setResult(null)
    try {
      const rows = parseCsv(await file.text())
      if (rows.length === 0) throw new Error("No data rows found — the file needs a header row and at least one item.")
      const out = (await sellerPost("/api/seller/imports", { filename: file.name, source: "onboarding", rows })) as ImportResult
      setResult(out)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed")
    } finally {
      setImporting(false)
    }
  }

  return (
    <OnboardingShell
      step={6}
      title="First listing"
      description="Your first listing, two ways: add one product, or bring your catalog in one spreadsheet. Each valid item is created in review; the import and its results are recorded on your account."
      submitLabel="Continue"
    >
      <div className="space-y-4">
        <div className="rounded-md border p-4">
          <p className="text-sm font-semibold">One product at a time</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Prefer to start with a single product? The listing builder walks one product through
            title, price, photos, and shipping — it lands in review like an import.
          </p>
          <a
            href="/seller/catalog/listings/new/single"
            className="mt-3 inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted"
          >
            Add a single listing
          </a>
        </div>
        <div className="rounded-md border p-4">
          <p className="text-sm font-semibold">Spreadsheet format</p>
          <p className="mt-1 text-xs text-muted-foreground">
            CSV with a header row: <span className="font-mono">name, price, sku, brand, description</span>.
            Name and price are required per row; up to 200 rows per import.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label className="cursor-pointer rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted">
              Choose CSV
              <input
                ref={fileRef}
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(e) => setFileName(e.target.files?.[0]?.name || null)}
              />
            </label>
            {fileName && <span className="text-sm text-muted-foreground">{fileName}</span>}
            <button
              type="button"
              onClick={runImport}
              disabled={importing}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
            >
              {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              Run import
            </button>
          </div>
          {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
          {result && (
            <div className="mt-3 rounded-md bg-muted/50 p-3 text-sm">
              <p className="font-medium">
                Import recorded: {result.success} of {result.total} items imported
                {result.errors.length > 0 ? `, ${result.errors.length} failed` : ""}.
              </p>
              {result.matched.length > 0 && (
                <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                  {result.matched.slice(0, 5).map((m, i) => (
                    <li key={i}>
                      Row {m.row}: matched the existing product “{m.product_name}” — your offer was
                      attached to it for review; no duplicate listing was created.
                    </li>
                  ))}
                </ul>
              )}
              {result.errors.length > 0 && (
                <ul className="mt-1 list-disc pl-5 text-muted-foreground">
                  {result.errors.slice(0, 5).map((e, i) => (
                    <li key={i}>Row {e.row}: {e.error}</li>
                  ))}
                </ul>
              )}
              <p className="mt-1 text-muted-foreground">Items land in review — find them under Products.</p>
            </div>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          No spreadsheet? Continue — you can add products one at a time from the catalog, and return to
          bulk import any time under Catalog → Imports.
        </p>
      </div>
    </OnboardingShell>
  )
}
