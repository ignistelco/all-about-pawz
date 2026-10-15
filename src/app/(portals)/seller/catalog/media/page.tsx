'use client'

// Media library — the seller's listing media from seller_listing_media,
// joined to their governed listings. Images render at their own aspect
// ratio; primary media is flagged from the row, not by position alone.

import { Image as ImageIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { SellerLeafEmpty } from "@/components/pawz/seller/SellerSectionShell"
import {
  SellerLoading,
  SellerLoadError,
  field,
  useSellerApi,
} from "@/components/pawz/seller/SellerData"

interface CatalogData {
  media: Record<string, unknown>[]
  listings: Record<string, unknown>[]
}

export default function CatalogMediaPage() {
  const { data, loading, error } = useSellerApi<CatalogData>("/api/seller/catalog")

  if (loading) return <SellerLoading label="Loading your media library…" />
  if (error || !data) return <SellerLoadError error={error || "Failed to load"} />

  if (data.media.length === 0) {
    return (
      <SellerLeafEmpty
        icon={ImageIcon}
        title="No media yet"
        description="Your listing images and videos will live here in the media library. Media added through the listing editor will appear here."
      />
    )
  }

  const titleFor = (listingId: unknown) => {
    const l = data.listings.find((x) => String(x.id) === String(listingId))
    return l ? field(l, "title") : "Listing"
  }

  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
      {data.media.map((m) => (
        <figure key={String(m.id)} className="overflow-hidden rounded-xl border bg-card">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={String(m.url)}
            alt={String(m.alt_text || titleFor(m.listing_id))}
            className="aspect-square w-full object-cover"
            loading="lazy"
          />
          <figcaption className="flex items-center justify-between gap-2 p-3">
            <span className="truncate text-sm font-medium">{titleFor(m.listing_id)}</span>
            {m.is_primary ? <Badge variant="default">Primary</Badge> : null}
          </figcaption>
        </figure>
      ))}
    </div>
  )
}
