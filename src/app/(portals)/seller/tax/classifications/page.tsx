'use client'

// Tax classifications — the classification system applied to sales
// on this marketplace, from the tenant's live tax rules
// (acct_tax_rules carry classification + tax_code; their rate is a
// PERCENT, rendered as-is). Classifications are platform tax
// configuration: they decide how categories of goods and services
// are taxed in each jurisdiction. Below them: this seller's own
// tax-exemption certificates (seller_tax_exemptions) — sellers file
// here (POST /api/seller/tax), the platform's tax desk reviews, and
// the register below is the live record of both.

import { useState } from "react"
import { Tags } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import {
  SellerLoadError, SellerLoading, SellerTable, StatusPill, field, fmtDate, sellerPost, useSellerApi,
} from "@/components/pawz/seller/SellerData"

type TaxData = {
  rules: Record<string, unknown>[]
  exemptions: Record<string, unknown>[]
}

const EXEMPTION_TYPES = [
  { id: "resale", label: "Resale certificate" },
  { id: "nonprofit", label: "Nonprofit" },
  { id: "government", label: "Government" },
  { id: "tribal", label: "Tribal" },
  { id: "other", label: "Other" },
] as const

const inputCls =
  "w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:border-primary"

export default function TaxClassificationsPage() {
  const { data, loading, error, reload } = useSellerApi<TaxData>("/api/seller/tax")
  const [form, setForm] = useState({
    exemption_type: "resale",
    certificate_ref: "",
    jurisdiction: "",
    valid_from: "",
    valid_to: "",
    notes: "",
  })
  const [filing, setFiling] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const [filedNote, setFiledNote] = useState<string | null>(null)

  const file = async () => {
    setFiling(true)
    setFileError(null)
    setFiledNote(null)
    try {
      await sellerPost("/api/seller/tax", {
        action: "file_exemption",
        exemption_type: form.exemption_type,
        certificate_ref: form.certificate_ref,
        jurisdiction: form.jurisdiction || undefined,
        valid_from: form.valid_from || undefined,
        valid_to: form.valid_to || undefined,
        notes: form.notes || undefined,
      })
      setForm({ exemption_type: "resale", certificate_ref: "", jurisdiction: "", valid_from: "", valid_to: "", notes: "" })
      setFiledNote("Filed — your certificate is pending review by the platform's tax desk.")
      reload()
    } catch (err) {
      setFileError(err instanceof Error ? err.message : "Filing failed")
    } finally {
      setFiling(false)
    }
  }

  const byClass = new Map<string, Record<string, unknown>[]>()
  for (const r of data?.rules ?? []) {
    const key = field(r, "classification") || field(r, "tax_type") || "General"
    byClass.set(key, [...(byClass.get(key) ?? []), r])
  }

  return (
    <div className="space-y-6">
      <SellerPageHeader
        title="Tax classifications"
        description="How products and services are classified for tax on this marketplace."
      />
      {loading ? (
        <SellerLoading />
      ) : error || !data ? (
        <SellerLoadError message={error} />
      ) : data.rules.length === 0 ? (
        <SellerEmptyState
          icon={Tags}
          title="No tax classifications configured"
          description="The platform hasn't published tax rules for this marketplace yet. When rules are configured, each classification — and the rate it carries per jurisdiction — will be listed here."
        />
      ) : (
        [...byClass.entries()].map(([klass, rules]) => (
          <section key={klass} className="space-y-3">
            <h3 className="font-semibold capitalize">{klass.replace(/_/g, " ")}</h3>
            <SellerTable
              columns={[
                { key: "jurisdiction", label: "Jurisdiction", render: (r) => field(r, "jurisdiction") || "—" },
                { key: "tax_code", label: "Tax code", render: (r) => field(r, "tax_code") || "—" },
                { key: "rate", label: "Rate", render: (r) => `${Number(r.rate ?? 0).toFixed(2)}%` },
                { key: "auto_calc", label: "Calculation", render: (r) => (r.auto_calc ? "Automatic" : "Manual") },
              ]}
              rows={rules}
              empty="No rules in this classification."
            />
          </section>
        ))
      )}
      <p className="text-xs text-muted-foreground">
        Classifications are set by the platform&apos;s tax configuration and applied automatically at checkout.
        If a product of yours is classified wrong, contact support from the Help section with the listing and the correct classification.
      </p>

      <section className="space-y-3">
        <h3 className="font-semibold">Your tax exemptions</h3>
        {loading || error || !data ? null : data.exemptions.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No exemption certificates on file. If your business holds one, file it below — it takes
            effect once the platform&apos;s tax desk approves it.
          </p>
        ) : (
          <SellerTable
            columns={[
              { key: "exemption_type", label: "Type", render: (r) => (field(r, "exemption_type") || "—").replace(/_/g, " ") },
              { key: "certificate_ref", label: "Certificate", render: (r) => field(r, "certificate_ref") || "—" },
              { key: "jurisdiction", label: "Jurisdiction", render: (r) => field(r, "jurisdiction") || "—" },
              {
                key: "validity",
                label: "Validity",
                render: (r) => `${fmtDate(r.valid_from)} – ${r.valid_to ? fmtDate(r.valid_to) : "open"}`,
              },
              { key: "status", label: "Status", render: (r) => <StatusPill status={field(r, "status")} /> },
            ]}
            rows={data.exemptions}
            empty="No exemption certificates on file."
          />
        )}

        <div className="rounded-xl border bg-card p-5">
          <h4 className="font-medium">File an exemption certificate</h4>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Exemption type</span>
              <select
                value={form.exemption_type}
                onChange={(e) => setForm({ ...form, exemption_type: e.target.value })}
                className={inputCls}
              >
                {EXEMPTION_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Certificate reference *</span>
              <input
                value={form.certificate_ref}
                onChange={(e) => setForm({ ...form, certificate_ref: e.target.value })}
                placeholder="Certificate number or reference"
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Jurisdiction</span>
              <input
                value={form.jurisdiction}
                onChange={(e) => setForm({ ...form, jurisdiction: e.target.value })}
                placeholder="e.g. Tennessee"
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Notes</span>
              <input
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Valid from</span>
              <input
                type="date"
                value={form.valid_from}
                onChange={(e) => setForm({ ...form, valid_from: e.target.value })}
                className={inputCls}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Valid to</span>
              <input
                type="date"
                value={form.valid_to}
                onChange={(e) => setForm({ ...form, valid_to: e.target.value })}
                className={inputCls}
              />
            </label>
          </div>
          {fileError && <p className="mt-3 text-sm text-destructive">{fileError}</p>}
          {filedNote && <p className="mt-3 text-sm text-emerald-600">{filedNote}</p>}
          <button
            type="button"
            onClick={file}
            disabled={filing || !form.certificate_ref.trim()}
            className="mt-4 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50"
          >
            {filing ? "Filing…" : "File certificate"}
          </button>
        </div>
      </section>
    </div>
  )
}
