'use client'

import { useEffect, useState } from "react"
import { useParams, useRouter } from "next/navigation"
import Link from "next/link"
import { ArrowLeft, ImagePlus, Loader2, Package, Sparkles, Star, Trash2 } from "lucide-react"
import { SellerPageHeader } from "@/components/pawz/seller/SellerShared"
import { SellerSocialShare } from "@/components/pawz/seller/SellerSocialShare"

type MediaRow = {
  id: string
  media_type: string
  url: string
  alt_text: string | null
  sort_order: number
  is_primary: boolean
}

export default function ListingDetailPage() {
  const params = useParams()
  const router = useRouter()
  const id = params.id as string
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState({ name: "", description: "", price: "", brand: "", compareAt: "" })
  // Shop category (published taxonomy node): the predicate the /shop
  // category grids scope by. Prefilled from the item's stamped
  // metadata.taxonomy_node_ids; saving files (or re-files) it.
  const [categories, setCategories] = useState<
    { id: string; name: string; path: string | null; depth: number }[]
  >([])
  const [categoryId, setCategoryId] = useState("")
  const [shareMeta, setShareMeta] = useState<{ slug: string | null; imageUrl: string | null }>({
    slug: null,
    imageUrl: null,
  })
  const [media, setMedia] = useState<MediaRow[]>([])
  const [mediaUrl, setMediaUrl] = useState("")
  const [mediaBusy, setMediaBusy] = useState(false)
  const [mediaNotice, setMediaNotice] = useState<string | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [aiNotice, setAiNotice] = useState<string | null>(null)
  const [suggestion, setSuggestion] = useState<{ title: string; description: string } | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [isActive, setIsActive] = useState(true)
  const [statusBusy, setStatusBusy] = useState(false)
  const [statusNotice, setStatusNotice] = useState<string | null>(null)

  useEffect(() => {
    fetch(`/api/seller/products/${id}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (d.error) throw new Error(d.error)
        const p = d.product
        setForm({
          name: p.name || "",
          description: p.metadata?.description || "",
          price: p.price_cents ? (p.price_cents / 100).toFixed(2) : "",
          brand: p.metadata?.brand || "",
          compareAt: p.compare_at_cents ? (p.compare_at_cents / 100).toFixed(2) : "",
        })
        setMedia(Array.isArray(d.media) ? d.media : [])
        const stamped = Array.isArray(p.metadata?.taxonomy_node_ids)
          ? p.metadata.taxonomy_node_ids
          : []
        setCategoryId(typeof stamped[0] === "string" ? stamped[0] : "")
        setIsActive(p.active !== false)
        setShareMeta({
          slug: p.metadata?.slug || null,
          imageUrl: p.metadata?.image_url || p.metadata?.image || null,
        })
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false))
    fetch("/api/seller/taxonomy", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.nodes)) setCategories(d.nodes)
      })
      .catch(() => {})
  }, [id])

  const reloadMedia = async () => {
    const d = await fetch(`/api/seller/products/${id}`, { cache: "no-store" }).then((r) => r.json())
    if (!d.error) setMedia(Array.isArray(d.media) ? d.media : [])
  }

  const addMedia = async () => {
    if (!mediaUrl.trim()) return
    setMediaBusy(true)
    setMediaNotice(null)
    try {
      const res = await fetch("/api/seller/catalog/media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product_id: id, url: mediaUrl.trim(), media_type: "image" }),
      })
      const d = await res.json()
      if (!res.ok || d.error) throw new Error(d.error || "Failed to add media")
      setMediaUrl("")
      await reloadMedia()
    } catch (e) {
      setMediaNotice(e instanceof Error ? e.message : "Failed to add media")
    } finally {
      setMediaBusy(false)
    }
  }

  const mediaAction = async (method: "PATCH" | "DELETE", m: MediaRow, extra?: Record<string, unknown>) => {
    setMediaBusy(true)
    setMediaNotice(null)
    try {
      const res = await fetch("/api/seller/catalog/media", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: m.id, store: "commerce", ...extra }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok || d.error) throw new Error(d.error || "Media update failed")
      await reloadMedia()
    } catch (e) {
      setMediaNotice(e instanceof Error ? e.message : "Media update failed")
    } finally {
      setMediaBusy(false)
    }
  }

  // Gen-AI Listing Edit (§2.11): a real call to the app's AI Ops
  // gateway via /api/seller/catalog/gen-ai. The suggestion is only
  // ever a draft in this panel — it reaches the listing when the
  // seller applies it and saves the form above.
  const runAiEdit = async () => {
    setAiBusy(true)
    setAiNotice(null)
    setSuggestion(null)
    try {
      const res = await fetch("/api/seller/catalog/gen-ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product_id: id }),
      })
      const d = await res.json()
      if (!res.ok || d.error) throw new Error(d.error || "AI edit failed")
      setSuggestion(d.suggestion)
    } catch (e) {
      setAiNotice(e instanceof Error ? e.message : "AI edit failed")
    } finally {
      setAiBusy(false)
    }
  }

  const applySuggestion = () => {
    if (!suggestion) return
    setForm((f) => ({ ...f, name: suggestion.title, description: suggestion.description }))
    setSuggestion(null)
    setAiNotice("Suggestion applied to the form — review it, then Save Changes to publish it.")
  }

  // Retire / reactivate (B.10/B.11): PATCH { status } flips the
  // listing's public active flag and parks/restores the governed
  // listing record — the review state itself is untouched, and
  // reactivating restores the exact state the listing was retired
  // from (the API records it at retire time).
  const setListingStatus = async (status: "inactive" | "active") => {
    setStatusBusy(true)
    setStatusNotice(null)
    try {
      const res = await fetch(`/api/seller/products/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok || d.error) throw new Error(d.error || "Status change failed")
      setIsActive(status === "active")
      setStatusNotice(
        status === "inactive"
          ? "Listing retired — it is hidden from the storefront and your seller page. Its review state is preserved for when you reactivate it."
          : "Listing reactivated — it is back on the storefront in the state it was retired from."
      )
    } catch (e) {
      setStatusNotice(e instanceof Error ? e.message : "Status change failed")
    } finally {
      setStatusBusy(false)
    }
  }

  const deleteListing = async () => {
    if (!window.confirm(`Delete the listing "${form.name}"? This removes the listing, its prices, media, and stock record. This cannot be undone.`)) return
    setDeleting(true)
    setError(null)
    try {
      const res = await fetch(`/api/seller/products/${id}`, { method: "DELETE" })
      const d = await res.json().catch(() => ({}))
      if (!res.ok || d.error) throw new Error(d.error || "Failed to delete listing")
      router.push("/seller/catalog/listings")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to delete listing")
      setDeleting(false)
    }
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const res = await fetch(`/api/seller/products/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          description: form.description,
          brand: form.brand,
          price_cents: Math.round(parseFloat(form.price || "0") * 100),
          // Sale price: the compare-at ("was") price. The storefront
          // shows the listing on sale exactly when this is above the
          // price; blank clears it.
          compare_at_cents: form.compareAt.trim()
            ? Math.round(parseFloat(form.compareAt) * 100)
            : null,
          taxonomy_node_ids: categoryId ? [categoryId] : [],
        }),
      })
      const d = await res.json()
      if (d.error) throw new Error(d.error)
      router.push("/seller/catalog/listings")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save")
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-2xl">
      <Link
        href="/seller/catalog/listings"
        className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to listings
      </Link>
      <SellerPageHeader title="Edit Listing" />

      {error ? (
        <div className="rounded-xl border bg-card p-8 text-center">
          <Package className="mx-auto h-10 w-10 text-muted-foreground" />
          <p className="mt-4 text-sm text-muted-foreground">{error}</p>
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-6 rounded-xl border bg-card p-6">
          <div>
            <label className="mb-1.5 block text-sm font-medium">Product name *</label>
            <input
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium">Description</label>
            <textarea
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              rows={4}
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium">Price ($)</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium">Brand</label>
              <input
                value={form.brand}
                onChange={(e) => setForm({ ...form, brand: e.target.value })}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-medium">Compare-at price ($) — sale</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.compareAt}
                onChange={(e) => setForm({ ...form, compareAt: e.target.value })}
                placeholder="Was price, for a markdown"
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              />
              <p className="mt-1 text-xs text-muted-foreground">
                Set this above the price to show the listing on sale with the compare-at price
                struck through. Leave blank for no sale price.
              </p>
            </div>
            <div />
          </div>
          <div>
            <label className="mb-1.5 block text-sm font-medium">Shop category</label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="w-full rounded-md border bg-background px-3 py-2 text-sm"
            >
              <option value="">No category — seller page only</option>
              {categories.map((n) => (
                <option key={n.id} value={n.id}>
                  {(n.path || n.name).replace(/^\/shop\//, "").split("/").join(" › ")}
                </option>
              ))}
            </select>
            <p className="mt-1 text-xs text-muted-foreground">
              The category decides which shop pages list this product.
            </p>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-md bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {saving ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : "Save Changes"}
          </button>
        </form>
      )}

      {!error && (
        <section className="mt-6 rounded-xl border bg-card p-6">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Sparkles className="h-4 w-4 text-primary" /> Gen-AI listing edit
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Ask the platform&apos;s AI to improve this listing&apos;s title and description. The
            suggestion comes from the app&apos;s AI Ops gateway and is only a draft — nothing
            changes until you apply it and save.
          </p>
          <button
            type="button"
            onClick={runAiEdit}
            disabled={aiBusy}
            className="mt-3 inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            {aiBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            {aiBusy ? "Generating…" : "Improve with AI"}
          </button>
          {aiNotice && <p className="mt-3 rounded-md bg-muted px-4 py-2 text-sm">{aiNotice}</p>}
          {suggestion && (
            <div className="mt-4 space-y-3 rounded-lg border bg-muted/30 p-4">
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Suggested title</p>
                <p className="mt-1 text-sm font-medium">{suggestion.title}</p>
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Suggested description</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{suggestion.description}</p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={applySuggestion}
                  className="rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
                >
                  Apply to form
                </button>
                <button
                  type="button"
                  onClick={() => setSuggestion(null)}
                  className="rounded-md border px-3 py-1.5 text-sm hover:bg-muted"
                >
                  Discard
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {!error && (
        <section className="mt-6 rounded-xl border bg-card p-6">
          <h2 className="text-sm font-semibold">Listing media</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            The images shoppers see on this listing. The primary image is the storefront cover.
          </p>
          {media.length > 0 ? (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {media.map((m) => (
                <figure key={m.id} className="overflow-hidden rounded-lg border">
                  {m.media_type === "video" ? (
                    <video src={m.url} className="aspect-square w-full object-cover" controls preload="metadata" />
                  ) : (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={m.url} alt={m.alt_text || ""} className="aspect-square w-full object-cover" loading="lazy" />
                  )}
                  <figcaption className="flex items-center gap-1.5 p-2">
                    {m.is_primary ? (
                      <span className="text-xs font-medium">Primary</span>
                    ) : (
                      <button
                        type="button"
                        disabled={mediaBusy}
                        onClick={() => mediaAction("PATCH", m, { is_primary: true })}
                        className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50"
                      >
                        <Star className="h-3 w-3" /> Set primary
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={mediaBusy}
                      onClick={() => {
                        if (window.confirm("Remove this media from the listing?")) mediaAction("DELETE", m)
                      }}
                      className="inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium text-destructive hover:bg-destructive/5 disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" /> Remove
                    </button>
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">No media on this listing yet.</p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <input
              value={mediaUrl}
              onChange={(e) => setMediaUrl(e.target.value)}
              placeholder="https://… image URL"
              className="min-w-56 flex-1 rounded-md border bg-background px-3 py-2 text-sm"
            />
            <button
              type="button"
              onClick={addMedia}
              disabled={mediaBusy || !mediaUrl.trim()}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              <ImagePlus className="h-4 w-4" /> Add image
            </button>
          </div>
          {mediaNotice && <p className="mt-3 rounded-md bg-destructive/10 px-4 py-2 text-sm text-destructive">{mediaNotice}</p>}
        </section>
      )}

      {!error && (
        <section className="mt-6 rounded-xl border bg-card p-6">
          <h2 className="mb-3 text-sm font-semibold">Promote this listing</h2>
          <SellerSocialShare
            listingId={id}
            title={form.name}
            slug={shareMeta.slug}
            imageUrl={shareMeta.imageUrl}
            description={form.description || null}
          />
        </section>
      )}

      {!error && (
        <section className="mt-6 rounded-xl border bg-card p-6">
          <h2 className="text-sm font-semibold">Listing status</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {isActive
              ? "This listing is active. Retiring it hides it from the storefront and your seller page without deleting anything — its review state, prices, media, and stock record are all preserved."
              : "This listing is retired — hidden from the storefront and your seller page, with its review state, prices, media, and stock record preserved. Reactivating restores it exactly as it was."}
          </p>
          <button
            type="button"
            onClick={() => setListingStatus(isActive ? "inactive" : "active")}
            disabled={statusBusy}
            className="mt-3 inline-flex items-center gap-1.5 rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted disabled:opacity-50"
          >
            {statusBusy ? "Working…" : isActive ? "Retire listing" : "Reactivate listing"}
          </button>
          {statusNotice && <p className="mt-3 rounded-md bg-muted px-4 py-2 text-sm">{statusNotice}</p>}
        </section>
      )}

      {!error && (
        <section className="mt-6 rounded-xl border border-destructive/30 bg-card p-6">
          <h2 className="text-sm font-semibold text-destructive">Delete this listing</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Removes the listing, its price history, media, and stock record. This cannot be undone.
          </p>
          <button
            type="button"
            onClick={deleteListing}
            disabled={deleting}
            className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-destructive/40 px-4 py-2 text-sm font-medium text-destructive hover:bg-destructive/5 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" /> {deleting ? "Deleting…" : "Delete listing"}
          </button>
        </section>
      )}
    </div>
  )
}
