'use client'

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { ArrowLeft, Loader2 } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"

type TaxonomyNode = { id: string; name: string; path: string | null; depth: number }

export default function SingleListingPage() {
  const router = useRouter()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState({
    name: "",
    description: "",
    price: "",
    brand: "",
    sku: "",
  })
  // Shop category: the listing is filed under a published taxonomy
  // node (metadata.taxonomy_node_ids) — the predicate the /shop
  // category grids scope by. Without a category the product renders
  // on the seller's own shop page but in NO shop category, so the
  // field is required here.
  const [categories, setCategories] = useState<TaxonomyNode[]>([])
  const [categoryId, setCategoryId] = useState("")

  useEffect(() => {
    fetch("/api/seller/taxonomy", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.nodes)) setCategories(d.nodes)
      })
      .catch(() => {})
  }, [])

  // Prefill from Match Catalog (?name=&brand=) when the seller picked an
  // existing platform product to base their listing on.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const name = q.get("name") || ""
    const brand = q.get("brand") || ""
    if (name || brand) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setForm((f) => ({ ...f, name: name || f.name, brand: brand || f.brand }))
    }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const res = await fetch("/api/seller/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          price_cents: Math.round(parseFloat(form.price || "0") * 100),
          taxonomy_node_ids: categoryId ? [categoryId] : [],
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
    <div className="mx-auto max-w-2xl">
      <Link
        href="/seller/catalog/listings/new"
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to creation methods
      </Link>
      <SellerPageHeader
        title="Add Listing — Single"
        description="Create one listing. It publishes immediately — your seller approval is the only gate, there is no review queue."
      />

      <form onSubmit={handleSubmit} className="space-y-6 rounded-xl border bg-card p-6">
        {error && (
          <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div>
        )}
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
          <label className="mb-1.5 block text-sm font-medium">Description</label>
          <textarea
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            rows={4}
            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            placeholder="Describe your product..."
          />
        </div>
        <div className="grid grid-cols-2 gap-4">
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
            <label className="mb-1.5 block text-sm font-medium">Brand</label>
            <input
              value={form.brand}
              onChange={(e) => setForm({ ...form, brand: e.target.value })}
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              placeholder="Brand name"
            />
          </div>
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-medium">SKU</label>
          <input
            value={form.sku}
            onChange={(e) => setForm({ ...form, sku: e.target.value })}
            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            placeholder="Unique SKU"
          />
        </div>
        <div>
          <label className="mb-1.5 block text-sm font-medium">Shop category *</label>
          <select
            required
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
          >
            <option value="" disabled>
              Choose where this product appears in the shop…
            </option>
            {categories.map((n) => (
              <option key={n.id} value={n.id}>
                {(n.path || n.name).replace(/^\/shop\//, "").split("/").join(" › ")}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-muted-foreground">
            The category decides which shop pages list this product. It also shows on your
            seller page either way.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="w-full rounded-md bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          {saving ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : "Create Listing"}
        </button>
      </form>
    </div>
  )
}
