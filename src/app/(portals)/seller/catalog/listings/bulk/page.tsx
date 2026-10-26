'use client'

// §2.2 Bulk CSV — the listings Excel area. Export is a real server
// download of the seller's own seller_listings rows
// (GET /api/seller/listings/bulk); import uploads the edited file back
// to the same endpoint, which validates every row and applies each
// valid row in its own transaction, returning a row-numbered report of
// every rejected row. This page never builds a CSV in the browser and
// never pretends an unvalidated row was applied.

import { useRef, useState } from "react"
import Link from "next/link"
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  UploadCloud,
  XCircle,
} from "lucide-react"

type ImportResult = {
  importId: string
  total: number
  updated: { row: number; listing_id: string; title: string }[]
  errors: { row: number; errors: string[] }[]
}

const COLUMNS = [
  "listing_id",
  "product_id",
  "sku",
  "title",
  "description",
  "brand",
  "gtin",
  "price",
  "stock",
  "status",
]

export default function ListingsBulkPage() {
  const inputRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [csvText, setCsvText] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [importing, setImporting] = useState(false)

  const handleFile = async (file: File | undefined) => {
    setError(null)
    setResult(null)
    setFileName(null)
    setCsvText(null)
    if (!file) return
    if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") {
      setError("Please choose a .csv file.")
      return
    }
    try {
      const text = await file.text()
      if (!text.trim()) {
        setError("That file is empty.")
        return
      }
      setFileName(file.name)
      setCsvText(text)
    } catch {
      setError("Could not read the file.")
    }
  }

  const runImport = async () => {
    if (!csvText) return
    setImporting(true)
    setError(null)
    try {
      const res = await fetch("/api/seller/listings/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv: csvText, filename: fileName || "listings-bulk.csv" }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Import failed")
        return
      }
      setResult(data as ImportResult)
    } catch {
      setError("Import failed — check your connection and try again.")
    } finally {
      setImporting(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Link
        href="/seller/catalog/listings"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to listings
      </Link>

      <div>
        <h2 className="text-lg font-semibold">Bulk CSV — export &amp; import</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Download your listings as a spreadsheet file, edit prices, stock, state, or copy,
          then upload the file back. Import updates the listings you already have — to create
          brand-new listings, use{" "}
          <Link href="/seller/catalog/listings/new/spreadsheet" className="font-medium text-primary hover:underline">
            spreadsheet upload
          </Link>
          .
        </p>
      </div>

      <div className="rounded-xl border bg-card p-5">
        <div className="flex items-center gap-2">
          <Download className="h-5 w-5 text-primary" />
          <h3 className="font-semibold">Export your listings</h3>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          One row per listing, generated from your live listing records. If you have no
          listings yet, the file contains just the header row — that header is the import
          template.
        </p>
        <a
          href="/api/seller/listings/bulk"
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          <Download className="h-4 w-4" /> Download listings CSV
        </a>
        <div className="mt-4">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Columns</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {COLUMNS.map((c) => (
              <span key={c} className="rounded-lg bg-muted px-2 py-1 font-mono text-xs">{c}</span>
            ))}
          </div>
        </div>
      </div>

      <div className="rounded-xl border bg-card p-5">
        <div className="flex items-center gap-2">
          <UploadCloud className="h-5 w-5 text-primary" />
          <h3 className="font-semibold">Import an edited file</h3>
        </div>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Each row names one of your listings by <span className="font-mono text-xs">listing_id</span> or <span className="font-mono text-xs">sku</span>.</li>
          <li>Every row is checked before it applies: title required, price above zero, stock a whole number, status one of active / pending_review / inactive / draft, and no prohibited ad copy.</li>
          <li>Each valid row applies on its own — a row that fails any check is rejected whole and reported below by row number; nothing is silently dropped or half-applied.</li>
          <li>Up to 500 rows per file. Changing a brand runs the same brand-authorization check as the listing editor.</li>
        </ul>

        <div
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => e.key === "Enter" && inputRef.current?.click()}
          className="mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-8 text-center transition hover:border-primary"
        >
          <FileSpreadsheet className="h-8 w-8 text-muted-foreground" />
          <p className="mt-2 text-sm font-medium">{fileName || "Click to choose a CSV file"}</p>
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => handleFile(e.target.files?.[0])}
          />
        </div>

        {error && (
          <div className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-200">{error}</div>
        )}

        {csvText && !result && (
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={runImport}
              disabled={importing}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {importing ? "Importing…" : "Validate & import"}
            </button>
          </div>
        )}

        {result && (
          <div className="mt-4 space-y-3">
            <div className="flex items-center gap-2">
              {result.errors.length === 0 ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              ) : (
                <XCircle className="h-5 w-5 text-amber-600" />
              )}
              <p className="text-sm font-medium">
                {result.updated.length} of {result.total} rows applied
                {result.errors.length > 0 && ` · ${result.errors.length} rejected`}
              </p>
            </div>
            {result.updated.length > 0 && (
              <ul className="space-y-1 text-sm text-muted-foreground">
                {result.updated.map((u) => (
                  <li key={u.row}>Row {u.row}: updated “{u.title}”</li>
                ))}
              </ul>
            )}
            {result.errors.length > 0 && (
              <ul className="space-y-1 text-sm text-red-700 dark:text-red-300">
                {result.errors.map((e) => (
                  <li key={e.row}>Row {e.row}: {e.errors.join("; ")}</li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted-foreground">
              This run is recorded under Catalog → Imports.{" "}
              <Link href="/seller/catalog/listings" className="font-medium text-primary hover:underline">
                Review your listings
              </Link>
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
