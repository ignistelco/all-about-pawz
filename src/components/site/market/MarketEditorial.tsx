import Link from "next/link"

import { MarketSponsored } from "@/components/site/market/MarketSponsored"

// ---------------------------------------------------------------------------
// MarketEditorial — the marketplace editorial journey that closes /shop
// (extracted verbatim from Marketplace.tsx so ONE source renders them):
//
//   0. sponsored-section — "Sponsored Listings" (owner ticket 2026-10-29:
//      "Add sponsored listings. And sponsored shops. We're selling
//      advertising here." — the sellable ad surface: listing ads + shop ads)
//   1. loyalty-band    — "More ways to care. / More reasons to return."
//                        (Gift cards · Subscriptions · Reship & order help)
//   2. grooming-section — "A little refresh. / A lot of comfort."
//                        (photo + the four grooming services)
//   3. service-promise — "The details matter. / We make them easier."
//                        (ordering / reship / delivery guarantee)
//
// OWNER PLACEMENT 2026-10-28: these bands render at the BOTTOM of the home
// page and of every shop category / subcategory page — the same position
// they close /shop with (between the last content section and the footer).
// OWNER PLACEMENT 2026-10-29: search results pages render them too.
//
// The bands' styles are scoped `.pawz-market …` (market.css), and the home
// page's root wrapper only carries `.pawz-landing` — so this component
// wraps itself in a `.pawz-market` div. Nesting a second one inside
// MarketChrome (whose root already carries the class) is safe: the rules
// are descendant selectors, market.css defines no `.pawz-market >` child
// combinators, and `.container` still resolves through the outer
// `.pawz-landing` ancestor. The wrapper carries NO margin: the home grid's
// Shop the Latest inset (landing.css) targets #latestMarket by id since
// 2026-10-29, so every band here is FULL BLEED — edge to edge, the way the
// bands close /shop (owner: the inset white space made them read as cards).
// ---------------------------------------------------------------------------

export function MarketEditorial() {
  return (
    <div className="pawz-market">
      <MarketSponsored />
      <section className="loyalty-band" id="loyalty" aria-labelledby="loyalty-title">
        <div className="container">
          <div className="loyalty-intro">
            <div>
              <div className="eyebrow">Little extras. Better care.</div>
              <h2 id="loyalty-title">
                More ways to care.
                <br />
                <em>More reasons to return.</em>
              </h2>
            </div>
            <p>Save on the things you order often, automate repeat deliveries, or give another pet parent room to choose.</p>
          </div>
          <div className="loyalty-row">
            <Link className="loyalty-link" href="/gift-cards">
              <span className="loyalty-index">01</span>
              <span className="loyalty-copy">
                <strong>Gift cards</strong>
                <small>A thoughtful gift for pet parents: let them choose the products their companion needs most.</small>
              </span>
              <span className="loyalty-arrow" aria-hidden="true">↗</span>
            </Link>
            <Link className="loyalty-link" href="/subscriptions">
              <span className="loyalty-index">02</span>
              <span className="loyalty-copy">
                <strong>Subscriptions</strong>
                <small>Get daily discounts on eligible orders with a membership built for regular pet shopping—think Prime-style savings for your pet essentials.</small>
              </span>
              <span className="loyalty-arrow" aria-hidden="true">↗</span>
            </Link>
            <Link className="loyalty-link" href="/docs">
              <span className="loyalty-index">03</span>
              <span className="loyalty-copy">
                <strong>Reship &amp; order help</strong>
                <small>Automate everyday purchases with scheduled reshipments, so the food, litter, treats, and other essentials you use regularly can arrive on a routine.</small>
              </span>
              <span className="loyalty-arrow" aria-hidden="true">↗</span>
            </Link>
          </div>
        </div>
      </section>

      <section className="grooming-section" id="grooming" aria-labelledby="grooming-title">
        <div className="container">
          <div className="grooming-heading">
            <div>
              <div className="eyebrow">Grooming / care that shows</div>
              <h2 id="grooming-title">
                A little refresh.
                <br />
                <em>A lot of comfort.</em>
              </h2>
            </div>
            <div className="grooming-side">
              <p>From a tidy trim to a full spa-day reset, find the services that help your companion feel their best.</p>
              <Link className="orange-link" href="/services">
                Explore grooming options <span>↗</span>
              </Link>
            </div>
          </div>
          <div className="grooming-layout">
            <div className="grooming-photo">
              <img
                src="https://images.unsplash.com/photo-1516734212186-a967f81ad0d7?auto=format&fit=crop&w=1100&q=85"
                alt="Dog receiving professional grooming care"
                loading="lazy"
              />
              <div className="grooming-photo-caption">
                <span>Thoughtful care, nose to tail</span>
                <span>01 / Grooming</span>
              </div>
            </div>
            <div className="grooming-services" role="list">
              <Link className="grooming-service" href="/services" role="listitem">
                <span className="grooming-no">01</span>
                <span className="grooming-detail">
                  <strong>Grooming</strong>
                  <small>Haircuts, styling, and full grooms</small>
                </span>
                <span className="grooming-arrow">↗</span>
              </Link>
              <Link className="grooming-service" href="/services" role="listitem">
                <span className="grooming-no">02</span>
                <span className="grooming-detail">
                  <strong>Bath &amp; spa</strong>
                  <small>De-shedding, deep cleanse, and more</small>
                </span>
                <span className="grooming-arrow">↗</span>
              </Link>
              <Link className="grooming-service" href="/services" role="listitem">
                <span className="grooming-no">03</span>
                <span className="grooming-detail">
                  <strong>Nail &amp; paw care</strong>
                  <small>Nail trims, paw balm, and pawdicures</small>
                </span>
                <span className="grooming-arrow">↗</span>
              </Link>
              <Link className="grooming-service" href="/services" role="listitem">
                <span className="grooming-no">04</span>
                <span className="grooming-detail">
                  <strong>Add-on services</strong>
                  <small>Teeth brushing, de-tangling, fragrance &amp; more</small>
                </span>
                <span className="grooming-arrow">↗</span>
              </Link>
            </div>
          </div>
        </div>
      </section>

      <section className="service-promise" id="ordering" aria-labelledby="promise-title">
        <div className="container">
          <div className="promise-head">
            <div className="eyebrow">Good care, made simpler</div>
            <h2 id="promise-title">
              The details matter.
              <br />
              <em>We make them easier.</em>
            </h2>
            <p>Save on everyday orders, schedule repeat deliveries, and get clear help when an order needs attention.</p>
          </div>
          <div className="promise-list">
            <article className="promise-item">
              <span className="promise-number">01 / ORDERING</span>
              <div className="promise-main">
                <h3>Subscriptions that save.</h3>
                <p>Subscriptions are for savings: get daily discounts on eligible orders with a Prime-style membership for pet essentials. Choose the products that suit your pet and check the membership terms for eligible savings.</p>
                <Link href="/subscriptions" className="orange-link">
                  Explore subscription perks <span>↗</span>
                </Link>
              </div>
              <div className="promise-mark" aria-hidden="true">
                <svg viewBox="0 0 48 48">
                  <path d="M8 13h5l4 20h19l5-14H16" />
                  <circle cx="20" cy="39" r="2" />
                  <circle cx="34" cy="39" r="2" />
                  <path d="M22 7v10m-5-5h10" />
                </svg>
              </div>
            </article>
            <article className="promise-item" id="shipping">
              <span className="promise-number">02 / RESHIP</span>
              <div className="promise-main">
                <h3>Reship everyday essentials.</h3>
                <p>Set up recurring delivery for the products you use every day. Reship is designed to automate repeat purchases, helping keep essentials on schedule without having to remember each reorder.</p>
                <Link href="/subscriptions" className="orange-link">
                  Explore Reship <span>↗</span>
                </Link>
              </div>
              <div className="promise-mark" aria-hidden="true">
                <svg viewBox="0 0 48 48">
                  <path d="M5 12h24v22H5zM29 20h8l7 8v6H29z" />
                  <circle cx="14" cy="36" r="4" />
                  <circle cx="36" cy="36" r="4" />
                  <path d="M34 24h5" />
                </svg>
              </div>
            </article>
            <article className="promise-item" id="delivery">
              <span className="promise-number">03 / DELIVERY GUARANTEE</span>
              <div className="promise-main">
                <h3>Order help when you need it.</h3>
                <p>Need help with a delivery or an order? Find the next step for a missing, delayed, damaged, or incorrect item. Return eligibility and timing depend on the seller&rsquo;s published policy.</p>
                <Link href="/docs" className="orange-link">
                  Get order support <span>↗</span>
                </Link>
              </div>
              <div className="promise-mark" aria-hidden="true">
                <svg viewBox="0 0 48 48">
                  <path d="M24 5 40 11v12c0 10-7 16-16 20C15 39 8 33 8 23V11z" />
                  <path d="m16 24 5 5 11-12" />
                </svg>
              </div>
            </article>
          </div>
        </div>
      </section>
    </div>
  )
}
