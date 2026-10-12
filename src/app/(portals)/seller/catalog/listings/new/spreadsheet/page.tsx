'use client'

import { useRef, useState } from "react"
import Link from "next/link"
import { ArrowLeft, FileSpreadsheet, UploadCloud, Info } from "lucide-react"

type Preview = {
  fileName: string
  rowCount: number
  headers: string[]
}

function parseCsv(text: string): Preview["headers"][] | null {
  // Minimal CSV parsing (no quoted-field escapes) — just a preview helper.
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0)
  if (lines.length === 0) return null
  return lines.map((l) => l.split(",").map((c) => c.trim()))
}

export default function SpreadsheetUploadPage() {
  const inputRef = useRef<HTMLInputElement>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [error, setError] = useState<string | null>(null)

  const handleFile = async (file: File | undefined) => {
    setError(null)
    setPreview(null)
    if (!file) return
    if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") {
      setError("Please choose a .csv file.")
      return
    }
    try {
      const text = await file.text()
      const rows = parseCsv(text)
      if (!rows || rows.length === 0) {
        setError("The file appears to be empty.")
        return
      }
      setPreview({
        fileName: file.name,
        rowCount: rows.length - 1,
        headers: rows[0],
      })
    } catch {
      setError("Could not read the file.")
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
          Upload a CSV file to create many listings at once. Expected columns: name, description, price, brand, sku.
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
        <p className="mt-1 text-xs text-muted-foreground">Only .csv files are accepted</p>
        <input
          ref={inputRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
      </div>

      {error && (
        <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>
      )}

      {preview && (
        <div className="rounded-xl border bg-card p-5">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-primary" />
            <h3 className="font-semibold">{preview.fileName}</h3>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            {preview.rowCount} data row{preview.rowCount === 1 ? "" : "s"} detected.
          </p>
          {preview.headers.length > 0 && (
            <div className="mt-3">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                Detected columns
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {preview.headers.map((h, i) => (
                  <span
                    key={i}
                    className="rounded-md bg-muted px-2 py-1 text-xs font-mono"
                  >
                    {h || "(empty)"}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="flex items-start gap-2 rounded-md bg-muted/60 px-3 py-2.5 text-xs text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          The bulk import backend isn&rsquo;t connected yet — your file is only previewed in your
          browser and nothing is uploaded or created. Use the single or express form to add
          listings.
        </p>
      </div>
    </div>
  )
}
