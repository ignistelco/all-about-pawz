import Link from "next/link"
import type { Metadata } from "next"
import { withPg, TENANT_ID } from "@/lib/crm/enterprise"
import { listLiveFeed } from "@/lib/sellers/live"
import { LiveStage } from "@/components/site/live-provider-video"
import { LiveViewerCount } from "@/components/site/live-interaction"
import "./live-feed.css"

// Bitmovin's player license key is a domain-restricted PUBLIC player
// key by Bitmovin's own design (it ships in client player config);
// it is not an API secret. Absent → Bitmovin cards render the honest
// not-connected state instead of a player that cannot start.
const BITMOVIN_LICENSE_KEY = process.env.BITMOVIN_LICENSE_KEY?.trim() || null

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Live now | All About Pawz",
  description: "Every seller broadcasting live right now on All About Pawz — watch, chat, and shop the featured products.",
}

// ---------------------------------------------------------------------------
// /live — the live discovery feed (owner pivot 2026-10-24): a scrollable
// page where ALL sellers who are live are visible, TikTok Shop style.
// Each card shows the seller, the live video (a LiveKit viewer
// subscription when a server is configured, an honest idle state when
// not), the live viewer count (Supabase Realtime presence, never a
// poll of the video path), and the featured product. Tapping a card
// goes to the seller's full watch page. Feed data comes from
// GET /api/live's own query (listLiveFeed): exactly the 'active'
// rows of approved sellers, featured product first.
// ---------------------------------------------------------------------------

function priceLabel(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`
}

export default async function LiveFeedPage() {
  const lives = (await withPg((c) => listLiveFeed(c, TENANT_ID()))) ?? []

  return (
    <div className="live-feed">
      <div className="container">
        <nav className="live-crumb" aria-label="Breadcrumb">
          <Link href="/shop">Shop</Link>
          <span className="sep">/</span>
          <span>Live now</span>
        </nav>
        <h1>Live now</h1>
        <p className="sub">
          Every seller broadcasting live right now. Tap a card to watch the full broadcast, chat, and shop what they&apos;re showing.
        </p>

        {lives.length === 0 ? (
          <div className="live-empty">
            <span className="live-badge">No one live right now</span>
            <h2>Check back soon.</h2>
            <p>
              When a seller goes live, their broadcast appears here the moment it starts. Browse the shop meanwhile.
            </p>
            <Link className="live-cta" href="/shop">
              Browse the shop <span aria-hidden="true">↗</span>
            </Link>
          </div>
        ) : (
          <div className="live-grid">
            {lives.map((item) => {
              const watchHref = `/seller/${item.seller.slug}/live`
              const featured = item.featuredProduct
              return (
                <article key={item.liveId} className="live-card">
                  <Link href={watchHref} className="live-card-video">
                    <LiveStage
                      liveId={item.liveId}
                      title={item.title}
                      videoProvider={item.videoProvider}
                      streamUrl={item.streamUrl}
                      bitmovinLicenseKey={BITMOVIN_LICENSE_KEY}
                      playbackId={item.playbackId}
                    />
                    <span className="live-badge"><span className="dot" /> Live</span>
                  </Link>
                  <div className="live-card-body">
                    <Link href={watchHref}>
                      <h2>{item.title}</h2>
                    </Link>
                    <p className="live-meta">
                      <Link href={`/seller/${item.seller.slug}`}>{item.seller.displayName}</Link>
                      {" · "}
                      <LiveViewerCount liveId={item.liveId} />
                    </p>
                    {featured && (
                      <Link className="live-featured" href={`/products/${featured.slug}`}>
                        {featured.image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={featured.image} alt={featured.imageAlt ?? featured.name} />
                        ) : null}
                        <span>
                          <span className="live-badge">Featured now</span>
                          <span className="pname">{featured.name}</span>
                          {featured.priceCents != null && (
                            <>
                              <br />
                              <span className="pprice">{priceLabel(featured.priceCents)}</span>
                            </>
                          )}
                        </span>
                      </Link>
                    )}
                    <Link className="live-watch" href={watchHref}>
                      Watch live <span aria-hidden="true">↗</span>
                    </Link>
                    <Link className="live-watch" href={`/seller/${item.seller.slug}`}>
                      Visit {item.seller.displayName}&apos;s store <span aria-hidden="true">↗</span>
                    </Link>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
