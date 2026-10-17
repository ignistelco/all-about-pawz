'use client'

// Spreadsheet upload — the canonical catalog import (§2.8). The CSV is
// parsed in the browser and previewed; EVERY column the seller's file
// carries is sent (nothing is discarded client-side) and the server
// translator (lib/sellers/catalog-import-spec) resolves aliases,
// rejects unknown columns, validates, and groups rows into products by
// parent_key. The flow is dry-run first: Validate runs the full
// server-side validation with zero writes and shows exactly what would
// be created/matched and which rows would fail; Import then writes the
// full chain (SPU → variants → SKUs → catalog items → prices → media →
// listing → inventory). Rejected rows are persisted server-side to
// seller_catalog_import_errors and stay visible under Catalog →
// Imports after the run.

import { useRef, useState } from "react"
import Link from "next/link"
import { ArrowLeft, CheckCircle2, Download, FileSpreadsheet, UploadCloud, Info, ShieldCheck } from "lucide-react"
import { sellerPost } from "@/components/pawz/seller/SellerData"
import { parseCsv } from "@/lib/sellers/bulk-csv"
import { IMPORT_COLUMNS, MAX_IMPORT_ROWS } from "@/lib/sellers/catalog-import-spec"

type Preview = {
  fileName: string
  headers: string[]
  rows: Record<string, string>[]
}

type RowErrorOut = { row: number; sku?: string | null; error: string }

type DryRunResult = {
  dryRun: true
  total: number
  validProducts: number
  validVariants: number
  newProducts: number
  matchedProducts: number
  errors: RowErrorOut[]
}

type ImportResult = {
  total: number
  success: number
  created: number
  createdVariants: number
  matched: { row: number; product_id: string; product_name: string; matched_by: string }[]
  errors: RowErrorOut[]
}

const GROUP_LABELS: Record<string, string> = {
  identity: "Identity & product",
  variant: "Variant axes",
  pricing: "Pricing (dollars)",
  inventory: "Inventory",
  media: "Media",
  content: "Content",
  pet: "Pet attributes (platform dictionary)",
  logistics: "Logistics",
}

export default function SpreadsheetUploadPage() {
  const inputRef = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dryRun, setDryRun] = useState<DryRunResult | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [busy, setBusy] = useState<"validate" | "import" | null>(null)
  const [showGuide, setShowGuide] = useState(false)

  const handleFile = async (file: File | undefined) => {
    setError(null)
    setPreview(null)
    setDryRun(null)
    setResult(null)
    if (!file) return
    if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") {
      setError("Please choose a .csv file.")
      return
    }
    try {
      const text = await file.text()
      const grid = parseCsv(text)
      if (grid.length < 2) {
        setError("The file needs a header row and at least one data row.")
        return
      }
      const headers = grid[0].map((h) => h.trim().toLowerCase())
      const rows = grid.slice(1).map((cells) => {
        const row: Record<string, string> = {}
        headers.forEach((h, i) => {
          row[h] = (cells[i] ?? "").trim()
        })
        return row
      })
      if (rows.length > MAX_IMPORT_ROWS) {
        setError(`This file has ${rows.length} rows; imports are limited to ${MAX_IMPORT_ROWS} rows per run.`)
        return
      }
      setPreview({ fileName: file.name, headers, rows })
    } catch {
      setError("Could not read the file.")
    }
  }

  const post = async (isDryRun: boolean) => {
    if (!preview) return null
    return sellerPost("/api/seller/imports", {
      filename: preview.fileName,
      headers: preview.headers,
      rows: preview.rows,
      dryRun: isDryRun,
    })
  }

  const runValidate = async () => {
    setBusy("validate")
    setError(null)
    try {
      const res = (await post(true)) as DryRunResult
      setDryRun(res)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Validation failed")
    } finally {
      setBusy(null)
    }
  }

  const runImport = async () => {
    setBusy("import")
    setError(null)
    try {
      const res = (await post(false)) as ImportResult
      setResult(res)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Import failed")
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        href="/seller/catalog/listings/new"
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to creation methods
      </Link>
      <div>
        <h2 className="text-lg font-semibold">Add Listings — Spreadsheet Upload</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          One row per variant; rows sharing a <span className="font-mono text-xs">parent_key</span> become one
          product with a variant picker. Prices are dollars. Start from the template, or bring your own file
          with the canonical columns — unknown columns are rejected, never silently dropped.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a
            href="/api/seller/imports/template"
            className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted"
          >
            <Download className="h-4 w-4" /> Download the template
          </a>
          <button
            type="button"
            onClick={() => setShowGuide((s) => !s)}
            className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm font-medium hover:bg-muted"
          >
            {showGuide ? "Hide the column guide" : "Column guide"}
          </button>
        </div>
      </div>

      {showGuide && (
        <div className="space-y-4 rounded-xl border bg-card p-5">
          {(Object.keys(GROUP_LABELS) as (keyof typeof GROUP_LABELS)[]).map((g) => (
            <div key={g}>
              <h3 className="text-sm font-semibold">{GROUP_LABELS[g]}</h3>
              <ul className="mt-1.5 space-y-1">
                {IMPORT_COLUMNS.filter((c) => c.group === g).map((c) => (
                  <li key={c.name} className="text-sm text-muted-foreground">
                    <span className="font-mono text-xs text-foreground">{c.name}</span>
                    {(c.requiredColumn || c.requiredValue) && (
                      <span className="ml-1.5 rounded bg-amber-100 px-1 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-950 dark:text-amber-200">
                        required
                      </span>
                    )}{" "}
                    — {c.help}
                    {c.aliases.length > 0 && (
                      <span className="block pl-2 text-xs">Also accepted: {c.aliases.join(", ")}</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => e.key === "Enter" && inputRef.current?.click()}
        className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed bg-card px-6 py-12 text-center transition hover:border-primary"
      >
        <UploadCloud className="h-10 w-10 text-muted-foreground" />
        <p className="mt-3 text-sm font-medium">Click to choose a CSV file</p>
        <p className="mt-1 text-xs text-muted-foreground">Only .csv files are accepted · up to {MAX_IMPORT_ROWS} rows per run</p>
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
            {preview.rows.length} data row{preview.rows.length === 1 ? "" : "s"} detected — all columns are
            sent for validation, nothing is trimmed in the browser.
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

          {dryRun && (
            <div className="mt-4 rounded-lg bg-muted/60 p-4 text-sm">
              <p className="flex items-center gap-1.5 font-medium">
                <ShieldCheck className="h-4 w-4 text-emerald-600" /> Validation (dry run — nothing was written)
              </p>
              <p className="mt-1.5 text-muted-foreground">
                {dryRun.validProducts} product{dryRun.validProducts === 1 ? "" : "s"} / {dryRun.validVariants}{" "}
                variant{dryRun.validVariants === 1 ? "" : "s"} ready — {dryRun.newProducts} new,{" "}
                {dryRun.matchedProducts} matching existing catalog products.{" "}
                {dryRun.errors.length > 0
                  ? `${dryRun.errors.length} row${dryRun.errors.length === 1 ? "" : "s"} will be rejected:`
                  : "No row errors."}
              </p>
              {dryRun.errors.length > 0 && (
                <ul className="mt-2 max-h-56 space-y-1 overflow-auto text-red-700 dark:text-red-300">
                  {dryRun.errors.map((e, i) => (
                    <li key={i}>
                      Row {e.row}{e.sku ? ` (${e.sku})` : ""}: {e.error}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={runValidate}
              disabled={busy !== null}
              className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"
            >
              {busy === "validate" ? "Validating…" : "Validate (dry run)"}
            </button>
            <button
              type="button"
              onClick={runImport}
              disabled={busy !== null || !dryRun}
              title={!dryRun ? "Validate first — the import button unlocks after a dry run" : undefined}
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {busy === "import" ? "Importing…" : `Import ${preview.rows.length} rows`}
            </button>
          </div>
          {!dryRun && (
            <p className="mt-2 text-right text-xs text-muted-foreground">
              The import button unlocks after a validation dry run, so you see every rejection before anything is written.
            </p>
          )}
        </div>
      )}

      {result && (
        <div className="rounded-xl border bg-card p-5">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            <h3 className="font-semibold">Import complete</h3>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            {result.success} of {result.total} rows imported — {result.created} new product
            {result.created === 1 ? "" : "s"} ({result.createdVariants} variants) created with their full
            catalog chain, the rest attached to existing products. Approved sellers' products are live in the
            shop immediately. The run — including every rejected row — is recorded under Catalog → Imports.
          </p>
          {result.matched.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
              {result.matched.map((m, i) => (
                <li key={i}>
                  Row {m.row}: matched the existing product “{m.product_name}” — your offer was
                  attached to it; no duplicate listing was created.
                </li>
              ))}
            </ul>
          )}
          {result.errors.length > 0 && (
            <ul className="mt-3 max-h-56 space-y-1 overflow-auto text-sm text-red-700 dark:text-red-300">
              {result.errors.map((e, i) => (
                <li key={i}>
                  Row {e.row}{e.sku ? ` (${e.sku})` : ""}: {e.error}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4 flex gap-3">
            <Link href="/seller/catalog/listings" className="text-sm font-medium text-primary hover:underline">
              Review your listings
            </Link>
            <Link href="/seller/catalog/imports" className="text-sm font-medium text-primary hover:underline">
              Import history &amp; row errors
            </Link>
          </div>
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
