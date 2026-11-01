'use client'

// Bundles — bundle management over the seller's grouping record
// (seller_variant_groups; a bundle is a group designated as one, its
// membership in the group's attributes). Create, edit, and delete write
// through /api/seller/catalog/bundles, which verifies every member is
// the seller's own product or listing server-side. The page this
// replaces could only display a group some other process had flagged
// as a bundle in raw attributes — nothing could create one, so it was
// a permanent empty state.

import { useState } from "react"
import { Boxes, Pencil, Plus, Trash2, X } from "lucide-react"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"
import {
  SellerLoading,
  SellerLoadError,
  SellerTable,
  fmtDate,
  fmtDollars,
  field,
  sellerPost,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface BundleMember {
  kind: "item" | "listing"
  id: string
  quantity: number
  name?: string | null
}
interface Bundle {
  id: string
  name: string
  price: number | null
  members: BundleMember[]
  created_at?: string
  updated_at?: string
}
interface BundlesData {
  bundles: Bundle[]
}
interface ProductsData {
  products: Record<string, unknown>[]
}
interface CatalogData {
  listings: Record<string, unknown>[]
}

interface MemberDraft {
  kind: "item" | "listing"
  id: string
  quantity: number
}

export default function CatalogBundlesPage() {
  const { data, loading, error, reload } = useSellerApi<BundlesData>("/api/seller/catalog/bundles")
  const { data: productsData } = useSellerApi<ProductsData>("/api/seller/products")
  const { data: catalogData } = useSellerApi<CatalogData>("/api/seller/catalog")

  const [editing, setEditing] = useState<Bundle | null>(null)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState("")
  const [price, setPrice] = useState("")
  const [members, setMembers] = useState<MemberDraft[]>([])
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  if (loading) return <SellerLoading label="Loading bundles…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const bundles = Array.isArray(data.bundles) ? data.bundles : []
  const products = Array.isArray(productsData?.products) ? productsData.products : []
  const listings = Array.isArray(catalogData?.listings) ? catalogData.listings : []
  const formOpen = creating || editing !== null

  const openCreate = () => {
    setCreating(true)
    setEditing(null)
    setName("")
    setPrice("")
    setMembers([])
    setFormError(null)
  }
  const openEdit = (b: Bundle) => {
    setEditing(b)
    setCreating(false)
    setName(b.name)
    setPrice(b.price !== null && b.price !== undefined ? String(b.price) : "")
    setMembers(b.members.map((m) => ({ kind: m.kind, id: m.id, quantity: m.quantity })))
    setFormError(null)
  }
  const closeForm = () => {
    setCreating(false)
    setEditing(null)
    setFormError(null)
  }

  const save = async () => {
    setSaving(true)
    setFormError(null)
    try {
      const payload = {
        name: name.trim(),
        members,
        price: price.trim() === "" ? null : Number(price),
      }
      if (editing) {
        const r = await fetch("/api/seller/catalog/bundles", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: editing.id, ...payload }),
        })
        const d = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`)
      } else {
        await sellerPost("/api/seller/catalog/bundles", payload)
      }
      closeForm()
      reload()
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Failed to save bundle")
    } finally {
      setSaving(false)
    }
  }

  const remove = async (b: Bundle) => {
    if (!window.confirm(`Delete the bundle "${b.name}"? This removes the bundle grouping only — the products themselves are untouched.`)) return
    try {
      const r = await fetch("/api/seller/catalog/bundles", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: b.id }),
      })
      const d = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(d.error || `Request failed (${r.status})`)
      reload()
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Failed to delete bundle")
    }
  }

  const memberOptions = (kind: "item" | "listing") =>
    kind === "item"
      ? products.map((p) => ({ id: String(p.id), label: field(p, "name") }))
      : listings.map((l) => ({ id: String(l.id), label: field(l, "title") }))

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          Sell two or more of your products together as one bundle.
        </p>
        {!formOpen && (
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="h-4 w-4" /> New bundle
          </button>
        )}
      </div>

      {formError && !formOpen && (
        <p className="rounded-lg bg-destructive/10 px-4 py-2 text-sm text-destructive">{formError}</p>
      )}

      {formOpen && (
        <div className="rounded-xl border bg-card p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-semibold">{editing ? "Edit bundle" : "New bundle"}</h3>
            <button onClick={closeForm} className="text-muted-foreground hover:text-foreground" aria-label="Close">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Bundle name</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
                placeholder="e.g. New Puppy Starter Kit"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium">Bundle price (optional)</span>
              <input
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                inputMode="decimal"
                className="w-full rounded-lg border bg-background px-3 py-2 text-sm"
                placeholder="Combined price in dollars"
              />
            </label>
          </div>

          <div className="mt-5">
            <span className="mb-2 block text-sm font-medium">Contents</span>
            {members.length === 0 && (
              <p className="text-sm text-muted-foreground">No products added yet — a bundle needs at least two.</p>
            )}
            <div className="space-y-2">
              {members.map((m, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2">
                  <select
                    value={m.kind}
                    onChange={(e) =>
                      setMembers((prev) =>
                        prev.map((x, xi) => (xi === i ? { ...x, kind: e.target.value as MemberDraft["kind"], id: "" } : x)),
                      )
                    }
                    className="rounded-lg border bg-background px-2 py-2 text-sm"
                  >
                    <option value="item">Product</option>
                    <option value="listing">Listing</option>
                  </select>
                  <select
                    value={m.id}
                    onChange={(e) =>
                      setMembers((prev) => prev.map((x, xi) => (xi === i ? { ...x, id: e.target.value } : x)))
                    }
                    className="min-w-56 flex-1 rounded-lg border bg-background px-2 py-2 text-sm"
                  >
                    <option value="">Select…</option>
                    {memberOptions(m.kind).map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={m.quantity}
                    onChange={(e) =>
                      setMembers((prev) =>
                        prev.map((x, xi) => (xi === i ? { ...x, quantity: Math.max(1, Number(e.target.value) || 1) } : x)),
                      )
                    }
                    className="w-20 rounded-lg border bg-background px-2 py-2 text-sm"
                    aria-label="Quantity"
                  />
                  <button
                    onClick={() => setMembers((prev) => prev.filter((_, xi) => xi !== i))}
                    className="text-muted-foreground hover:text-destructive"
                    aria-label="Remove member"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
            <button
              onClick={() => setMembers((prev) => [...prev, { kind: "item", id: "", quantity: 1 }])}
              className="mt-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
            >
              <Plus className="h-4 w-4" /> Add a product
            </button>
            {products.length === 0 && listings.length === 0 && (
              <p className="mt-2 text-sm text-muted-foreground">
                You have no products or listings yet — add products first, then build bundles from them.
              </p>
            )}
          </div>

          {formError && <p className="mt-4 rounded-lg bg-destructive/10 px-4 py-2 text-sm text-destructive">{formError}</p>}
          <div className="mt-5 flex gap-3">
            <button
              onClick={save}
              disabled={saving || !name.trim() || members.length < 2 || members.some((m) => !m.id)}
              className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {saving ? "Saving…" : editing ? "Save changes" : "Create bundle"}
            </button>
            <button onClick={closeForm} className="rounded-lg border px-4 py-2 text-sm hover:bg-muted">
              Cancel
            </button>
          </div>
        </div>
      )}

      {bundles.length === 0 && !formOpen ? (
        <SellerLeafEmpty
          icon={Boxes}
          title="No bundles yet"
          description="Bundles let you sell two or more products together at a combined price. Bundle groups you create will appear here."
        />
      ) : (
        bundles.length > 0 && (
          <SellerTable
            rows={bundles as unknown as Record<string, unknown>[]}
            empty={<></>}
            columns={[
              { header: "Bundle", cell: (b) => <span className="font-medium">{field(b, "name")}</span> },
              {
                header: "Contents",
                cell: (b) => {
                  const ms = (b as unknown as Bundle).members || []
                  return (
                    <span className="text-muted-foreground">
                      {ms.length === 0
                        ? "—"
                        : ms.map((m) => `${m.name || m.id}${m.quantity > 1 ? ` ×${m.quantity}` : ""}`).join(", ")}
                    </span>
                  )
                },
              },
              {
                header: "Price",
                cell: (b) => {
                  const p = (b as unknown as Bundle).price
                  return p === null || p === undefined ? "—" : fmtDollars(p)
                },
              },
              { header: "Updated", cell: (b) => fmtDate(b.updated_at || b.created_at) },
              {
                header: "",
                cell: (b) => (
                  <span className="flex gap-3">
                    <button
                      onClick={() => openEdit(b as unknown as Bundle)}
                      className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                    >
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </button>
                    <button
                      onClick={() => remove(b as unknown as Bundle)}
                      className="inline-flex items-center gap-1 text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete
                    </button>
                  </span>
                ),
              },
            ]}
          />
        )
      )}
    </div>
  )
}
