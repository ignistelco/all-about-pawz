'use client'

// Media library — the seller's listing media across both real stores
// (commerce_product_media, the storefront media, and
// seller_listing_media, the governed media), served by
// /api/seller/catalog/media. Sellers manage media here for real: add
// an image or video URL to one of their listings, mark it primary, or
// remove it — every action writes through that API, which verifies
// the listing is theirs server-side.

import { useState } from "react"
import { Image as ImageIcon, Plus, Star, Trash2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"
import {
  SellerLoading,
  SellerLoadError,
  sellerPost,
  sellerSend,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface MediaRow {
  id: string
  store: "commerce" | "governed"
  product_id: string | null
  listing_id: string | null
  listing_title: string | null
  media_type: string
  url: string
  alt_text: string | null
  sort_order: number
  is_primary: boolean
}

interface MediaData {
  media: MediaRow[]
}

interface ProductsData {
  products: Record<string, unknown>[]
}

export default function CatalogMediaPage() {
  const { data, loading, error, reload } = useSellerApi<MediaData>("/api/seller/catalog/media")
  const { data: productsData } = useSellerApi<ProductsData>("/api/seller/products")
  const [productId, setProductId] = useState("")
  const [url, setUrl] = useState("")
  const [altText, setAltText] = useState("")
  const [mediaType, setMediaType] = useState("image")
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  if (loading) return <SellerLoading label="Loading your media library…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  const media = Array.isArray(data.media) ? data.media : []
  const products = Array.isArray(productsData?.products) ? productsData.products : []

  const add = async () => {
    if (!productId || !url.trim()) return
    setSaving(true)
    setNotice(null)
    try {
      await sellerPost("/api/seller/catalog/media", {
        product_id: productId,
        url: url.trim(),
        alt_text: altText.trim() || undefined,
        media_type: mediaType,
      })
      setUrl("")
      setAltText("")
      setNotice("Media added to the listing.")
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Failed to add media")
    } finally {
      setSaving(false)
    }
  }

  const setPrimary = async (m: MediaRow) => {
    setNotice(null)
    try {
      await sellerSend("PATCH", "/api/seller/catalog/media", { id: m.id, store: m.store, is_primary: true })
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Failed to set primary media")
    }
  }

  const remove = async (m: MediaRow) => {
    if (!window.confirm("Remove this media from the listing?")) return
    setNotice(null)
    try {
      await sellerSend("DELETE", "/api/seller/catalog/media", { id: m.id, store: m.store })
      reload()
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Failed to remove media")
    }
  }

  const inputCls = "w-full rounded-lg border bg-background px-3 py-2 text-sm"

  return (
    <div className="space-y-6">
      <div className="rounded-xl border bg-card p-5">
        <h3 className="font-semibold">Add media to a listing</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Paste the URL of an image or video hosted for your listing. The first media on a listing
          becomes its primary (storefront) image automatically.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Listing</span>
            <select value={productId} onChange={(e) => setProductId(e.target.value)} className={inputCls}>
              <option value="">Select a listing…</option>
              {products.map((p) => (
                <option key={String(p.id)} value={String(p.id)}>
                  {String(p.name || "Untitled listing")}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-medium">Type</span>
            <select value={mediaType} onChange={(e) => setMediaType(e.target.value)} className={inputCls}>
              <option value="image">Image</option>
              <option value="video">Video</option>
            </select>
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-sm font-medium">Media URL</span>
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://…"
              className={inputCls}
            />
          </label>
          <label className="block sm:col-span-2">
            <span className="mb-1 block text-sm font-medium">Alt text (optional)</span>
            <input value={altText} onChange={(e) => setAltText(e.target.value)} className={inputCls} />
          </label>
        </div>
        {products.length === 0 && (
          <p className="mt-3 text-sm text-muted-foreground">
            You have no listings yet — create a listing first, then add its media here or in the
            listing editor.
          </p>
        )}
        {notice && <p className="mt-3 rounded-lg bg-muted px-4 py-2 text-sm">{notice}</p>}
        <button
          type="button"
          onClick={add}
          disabled={saving || !productId || !url.trim()}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" /> {saving ? "Adding…" : "Add media"}
        </button>
      </div>

      {media.length === 0 ? (
        <SellerLeafEmpty
          icon={ImageIcon}
          title="No media yet"
          description="Your listing images and videos will live here in the media library. Add media above, or from a listing's editor page."
        />
      ) : (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
          {media.map((m) => (
            <figure key={`${m.store}-${m.id}`} className="overflow-hidden rounded-xl border bg-card">
              {m.media_type === "video" ? (
                <video src={m.url} className="aspect-square w-full object-cover" controls preload="metadata" />
              ) : (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={m.url}
                  alt={m.alt_text || m.listing_title || "Listing media"}
                  className="aspect-square w-full object-cover"
                  loading="lazy"
                />
              )}
              <figcaption className="space-y-2 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium">{m.listing_title || "Listing"}</span>
                  {m.is_primary ? <Badge variant="default">Primary</Badge> : null}
                </div>
                <div className="flex items-center gap-2">
                  {!m.is_primary && (
                    <button
                      type="button"
                      onClick={() => setPrimary(m)}
                      className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium hover:bg-muted"
                    >
                      <Star className="h-3 w-3" /> Set primary
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => remove(m)}
                    className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium text-destructive hover:bg-destructive/5"
                  >
                    <Trash2 className="h-3 w-3" /> Remove
                  </button>
                </div>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </div>
  )
}
