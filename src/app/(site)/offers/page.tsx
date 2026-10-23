import type { Metadata } from "next"
import Link from "next/link"
import { SITE_URL } from "@/lib/site-url"
import { listPublicOffers, type PublicOffer } from "@/lib/shop/offers"
import { OfferApplyButton } from "@/components/site/islands/offer-apply-button"
import "./offers.css"

// ---------------------------------------------------------------------------
// /offers — the public Promos surface (the footer's "Promo" link lands
// here). Face = exact conversion of promo.html (owner-supplied,
// 2026-10-21): mockup chrome replaced by the repo DesignChrome; sections,
// copy and classes carried over. The offers grid stays live: it renders
// the promotions listPublicOffers actually returns (coded deals keep
// their one-click claim via OfferApplyButton; automatic deals are
// labeled as applying at checkout). The mockup's four wayfinding cards
// show only when no promotion is running — they promise no discount,
// they route: memberships, shop, services, member perks.
// ---------------------------------------------------------------------------

// BUILD-ZERO (owner doctrine, 2026-10-23): listPublicOffers() reads the
// live offers from the database on every render — a page whose render
// path reads the DB must not sit in the build's static-generation set.
// Renders on demand.
export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Promos | All About Pawz",
  description:
    "Discover current offers across the All About Pawz experience — from shopping and services to membership perks and seasonal savings.",
  alternates: { canonical: `${SITE_URL}/offers` },
}

function endsLabel(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (isNaN(d.getTime())) return null
  return `Ends ${d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}`
}

function LiveOfferCard({ offer, index }: { offer: PublicOffer; index: number }) {
  const ends = endsLabel(offer.endsAt)
  return (
    <article className={`promo${index === 0 ? " featured" : ""}`}>
      <div>
        <span className="promo-num">{String(index + 1).padStart(2, "0")} / {offer.kind === "code" ? "CODED OFFER" : "AUTOMATIC"}</span>
        <h3>{offer.name}</h3>
        <p>{offer.terms}{offer.detail ? ` ${offer.detail}` : ""}{ends ? ` ${ends}.` : ""}</p>
      </div>
      <div className="promo-bottom">
        {offer.kind === "code" && offer.code ? (
          <OfferApplyButton code={offer.code} label={offer.name} />
        ) : (
          <span className="code">APPLIES AT CHECKOUT</span>
        )}
        <span className="arrow">↗</span>
      </div>
    </article>
  )
}

const WAYFINDING = [
  { num: "01 / FEATURED", featured: true, h: "Make every visit a little more PAWfection.", p: "Explore membership and service offers designed to make routine pet care easier.", chip: "VIEW MEMBERSHIPS", href: "/subscriptions" },
  { num: "02 / SHOP", featured: false, h: "Find something your pawz will love.", p: "Browse current shopping promotions and discover offers across participating products and categories.", chip: "SHOP OFFERS", href: "/shop" },
  { num: "03 / SERVICES", featured: false, h: "Care that feels better.", p: "Look for promotions connected to grooming, veterinary care, and other participating services.", chip: "SEE SERVICES", href: "/services" },
  { num: "04 / MEMBERS", featured: false, h: "More perks for the ones who stay.", p: "Members can find subscription-related perks, special offers, and other benefits in one place.", chip: "MEMBER PERKS", href: "/subscriptions" },
]

export default async function OffersPage() {
  const offers = await listPublicOffers().catch(() => [] as PublicOffer[])

  return (
    <div className="offers-scope">
      <section className="hero">
        <div className="container">
          <p className="eyebrow">Promos / Offers</p>
          <h1>A little more <em>paw.</em> A little less spend.</h1>
          <p>Discover current offers across the All About Pawz experience — from shopping and services to membership perks and seasonal savings.</p>
        </div>
      </section>

      <section className="section" id="promos">
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">Current offers</p>
              <h2>Good things,<br />right this way.</h2>
            </div>
            <p>Promotions change over time. Check each offer for eligibility, expiration dates, and any purchase or service requirements.</p>
          </div>

          <div className="promo-grid">
            {offers.length > 0
              ? offers.map((o, i) => <LiveOfferCard key={`${o.kind}:${o.promotionId}:${o.code ?? "auto"}`} offer={o} index={i} />)
              : WAYFINDING.map((c) => (
                  <article key={c.num} className={`promo${c.featured ? " featured" : ""}`}>
                    <div>
                      <span className="promo-num">{c.num}</span>
                      <h3>{c.h}</h3>
                      <p>{c.p}</p>
                    </div>
                    <div className="promo-bottom">
                      <Link className="code" href={c.href}>{c.chip}</Link><span className="arrow">↗</span>
                    </div>
                  </article>
                ))}
          </div>
        </div>
      </section>

      <section className="categories" id="categories">
        <div className="container section">
          <div className="section-head">
            <div>
              <p className="eyebrow">Browse by category</p>
              <h2>What are you<br />shopping for?</h2>
            </div>
            <p>Jump directly into the kind of offer you&apos;re looking for.</p>
          </div>

          <div className="category-grid">
            <Link className="category" href="/shop"><span>01</span><h3>Shop</h3><p>Product promotions and seasonal offers.</p></Link>
            <Link className="category" href="/book/appointment"><span>02</span><h3>Grooming</h3><p>Grooming services and PAWfection offers.</p></Link>
            <Link className="category" href="/book/vet"><span>03</span><h3>Veterinary</h3><p>Participating veterinary care promotions.</p></Link>
            <Link className="category" href="/subscriptions"><span>04</span><h3>Memberships</h3><p>Subscription perks and member offers.</p></Link>
          </div>
        </div>
      </section>

      <section className="dark" id="details">
        <div className="container dark-grid">
          <div>
            <p className="eyebrow">Before you use an offer</p>
            <h2>Read the <em>fine print.</em></h2>
            <p>Every promotion can have its own eligibility rules and expiration date. The offer&apos;s terms should be checked before purchase or booking.</p>
          </div>
          <ul>
            <li>Offers may be limited to qualifying products or services.</li>
            <li>Promotions may have expiration dates.</li>
            <li>Some offers may require membership or account eligibility.</li>
            <li>Additional terms may apply to individual promotions.</li>
            <li>Offers may not be combined unless specifically stated.</li>
          </ul>
        </div>
      </section>

      <section className="faq" id="faq">
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">Promo help</p>
              <h2>Questions before<br />you save?</h2>
            </div>
          </div>
          <div className="faq-list">
            <div className="faq-row">
              <span>01</span><div><h3>Where can I find active promotions?</h3><p>Active offers are displayed on this page and through the relevant shopping or service experience.</p></div><span className="faq-arrow">↗</span>
            </div>
            <div className="faq-row">
              <span>02</span><div><h3>Can I combine promotions?</h3><p>Only when the individual promotion says that offers may be combined.</p></div><span className="faq-arrow">↗</span>
            </div>
            <div className="faq-row">
              <span>03</span><div><h3>How do I know if an offer has expired?</h3><p>Check the promotion&apos;s displayed expiration date and terms before using it.</p></div><span className="faq-arrow">↗</span>
            </div>
            <div className="faq-row">
              <span>04</span><div><h3>Need help with a promotion?</h3><p>Visit Find Help or open a support case for assistance.</p></div><span className="faq-arrow">↗</span>
            </div>
          </div>
        </div>
      </section>

      <section className="cta">
        <div className="container">
          <p className="eyebrow">Keep your eyes open</p>
          <h2>The next great <em>pawz deal</em> could be here.</h2>
          <p>Come back for new promotions, seasonal offers, and member perks.</p>
          <a className="btn" href="#promos">Explore Promotions</a>
        </div>
      </section>
    </div>
  )
}
