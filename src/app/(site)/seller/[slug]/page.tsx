import { notFound } from "next/navigation"
import type { Metadata } from "next"
import Link from "next/link"
import { BadgeCheck, CalendarClock, Globe, Radio } from "lucide-react"
import {
  loadSellerStorefront,
  SELLER_TYPE_LABELS,
  type StorefrontProduct,
} from "@/lib/sellers/storefront"
import { loadSellerLiveFace, type PublicLive } from "@/lib/sellers/live"
import { muxPlaybackUrl, muxThumbnailUrl } from "@/lib/streaming/mux"
import { TENANT_ID, withPg } from "@/lib/crm/enterprise"
import { ProductCard } from "@/components/site/shop/product-card"
import { SITE_URL } from "@/lib/site-url"
import { ListingShareIntents } from "@/components/pawz/seller/SellerSocialShare"
import { listingPublicUrl, storefrontPublicUrl } from "@/lib/sellers/social-share"

// ---------------------------------------------------------------------------
// /seller/[slug] — the PUBLIC per-seller page (Sunny, 2026-10-14: "seller
// pages. Where people can not only click on the product, but click on
// that page and see all of their associated products. Their go-live
// dates. The whole 9 yards.").
//
// This is NOT the partner landing (/seller — recruitment, untouched) and
// NOT the seller portal. Only APPROVED sellers are public; every other
// status and every unknown slug is a real 404. All content is the
// seller's real record — no logo/bio/banner exists on the sellers row,
// so none is rendered.
// ---------------------------------------------------------------------------

export const dynamic = "force-dynamic"

type Params = { params: Promise<{ slug: string }> }

const fmtPrice = (cents: number): string =>
  (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" })

function monthYear(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params
  const { isPublic, storefront } = await loadSellerStorefront(slug)
  if (!isPublic || !storefront) return { title: "Seller — All About Pawz" }
  const { seller } = storefront
  return {
    title: `${seller.displayName} — Seller on All About Pawz`,
    description: `Shop products from ${seller.displayName} on All About Pawz.`,
    alternates: { canonical: `${SITE_URL}/seller/${seller.slug}` },
  }
}

/** The ONE card grid — the storefront's products and a live's
 * promoted products render through the same global ProductCard with
 * the same field mapping. No forked card for the live layer. Every
 * product here is this seller's, so each card carries their shop as
 * its Sold by (unlinked — the customer is already on the storefront). */
function ProductGrid({ products, soldByName }: { products: StorefrontProduct[]; soldByName: string }) {
  return (
    <div className="mt-6 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {products.map((p) => (
        <div key={p.id} className="flex flex-col gap-2">
        <ProductCard
          product={{
            id: p.id,
            name: p.name,
            slug: p.slug,
            price: p.priceCents != null ? fmtPrice(p.priceCents) : "Price on product page",
            image: p.image,
            alt: p.imageAlt,
            shortDescription: p.shortDescription,
            priceCents: p.priceCents,
            compareAtPriceCents: p.compareAtPriceCents,
            isOnSale:
              p.compareAtPriceCents != null &&
              p.priceCents != null &&
              p.compareAtPriceCents > p.priceCents,
            isBestseller: p.isBestseller,
            ratingAvg: p.ratingAvg,
            ratingCount: p.ratingCount,
            soldBy: { name: soldByName, href: null },
          }}
        />
        <ListingShareIntents
          compact
          target={{
            url: listingPublicUrl(p.slug),
            title: p.name,
            imageUrl: p.image,
            description: p.shortDescription,
          }}
        />
        </div>
      ))}
    </div>
  )
}

/** The live player — Mux public playback (HLS) with its thumbnail as
 * the poster. The buy path is the products under it, never a player
 * checkout: the live promotes the static marketplace. */
function LivePlayer({ live, label, soldByName }: { live: PublicLive; label: string; soldByName: string }) {
  return (
    <div>
      <video
        className="aspect-video w-full rounded-lg bg-black"
        src={muxPlaybackUrl(live.playbackId)}
        poster={muxThumbnailUrl(live.playbackId)}
        controls
        playsInline
        preload="metadata"
        aria-label={label}
      />
      {live.products.length > 0 ? (
        <ProductGrid products={live.products} soldByName={soldByName} />
      ) : (
        <p className="mt-3 text-sm text-stone-600">
          This live isn't promoting any products right now.
        </p>
      )}
    </div>
  )
}

export default async function SellerStorefrontPage({ params }: Params) {
  const { slug } = await params
  const { isPublic, storefront } = await loadSellerStorefront(slug)
  if (!isPublic || !storefront) notFound()

  const { seller, brands, products } = storefront

  // The live layer: an active live leads the page; the last ended
  // live's replay rides the go-live section. When neither exists the
  // page renders exactly as it did before this layer existed.
  const liveFace = await withPg((c) =>
    loadSellerLiveFace(c, TENANT_ID(), seller.id),
  )
  const isHouse = seller.sellerType === "first_party"
  const typeLabel = seller.sellerType ? SELLER_TYPE_LABELS[seller.sellerType] : null
  const since = monthYear(seller.approvedAt) ?? monthYear(seller.createdAt)
  const websiteLabel = seller.website
    ? seller.website.replace(/^https?:\/\//, "").replace(/\/$/, "")
    : null

  return (
    <main className="mx-auto w-full max-w-[1100px] px-5 pb-16">
      {/* ---- Seller header — the row's real facts, nothing invented ---- */}
      <section className="border-b border-stone-200 py-10">
        <p className="text-[11px] font-bold tracking-[0.16em] text-stone-500 uppercase">
          {isHouse ? "The All About Pawz shop" : "Marketplace seller"}
        </p>
        <h1 className="mt-2 text-4xl font-black text-stone-950 sm:text-5xl">
          {seller.displayName}
        </h1>
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-stone-700">
          {typeLabel && !isHouse && (
            <span className="rounded-full border border-stone-300 px-3 py-1 text-[12px] font-bold tracking-wide text-stone-800 uppercase">
              {typeLabel}
            </span>
          )}
          {since && (
            <span className="inline-flex items-center gap-1.5">
              <BadgeCheck className="h-4 w-4 text-green-700" aria-hidden="true" />
              Approved seller since {since}
            </span>
          )}
          <span>
            {products.length} product{products.length === 1 ? "" : "s"}
          </span>
          {seller.website && websiteLabel && (
            <a
              href={seller.website}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 font-semibold text-stone-900 underline-offset-4 decoration-orange-600 decoration-2 hover:underline"
            >
              <Globe className="h-4 w-4" aria-hidden="true" />
              {websiteLabel}
            </a>
          )}
        </div>
        {isHouse && (
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-stone-700">
            This is All About Pawz selling directly — the same team behind the
            Memphis shop at 699 Waring Rd.
          </p>
        )}
        <div className="mt-5">
          <ListingShareIntents
            compact
            target={{
              url: storefrontPublicUrl(seller.slug),
              title: `${seller.displayName} on All About Pawz`,
            }}
          />
        </div>
      </section>

      {/* ---- LIVE NOW — the live layer leads the page while it runs ---- */}
      {liveFace?.active && (
        <section className="border-b border-stone-200 py-10">
          <h2 className="flex items-center gap-2 text-2xl font-black text-red-700">
            <Radio className="h-6 w-6" aria-hidden="true" />
            Live now: {liveFace.active.title}
          </h2>
          <p className="mt-2 text-sm text-stone-600">
            {seller.displayName} is selling live. Watch here — the products
            below are the ones being promoted, sold through their normal
            product pages.
          </p>
          <div className="mt-4">
            <LivePlayer
              live={liveFace.active}
              label={`Live: ${liveFace.active.title}`}
              soldByName={seller.displayName}
            />
          </div>
        </section>
      )}

      {/* ---- Authorized brands ---- */}
      <section className="py-10">
        <h2 className="text-2xl font-black text-stone-950">Brands they sell</h2>
        {brands.length > 0 ? (
          <ul className="mt-4 flex flex-wrap gap-2">
            {brands.map((b) => (
              <li
                key={b.id}
                className="rounded-full bg-stone-100 px-4 py-2 text-sm font-semibold text-stone-900"
              >
                {b.name}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-stone-600">
            No brand authorizations on file for this seller yet.
          </p>
        )}
      </section>

      {/* ---- Go-live / upcoming sales + the latest live replay ---- */}
      <section className="rounded-xl border border-stone-200 bg-white p-6 shadow-sm">
        <h2 className="flex items-center gap-2 text-2xl font-black text-stone-950">
          <CalendarClock className="h-6 w-6" aria-hidden="true" />
          Go-live &amp; upcoming sales
        </h2>
        {liveFace?.replay ? (
          <>
            <p className="mt-2 text-sm text-stone-600">
              Latest live replay: {liveFace.replay.title}
              {liveFace.replay.endedAt
                ? ` — streamed ${new Date(liveFace.replay.endedAt).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}`
                : ""}
              . The products it promoted are still sold below it.
            </p>
            <div className="mt-4">
              <LivePlayer
                live={liveFace.replay}
                label={`Replay: ${liveFace.replay.title}`}
                soldByName={seller.displayName}
              />
            </div>
          </>
        ) : liveFace?.active ? (
          <p className="mt-2 text-sm text-stone-600">
            {seller.displayName} is live now — the stream is at the top of
            this page.
          </p>
        ) : (
          <p className="mt-2 text-sm text-stone-600">
            No upcoming sales scheduled. When {seller.displayName} schedules a
            sale, its go-live date will be listed here.
          </p>
        )}
      </section>

      {/* ---- Products ---- */}
      <section className="py-10">
        <h2 className="text-2xl font-black text-stone-950">
          Products from {seller.displayName}
        </h2>
        {products.length > 0 ? (
          <ProductGrid products={products} soldByName={seller.displayName} />
        ) : (
          <p className="mt-3 text-sm text-stone-600">
            No products listed yet — check back soon.
          </p>
        )}
      </section>

      <p className="border-t border-stone-200 pt-6 text-sm text-stone-600">
        Want to sell on All About Pawz?{" "}
        <Link
          href="/seller"
          className="font-semibold text-stone-900 underline-offset-4 decoration-orange-600 decoration-2 hover:underline"
        >
          Apply as a partner
        </Link>
      </p>
    </main>
  )
}
