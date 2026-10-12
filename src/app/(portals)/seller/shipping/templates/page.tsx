'use client'

import { useState } from "react"
import { Loader2, Plus, Package, X } from "lucide-react"
import { SellerEmptyState, SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { useShippingData, field } from "../_components/useShippingData"

export default function ShippingTemplatesPage() {
  const { data, loading, error, reload } = useShippingData()
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState("")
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
        body: JSON.stringify({ kind: "template", name: name.trim() }),
      })
      const d = await r.json()
      if (d.error) throw new Error(d.error)
      setNotice("Template saved.")
      setAdding(false)
      setName("")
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
          description={
            data.tables.shipping_templates
              ? "Create a template to reuse shipping rates and services across your listings."
              : "The shipping_templates table isn't wired yet, so templates can't be listed or saved. Once it's connected, you'll manage your rate presets here."
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.templates.map((t: any, i: number) => (
            <div key={i} className="rounded-xl border bg-card p-5">
              <p className="font-medium">{field(t, "name", "title")}</p>
              <p className="mt-1 text-sm capitalize text-muted-foreground">
                {field(t, "service", "carrier").replace(/_/g, " ")}
              </p>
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
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Template name</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Standard USPS Ground"
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </label>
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
