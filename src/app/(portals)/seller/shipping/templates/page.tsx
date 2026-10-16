'use client'

import { useState } from "react"
import { Loader2, Plus, Package, X } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useShippingData, field } from "../_components/useShippingData"

export default function ShippingTemplatesPage() {
  const { data, loading, error, reload } = useShippingData()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState("")
  const [carrier, setCarrier] = useState("")
  const [serviceLevel, setServiceLevel] = useState("")
  const [rateType, setRateType] = useState("flat")
  const [baseRate, setBaseRate] = useState("")
  const [freeOver, setFreeOver] = useState("")
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const save = async () => {
    if (!name.trim()) return
    setSaving(true)
    setNotice(null)
    try {
      const r = await fetch("/api/seller/shipping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "template",
          name: name.trim(),
          carrier: carrier.trim() || undefined,
          service_level: serviceLevel.trim() || undefined,
          rate_type: rateType || undefined,
          base_rate: baseRate.trim() === "" ? undefined : Number(baseRate),
          free_over: freeOver.trim() === "" ? undefined : Number(freeOver),
        }),
      })
      const d = await r.json()
      if (d.error) throw new Error(d.error)
      setNotice("Template saved.")
      setAdding(false)
      setName("")
      setCarrier("")
      setServiceLevel("")
      setRateType("flat")
      setBaseRate("")
      setFreeOver("")
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Failed to save template")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <SellerPageHeader
        title="Shipping templates"
        description="Reusable rate and service presets applied to your listings."
      />
      {notice && <p className="mb-4 rounded-md bg-muted px-4 py-2 text-sm">{notice}</p>}

      <div className="mb-4">
        <button
          onClick={() => setAdding(true)}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          <Plus className="h-4 w-4" /> New template
        </button>
      </div>

      {loading ? (
        <div className="flex min-h-[300px] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : error || !data ? (
        <p className="text-sm text-destructive">Couldn't load templates: {error}</p>
      ) : data.templates.length === 0 ? (
        <SellerEmptyState
          icon={Package}
          title="No shipping templates"
          description="Create a template to reuse shipping rates and services across your listings."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.templates.map((t: any, i: number) => (
            <div key={i} className="rounded-xl border bg-card p-5">
              <p className="font-medium">{field(t, "name", "title")}</p>
              <p className="mt-1 text-sm capitalize text-muted-foreground">
                {field(t, "service", "carrier").replace(/_/g, " ")}
              </p>
              {(t.base_rate != null || t.free_over != null || t.rate_type) && (
                <p className="mt-1 text-sm text-muted-foreground">
                  {t.rate_type ? `${String(t.rate_type).replace(/_/g, " ")}` : ""}
                  {t.base_rate != null ? ` · $${Number(t.base_rate).toFixed(2)}` : ""}
                  {t.free_over != null ? ` · free over $${Number(t.free_over).toFixed(2)}` : ""}
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      {adding && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-xl bg-card p-6 shadow-lg">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-semibold">New shipping template</h2>
              <button onClick={() => setAdding(false)} aria-label="Close">
                <X className="h-5 w-5 text-muted-foreground" />
              </button>
            </div>
            <div className="space-y-3">
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Template name</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Standard USPS Ground"
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Carrier</span>
                <input
                  value={carrier}
                  onChange={(e) => setCarrier(e.target.value)}
                  placeholder="e.g. USPS"
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Service level</span>
                <input
                  value={serviceLevel}
                  onChange={(e) => setServiceLevel(e.target.value)}
                  placeholder="e.g. Ground Advantage"
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm font-medium">Rate type</span>
                <select
                  value={rateType}
                  onChange={(e) => setRateType(e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                >
                  <option value="flat">Flat rate</option>
                  <option value="calculated">Calculated at checkout</option>
                  <option value="free">Free shipping</option>
                </select>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="mb-1 block text-sm font-medium">Base rate ($)</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={baseRate}
                    onChange={(e) => setBaseRate(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-sm font-medium">Free over ($)</span>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={freeOver}
                    onChange={(e) => setFreeOver(e.target.value)}
                    placeholder="Optional"
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  />
                </label>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setAdding(false)}
                className="rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted"
              >
                Cancel
              </button>
              <button
                onClick={save}
                disabled={saving || !name.trim()}
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save template
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
