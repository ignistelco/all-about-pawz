'use client'

// Spreadsheet upload — REAL bulk import. The CSV is parsed in the
// browser, previewed, and on Import the rows POST to
// /api/seller/imports, which enforces the seller's bulk-import grant
// server-side, records the run in seller_catalog_imports, and creates
// each listing (seller-attributed, pending review) with per-row error
// reporting. Nothing is preview-only anymore.

import { useRef, useState } from "react"
import Link from "next/link"
import { ArrowLeft, CheckCircle2, FileSpreadsheet, UploadCloud, Info } from "lucide-react"
import { sellerPost } from "@/components/pawz/seller/SellerData"
import { parseCsv } from "@/lib/sellers/bulk-csv"

type Preview = {
  fileName: string
  headers: string[]
  rows: Record<string, string>[]
}

type ImportResult = {
  total: number
  success: number
  created: number
  matched: { row: number; product_id: string; product_name: string; matched_by: string }[]
  errors: { row: number; error: string }[]
}

function parseSpreadsheet(text: string): string[][] | null {
  // The shared RFC 4180 parser (lib/sellers/bulk-csv) — quoted fields,
  // embedded commas/quotes/newlines — so a description containing a
  // comma imports as one field, not three broken ones.
  const grid = parseCsv(text)
  return grid.length === 0 ? null : grid
}

export default function SpreadsheetUploadPage() {
  const inputRef = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [importing, setImporting] = useState(false)

  const handleFile = async (file: File | undefined) => {
    setError(null)
    setPreview(null)
    setResult(null)
    if (!file) return
    if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") {
      setError("Please choose a .csv file.")
      return
    }
    try {
      const text = await file.text()
      const parsed = parseSpreadsheet(text)
      if (!parsed || parsed.length < 2) {
        setError("The file needs a header row and at least one data row.")
        return
      }
      const headers = parsed[0].map((h) => h.toLowerCase())
      const rows = parsed.slice(1).map((cells) => {
        const row: Record<string, string> = {}
        headers.forEach((h, i) => {
          row[h] = cells[i] ?? ""
        })
        return row
      })
      setPreview({ fileName: file.name, headers: parsed[0], rows })
    } catch {
      setError("Could not read the file.")
    }
  }

  const runImport = async () => {
    if (!preview) return
    setImporting(true)
    setError(null)
    try {
      const rows = preview.rows.map((r) => ({
        name: r.name || r.title || "",
        description: r.description || "",
        price: Number(r.price) || 0,
        brand: r.brand || "",
        sku: r.sku || "",
        gtin: r.gtin || r.upc || "",
        stock: Number(r.stock) || 0,
      }))
      const res = (await sellerPost("/api/seller/imports", {
        filename: preview.fileName,
        rows,
      })) as ImportResult
      setResult(res)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed")
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        href="/seller/catalog/listings/new"
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to creation methods
      </Link>
      <div>
        <h2 className="text-lg font-semibold">Add Listing — Spreadsheet Upload</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Upload a CSV file to create many listings at once. Expected columns: name, description, price, brand, sku (gtin and stock are also read when present).
          Imported listings enter the catalog pending review, exactly like single submissions.
        </p>
      </div>

      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => e.key === "Enter" && inputRef.current?.click()}
        className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed bg-card px-6 py-12 text-center transition hover:border-primary"
      >
        <UploadCloud className="h-10 w-10 text-muted-foreground" />
        <p className="mt-3 text-sm font-medium">Click to choose a CSV file</p>
        <p className="mt-1 text-xs text-muted-foreground">Only .csv files are accepted · up to 200 rows per file</p>
        <input
          ref={inputRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
      </div>

      {error && <div className="rounded-md bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-200">{error}</div>}

      {preview && !result && (
        <div className="rounded-xl border bg-card p-5">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-primary" />
            <h3 className="font-semibold">{preview.fileName}</h3>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            {preview.rows.length} data row{preview.rows.length === 1 ? "" : "s"} detected.
          </p>
          {preview.headers.length > 0 && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Detected columns
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {preview.headers.map((h, i) => (
                  <span key={i} className="rounded-md bg-muted px-2 py-1 font-mono text-xs">
                    {h || "(empty)"}
                  </span>
                ))}
              </div>
            </div>
          )}
          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={runImport}
              disabled={importing}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {importing ? "Importing…" : `Import ${preview.rows.length} listings`}
            </button>
          </div>
        </div>
      )}

      {result && (
        <div className="rounded-xl border bg-card p-5">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            <h3 className="font-semibold">Import complete</h3>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            {result.success} of {result.total} listings imported and submitted for review. The run is
            recorded under Catalog → Imports.
          </p>
          {result.matched.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
              {result.matched.map((m, i) => (
                <li key={i}>
                  Row {m.row}: matched the existing product “{m.product_name}” — your offer was
                  attached to it for review; no duplicate listing was created.
                </li>
              ))}
            </ul>
          )}
          {result.errors.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm text-red-700 dark:text-red-300">
              {result.errors.map((e, i) => (
                <li key={i}>
                  Row {e.row}: {e.error}
                </li>
              ))}
            </ul>
          )}
          <Link
            href="/seller/catalog/listings"
            className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
          >
            Review your listings
          </Link>
        </div>
      )}

      <div className="flex items-start gap-2 rounded-md bg-muted/60 px-3 py-2.5 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          Bulk import requires the bulk-import grant on your seller account. If it isn&apos;t
          enabled, the import is refused and nothing is created — ask the platform team through
          Seller Support to enable it.
        </p>
      </div>
    </div>
  )
}
