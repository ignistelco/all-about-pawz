import type { Metadata } from "next"
import Link from "next/link"
import { SITE_URL } from "@/lib/site-url"
import { listBathClubPlans, type BathClubPlan } from "@/lib/subscriptions"
import "./subscriptions.css"

// ---------------------------------------------------------------------------
// /subscriptions — Subscription Perks: the PAWfection Bath Club page.
// Face = exact conversion of subscription_perks.html (owner-supplied,
// 2026-10-21): mockup chrome replaced by the repo DesignChrome; sections,
// copy and classes carried over. The money facts stay live: plan prices,
// includes and excludes render from subscription_plans via
// listBathClubPlans (the catalog the club actually runs on), and Join
// routes to the real membership door (/customer/orders/subscriptions,
// backed by /api/subscriptions/checkout). XL (71+ lbs) is a custom
// quote — the card routes to the salon phone, as before.
// ---------------------------------------------------------------------------

// BUILD-ZERO (owner doctrine, 2026-10-23): listBathClubPlans() reads the
// club's plans from the database on every render — a page whose render
// path reads the DB must not sit in the build's static-generation set.
// Renders on demand.
export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "PAWfection Bath Club | All About Pawz",
  description:
    "A monthly bath membership designed to keep your dog clean, fresh, brushed, and PAWfection-ready — up to 4 baths and blowouts a month, one dog per membership.",
  alternates: { canonical: `${SITE_URL}/subscriptions` },
}

const JOIN_HREF = "/customer/orders/subscriptions"
const money = (cents: number) => `$${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`

export default async function SubscriptionsPage() {
  const plans = await listBathClubPlans().catch(() => [] as BathClubPlan[])
  const priced = plans.filter((p) => p.monthlyPriceCents != null)
  const xl = plans.find((p) => p.monthlyPriceCents == null)
  const featured = plans.find((p) => p.sizeTier === "MEDIUM") ?? plans[0]

  return (
    <div className="subs-scope">
      <section className="hero">
        <div className="container">
          <p className="eyebrow">PAWfection Bath Club</p>
          <h1>Fresh looks.<br /><em>Every week.</em></h1>
          <p className="hero-copy">
            A monthly bath membership designed to keep your dog clean, fresh, brushed, and PAWfection-ready without paying for every visit.
          </p>
          <a className="btn" href="#pricing">Choose a membership</a>
        </div>
      </section>

      <section className="section" id="membership">
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">The club</p>
              <h2>Care that comes<br />back around.</h2>
            </div>
            <p>Membership includes up to one bath per week, with a maximum of four visits per month. One dog per membership.</p>
          </div>
          <div className="pricing" id="pricing">
            {priced.map((plan) => (
              <article key={plan.id} className={`price-card${plan.sizeTier === "MEDIUM" ? " featured" : ""}`}>
                <span className="price-label">{plan.sizeLabel} · {plan.weightRange}</span>
                <h3>{plan.sizeLabel} Pawz</h3>
                <div className="price">{money(plan.monthlyPriceCents!)} <small>/ month</small></div>
                <div className="price-rule">Up to {plan.visitsPerMonth} baths + blowouts</div>
                <ul>
                  {plan.includes.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
                <Link className="btn" href={JOIN_HREF}>Join the Club</Link>
              </article>
            ))}
          </div>

          {xl && (
            <div className="custom">
              <div>
                <h3>71+ lbs? Let&apos;s make it personal.</h3>
                <p>Custom pricing is based on breed, coat, and labor.</p>
              </div>
              <a className="btn secondary" href="tel:+19017221114">Ask about 71+ lbs</a>
            </div>
          )}
        </div>
      </section>

      {featured && (
        <section className="included" id="included">
          <div className="container">
            <div className="included-grid">
              <div>
                <p className="eyebrow">Every membership bath</p>
                <h2>The clean,<br />simple stuff<br />that matters.</h2>
              </div>
              <div className="included-list">
                {featured.includes.map((item, i) => (
                  <div className="item" key={item}><b>{String(i + 1).padStart(2, "0")}</b><span>{item}</span></div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {featured && featured.excludes.length > 0 && (
        <section className="section notincluded">
          <div className="container">
            <div className="note-grid">
              <div>
                <p className="eyebrow">Good to know</p>
                <h2>Some services need a little more time.</h2>
                <p>Membership baths are built around routine bath and blowout care. Services that require additional labor are not included in the monthly membership.</p>
              </div>
              <div className="not-list">
                {featured.excludes.map((item) => (
                  <div className="not-item" key={item}>{item}</div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="rules" id="faq">
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">Membership details</p>
              <h2>Simple rules.<br />Better routines.</h2>
            </div>
          </div>
          <div className="rulegrid">
            <div className="rule"><span>01</span><h3>Appointments</h3><p>Appointments are required.</p></div>
            <div className="rule"><span>02</span><h3>One dog</h3><p>One dog per membership.</p></div>
            <div className="rule"><span>03</span><h3>No rollover</h3><p>Unused visits do not roll over.</p></div>
            <div className="rule"><span>04</span><h3>Coat condition</h3><p>Matting and excessive labor may require additional charges.</p></div>
          </div>
        </div>
      </section>

      <section className="cta" id="join">
        <div className="container">
          <p className="eyebrow">Ready when you are</p>
          <h2>Make clean a <em>monthly habit.</em></h2>
          <p>Choose the membership that fits your dog&apos;s size and start building a better grooming routine.</p>
          <Link className="btn" href={JOIN_HREF}>Join PAWfection Bath Club</Link>
        </div>
      </section>
    </div>
  )
}
