"use client"

// Company Info — the seller's legal entity record (§12.2). Reads and
// writes through GET/PATCH /api/seller/account/company: legal name and
// tax ID last-four live on the sellers row; the business address is
// merged into the canonical step-4 onboarding record (sellers has no
// address column) WITHOUT filing a verification packet or touching
// onboarding step status. A tax ID change — and only that — files one
// tax re-verification task for the review desk. Only the tax ID's
// last four are ever stored.

import { useEffect, useState } from "react"
import { CheckCircle2, Info } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerLoadError } from "@/components/pawz/seller/SellerData"

function Field({
  id,
  label,
  value,
  onChange,
  placeholder,
  required,
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  required?: boolean
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        required={required}
        className="w-full rounded-md border bg-background px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
      />
    </div>
  )
}

interface CompanyData {
  legal_name?: string | null
  tax_id_last4?: string | null
  address?: string
  city?: string
  state?: string
  zip?: string
  business_address?: string
}

export default function CompanyInfoPage() {
  const [legalName, setLegalName] = useState("")
  const [taxId, setTaxId] = useState("")
  const [taxOnFile, setTaxOnFile] = useState<string | null>(null)
  const [address, setAddress] = useState("")
  const [city, setCity] = useState("")
  const [state, setState] = useState("")
  const [zip, setZip] = useState("")
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch("/api/seller/account/company", { cache: "no-store" })
      .then((r) => {
        if (!r.ok) throw new Error(`Company info failed to load (${r.status})`)
        return r.json()
      })
      .then((d: CompanyData | null) => {
        if (cancelled || !d) return
        setLegalName(d.legal_name ?? "")
        setTaxOnFile(d.tax_id_last4 ?? null)
        // Parts win; a lone composed business_address (written by the
        // wizard's single-line field) shows in the street line.
        setAddress(d.address || d.business_address || "")
        setCity(d.city ?? "")
        setState(d.state ?? "")
        setZip(d.zip ?? "")
      })
      .catch(() => {
        // A failed read must never look like an empty record: the form
        // is replaced by an error state below, so a save can't blank
        // details that are actually on file. (Census fix, 2026-10-23.)
        if (!cancelled) setLoadFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setNotice(null)
    try {
      const r = await fetch("/api/seller/account/company", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          legal_name: legalName,
          address,
          city,
          state,
          zip,
          ...(taxId.trim() ? { tax_id: taxId } : {}),
        }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "Save failed")
      if (taxId.trim()) {
        setTaxOnFile(taxId.replace(/\D/g, "").slice(-4))
        setTaxId("")
      }
      setNotice({
        kind: "ok",
        text: d.tax_reverification_filed
          ? "Company info saved. Your tax ID changed, so a re-verification was filed for the review team."
          : "Company info saved to your seller record and onboarding file.",
      })
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Save failed" })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <SellerPageHeader
        title="Company Info"
        description="Legal entity details used for tax documents and payouts."
      />
      {notice && (
        <div
          className={`mb-4 flex items-start gap-2 rounded-md border p-3 text-sm ${
            notice.kind === "ok"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
              : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
          }`}
        >
          {notice.kind === "ok" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <Info className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}
      {loadFailed ? (
        <SellerLoadError message="Your saved company details couldn't be loaded, so the form is hidden rather than risk overwriting them. Reload the page to try again." />
      ) : (
      <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border bg-card p-6">
        <Field id="legal-name" label="Legal name" value={legalName} onChange={setLegalName} required placeholder="Acme Pet Supply LLC" />
        <div>
          <Field id="tax-id" label="Tax ID (EIN)" value={taxId} onChange={setTaxId} placeholder="XX-XXXXXXX" />
          <p className="mt-1 text-xs text-muted-foreground">
            {taxOnFile
              ? `On file: ••••${taxOnFile}. Enter a new ID only to replace it — only the last four digits are stored, and a change is filed for re-verification.`
              : "Only the last four digits are stored on your seller record."}
          </p>
        </div>
        <Field id="address" label="Business address" value={address} onChange={setAddress} required placeholder="123 Main St" />
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="city" label="City" value={city} onChange={setCity} required placeholder="Austin" />
          <Field id="state" label="State" value={state} onChange={setState} required placeholder="TX" />
          <Field id="zip" label="ZIP" value={zip} onChange={setZip} required placeholder="78701" />
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save company info"}
          </button>
        </div>
      </form>
      )}
    </div>
  )
}
