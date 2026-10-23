'use client'

import { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { ArrowLeft, Loader2, Zap } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import CategoryPicker from "@/components/pawz/seller/CategoryPicker"

export default function ExpressListingPage() {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [form, setForm] = useState({ name: "", price: "" })

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!categoryId) {
      setError("Choose a category — the product appears in the public shop under the category you pick.")
      return
    }
    setSaving(true)
    setError(null)
    try {
      const res = await fetch("/api/seller/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          price_cents: Math.round(parseFloat(form.price || "0") * 100),
          taxonomy_node_ids: [categoryId],
        }),
      })
      const d = await res.json()
      if (d.error) throw new Error(d.error)
      router.push("/seller/catalog/listings")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to create listing")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-xl">
      <Link
        href="/seller/catalog/listings/new"
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to creation methods
      </Link>
      <SellerPageHeader
        title="Add Listing — Express"
        description="Quick-add a product with a name, price, and category. You can add the full details later from the listing editor."
      />

      <form onSubmit={handleSubmit} className="space-y-6 rounded-xl border bg-card p-6">
        {error && (
          <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>
        )}
        <div className="flex items-center gap-2 rounded-md bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
          <Zap className="h-4 w-4 text-primary" />
          Only name, price, and category are required — description, brand, and SKU can be added later.
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-medium">Product name *</label>
          <input
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            placeholder="e.g. Organic Chicken Dog Treats"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-medium">Price ($) *</label>
          <input
            required
            type="number"
            step="0.01"
            min="0"
            value={form.price}
            onChange={(e) => setForm({ ...form, price: e.target.value })}
            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            placeholder="0.00"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-medium">Category *</label>
          <CategoryPicker value={categoryId} onChange={(id) => setCategoryId(id)} />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-md bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {saving ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : "Quick-Add Listing"}
        </button>
      </form>
    </div>
  )
}
