"use client"

// Published CMS banners (Admin → CMS → Add Banner) rendered on the public
// site. Reads /api/cms/banners, which serves only active banners inside
// their schedule window for this tenant. promo_bar banners render as a
// strip above the header; other banner types render as a card at the top
// of the page. Placement: 'all_pages' everywhere, 'home' on / only,
// 'services' / 'booking' on those sections. Dismissible banners remember
// the dismissal for the session.

import { useEffect, useState } from "react"
import { usePathname } from "next/navigation"
import Link from "next/link"
import { X } from "lucide-react"

type Banner = {
  id: string
  name: string
  banner_type: string
  headline: string | null
  subheadline: string | null
  cta_label: string | null
  cta_url: string | null
  image_url: string | null
  placement: string | null
  dismissible: boolean
}

function placementMatches(placement: string | null, pathname: string): boolean {
  const p = (placement || "all_pages").toLowerCase()
  if (p === "all_pages" || p === "all") return true
  if (p === "home") return pathname === "/"
  if (p === "services") return pathname.startsWith("/services")
  if (p === "booking") return pathname.startsWith("/book")
  if (p === "shop") return pathname.startsWith("/shop")
  return pathname === p || pathname.startsWith(`${p}/`)
}

export function PromoBannerBar() {
  const pathname = usePathname() || "/"
  const [banners, setBanners] = useState<Banner[]>([])
  const [dismissed, setDismissed] = useState<string[]>([])

  useEffect(() => {
    let alive = true
    fetch("/api/cms/banners")
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => { if (alive && Array.isArray(d)) setBanners(d) })
      .catch(() => {})
    try {
      const raw = sessionStorage.getItem("pawz_dismissed_banners")
      if (raw) setDismissed(JSON.parse(raw))
    } catch { /* sessionStorage unavailable */ }
    return () => { alive = false }
  }, [])

  // A banner with nothing to say (no headline, subheadline, CTA, or
  // image) renders as an empty black strip — never show one.
  const visible = banners.filter(
    (b) =>
      placementMatches(b.placement, pathname) &&
      !dismissed.includes(b.id) &&
      Boolean(b.headline || b.subheadline || b.cta_label || b.image_url),
  )
  if (!visible.length) return null

  const dismiss = (id: string) => {
    const next = [...dismissed, id]
    setDismissed(next)
    try { sessionStorage.setItem("pawz_dismissed_banners", JSON.stringify(next)) } catch { /* ignore */ }
  }

  return (
    <div>
      {visible.map((b) =>
        b.banner_type === "promo_bar" ? (
          <div key={b.id} className="relative flex items-center justify-center gap-3 bg-ink px-10 py-2 text-center text-cream">
            {b.image_url ? <img src={b.image_url} alt="" className="h-6 w-6 rounded-full object-cover" /> : null}
            <p className="text-[11px] font-semibold tracking-[0.08em]">
              {b.headline}
              {b.subheadline ? <span className="ml-2 font-normal text-cream/80">{b.subheadline}</span> : null}
            </p>
            {b.cta_label && b.cta_url ? (
              <Link href={b.cta_url} className="shrink-0 text-[11px] font-bold tracking-[0.08em] text-gold underline underline-offset-2 hover:text-cream">
                {b.cta_label}
              </Link>
            ) : null}
            {b.dismissible ? (
              <button onClick={() => dismiss(b.id)} aria-label="Dismiss banner" className="absolute right-3 top-1/2 -translate-y-1/2 text-cream/70 hover:text-cream">
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        ) : (
          <div key={b.id} className="relative mx-auto flex max-w-5xl items-center gap-4 px-4 py-4">
            {b.image_url ? <img src={b.image_url} alt="" className="h-14 w-14 rounded object-cover" /> : null}
            <div className="min-w-0">
              <p className="text-sm font-bold text-ink">{b.headline}</p>
              {b.subheadline ? <p className="text-xs text-ink-soft">{b.subheadline}</p> : null}
            </div>
            {b.cta_label && b.cta_url ? (
              <Link href={b.cta_url} className="ml-auto shrink-0 border border-border bg-white px-3 py-2 text-[10px] font-bold tracking-[0.12em] text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5">
                {b.cta_label}
              </Link>
            ) : null}
            {b.dismissible ? (
              <button onClick={() => dismiss(b.id)} aria-label="Dismiss banner" className="shrink-0 text-ink-soft hover:text-ink">
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        ),
      )}
    </div>
  )
}
