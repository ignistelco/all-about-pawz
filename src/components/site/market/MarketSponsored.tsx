"use client"

import Link from "next/link"
import { useEffect, useState } from "react"

// ---------------------------------------------------------------------------
// MarketSponsored — the "Sponsored Listings" advertising band (owner ticket,
// 2026-10-29). Owner's words: "Add sponsored listings. And sponsored shops.
// We're selling advertising here."
//
// This is the sellable ad surface that closes the home page, /shop, every
// shop category / subcategory page, and the search results page (it rides
// inside MarketEditorial — one source, same position everywhere).
//
// TWO ad products, both REAL inventory on the Ad Center rails:
//   • Sponsored LISTINGS — placements sponsored_listing_1..3: product
//     listing ads. A paid creative serves from /api/ads/serve and routes
//     clicks through the recorded /api/ads/click/:id endpoint.
//   • Sponsored SHOPS — placements sponsored_shop_1..2: shop takeover ads
//     for seller storefronts.
//
// While a slot has no paid campaign behind it (the Ad Center returns an
// empty serve), the slot renders its honest house state: the same frame a
// paid ad will occupy, labeled for what it is, with the CTA that sells it
// (/advertise). It is never fake content labeled "Sponsored" — an empty
// slot advertises the ad program itself; a sold slot becomes a real ad
// with zero code changes (placements + campaign in the Ad Center).
// ---------------------------------------------------------------------------

type ServedAd = {
  creative_id: string
  campaign_id: string
  headline: string | null
  body: string | null
  cta: string
  image_url: string | null
  link_url: string | null
  click_url: string
}

function SponsoredSlot({
  placement,
  kind,
}: {
  placement: string
  kind: "listing" | "shop"
}) {
  const [ad, setAd] = useState<ServedAd | null>(null)
  const [checked, setChecked] = useState(false)

  useEffect(() => {
    let cancelled = false
    fetch(`/api/ads/serve?placement=${encodeURIComponent(placement)}`)
      .then((res) => (res.ok ? res.json() : { ads: [] }))
      .then((data: { ads?: ServedAd[] }) => {
        if (!cancelled) {
          if (data.ads && data.ads.length > 0) setAd(data.ads[0])
          setChecked(true)
        }
      })
      .catch(() => {
        if (!cancelled) setChecked(true)
      })
    return () => {
      cancelled = true
    }
  }, [placement])

  // ---- SOLD SLOT: the paid creative serves through the Ad Center. ----
  if (ad) {
    return (
      <article className="sponsored-slot sold" data-kind={kind}>
        <span className="sponsored-tag">Sponsored</span>
        <a
          className="sponsored-ad-link"
          href={ad.click_url}
          rel="sponsored noopener"
          aria-label={ad.headline ?? "Sponsored"}
        >
          {ad.image_url && (
            <img src={ad.image_url} alt="" loading="lazy" referrerPolicy="no-referrer" />
          )}
          <span className="sponsored-ad-copy">
            <strong>{ad.headline ?? "Sponsored"}</strong>
            {ad.body && <small>{ad.body}</small>}
            <em className="sponsored-cta">{ad.cta || "Learn more"} ↗</em>
          </span>
        </a>
      </article>
    )
  }

  // ---- HOUSE SLOT: unsold inventory renders the ad program's own pitch —
  // the exact frame a paid creative occupies once a campaign serves. ----
  const house =
    kind === "listing"
      ? {
          tag: "Sponsored listing",
          head: "Your products, front and center.",
          body: "Put the right listing in front of the right shopper, in the aisles they already browse.",
        }
      : {
          tag: "Sponsored shop",
          head: "Your shop, on the marketplace.",
          body: "Give your storefront the homepage treatment across the aisles your customers shop.",
        }

  return (
    <article className="sponsored-slot house" data-kind={kind}>
      {checked ? (
        <span className="sponsored-tag">{house.tag}</span>
      ) : (
        <span className="sponsored-tag" aria-hidden="true">
          &nbsp;
        </span>
      )}
      <p className="sponsored-house-head">{house.head}</p>
      <small className="sponsored-house-body">{house.body}</small>
      <Link className="sponsored-house-cta" href="/advertise">
        Advertise with us <span aria-hidden="true">↗</span>
      </Link>
    </article>
  )
}

export function MarketSponsored() {
  return (
    <section className="sponsored-section" id="sponsored" aria-labelledby="sponsored-title">
      <div className="container">
        <div className="sponsored-head">
          <div>
            <div className="eyebrow">Advertising on All About Pawz</div>
            <h2 id="sponsored-title">Sponsored Listings</h2>
          </div>
          <p>
            Paid placements from the brands and shops on this marketplace. Every slot is labeled,
            every click is recorded, and every ad runs where shoppers are already looking.
          </p>
        </div>

        <div className="sponsored-listings" aria-label="Sponsored listings">
          <SponsoredSlot placement="sponsored_listing_1" kind="listing" />
          <SponsoredSlot placement="sponsored_listing_2" kind="listing" />
          <SponsoredSlot placement="sponsored_listing_3" kind="listing" />
        </div>

        <div className="sponsored-shops" aria-label="Sponsored shops">
          <SponsoredSlot placement="sponsored_shop_1" kind="shop" />
          <SponsoredSlot placement="sponsored_shop_2" kind="shop" />
        </div>
      </div>
    </section>
  )
}
