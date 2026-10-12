"use client"

import { useState } from "react"
import { Info } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"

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

export default function CompanyInfoPage() {
  const [legalName, setLegalName] = useState("")
  const [taxId, setTaxId] = useState("")
  const [address, setAddress] = useState("")
  const [city, setCity] = useState("")
  const [state, setState] = useState("")
  const [zip, setZip] = useState("")
  const [notice, setNotice] = useState<string | null>(null)

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setNotice("Company info saving isn't wired to an API yet. Your entries are kept on this page only.")
  }

  return (
    <div className="mx-auto max-w-2xl">
      <SellerPageHeader
        title="Company Info"
        description="Legal entity details used for tax documents and payouts."
      />
      {notice && (
        <div className="mb-4 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}
      <form onSubmit={handleSubmit} className="space-y-4 rounded-xl border bg-card p-6">
        <Field id="legal-name" label="Legal name" value={legalName} onChange={setLegalName} required placeholder="Acme Pet Supply LLC" />
        <Field id="tax-id" label="Tax ID (EIN)" value={taxId} onChange={setTaxId} placeholder="XX-XXXXXXX" />
        <Field id="address" label="Business address" value={address} onChange={setAddress} required placeholder="123 Main St" />
        <div className="grid gap-4 sm:grid-cols-3">
          <Field id="city" label="City" value={city} onChange={setCity} required placeholder="Austin" />
          <Field id="state" label="State" value={state} onChange={setState} required placeholder="TX" />
          <Field id="zip" label="ZIP" value={zip} onChange={setZip} required placeholder="78701" />
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            Save company info
          </button>
        </div>
      </form>
    </div>
  )
}
