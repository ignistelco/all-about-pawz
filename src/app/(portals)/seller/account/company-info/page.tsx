"use client"

// Company Info — the seller's legal entity record. Legal name saves to
// the sellers row (PATCH /api/seller/account). The business address and
// tax ID live with the verification record: saving them files an updated
// verification submission (POST /api/seller/onboarding, tax-identity /
// business-verification steps) because changing either one is exactly
// what the platform re-verifies — and only the tax ID's last four are
// ever stored.

import { useEffect, useState } from "react"
import { CheckCircle2, Info } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { sellerPost } from "@/components/pawz/seller/SellerData"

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

interface AccountData {
  seller: { legal_name?: string | null; tax_id_last4?: string | null }
}

interface OnboardingData {
  state: { step: string; status: string; data: Record<string, unknown> }[]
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

  useEffect(() => {
    let cancelled = false
    Promise.all([
      fetch("/api/seller/account", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/seller/onboarding", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([acct, onb]: [AccountData | null, OnboardingData | null]) => {
        if (cancelled) return
        if (acct?.seller) {
          setLegalName(acct.seller.legal_name ?? "")
          setTaxOnFile(acct.seller.tax_id_last4 ?? null)
        }
        const biz = (onb?.state || []).find((s) => s.step === "business-verification")
        if (biz?.data) {
          setAddress(String(biz.data.address ?? ""))
          setCity(String(biz.data.city ?? ""))
          setState(String(biz.data.state ?? ""))
          setZip(String(biz.data.zip ?? ""))
          if (!acct?.seller?.legal_name && biz.data.legalName) {
            setLegalName(String(biz.data.legalName))
          }
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setNotice(null)
    try {
      const r = await fetch("/api/seller/account", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ legal_name: legalName }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || "Save failed")

      // Address changes re-file the business verification record.
      await sellerPost("/api/seller/onboarding", {
        step: "business-verification",
        status: "completed",
        data: { legalName, address, city, state, zip, documents: [] },
      })
      // A newly entered tax ID re-files the tax verification (last4 only).
      if (taxId.trim()) {
        await sellerPost("/api/seller/onboarding", {
          step: "tax-identity",
          status: "completed",
          data: { legalName, tax_id_last4: taxId.replace(/\D/g, "").slice(-4) },
        })
        setTaxOnFile(taxId.replace(/\D/g, "").slice(-4))
        setTaxId("")
      }
      setNotice({
        kind: "ok",
        text: "Company info saved. Address and tax changes were filed as updated verification submissions for the review team.",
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
      <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border bg-card p-6">
        <Field id="legal-name" label="Legal name" value={legalName} onChange={setLegalName} required placeholder="Acme Pet Supply LLC" />
        <div>
          <Field id="tax-id" label="Tax ID (EIN)" value={taxId} onChange={setTaxId} placeholder="XX-XXXXXXX" />
          <p className="mt-1 text-xs text-muted-foreground">
            {taxOnFile
              ? `On file: ••••${taxOnFile}. Enter a new ID only to replace it — only the last four digits are stored.`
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
    </div>
  )
}
