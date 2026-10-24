// ---------------------------------------------------------------------------
// /advertise — the advertising landing page (owner directive 2026-10-22).
//
// Content sections carried over from upload/advertising-marketing.html
// (hero + ad-card preview, audience stats, opportunities grid, formats
// feature, quote band, contact CTA).
//
// CHROME: mounted in the (site) group — the GLOBAL header, navigation,
// and footer (DesignChrome) wrap this page like every other public route.
// The reference's private announcement bar, header, and footer were
// removed: the global chrome wins. Palette: white / ink / orange only.
//
// The reference's `#` placeholder hrefs route to the app's real targets —
// the primary CTAs go to the ACTUAL AD PORTAL (/ads).
// ---------------------------------------------------------------------------

import type { Metadata } from "next"
import Link from "next/link"
import { SITE_URL } from "@/lib/site-url"
import { getCurrentUser } from "@/lib/auth/server"
import { getAdvertiserForUser } from "@/lib/ads/advertiser"
import "./advertise.css"

export const metadata: Metadata = {
  title: "Advertising | All About Pawz",
  description:
    "Reach engaged pet parents, caregivers, professionals, and animal lovers across an ecosystem built around better everyday care. Advertise with All About Pawz.",
  alternates: { canonical: `${SITE_URL}/advertise` },
}

export default async function AdvertisePage() {
  // A signed-in visitor never sees a sign-in door: an existing
  // advertiser goes straight to the Ad Center, a signed-in newcomer to
  // onboarding (K1 activation), and only a signed-out visitor is asked
  // to sign in. (The journey walk found the CTAs bounced signed-in
  // users into a redundant second sign-in.)
  const user = await getCurrentUser()
  const advertiser = user
    ? await getAdvertiserForUser(user.id).catch(() => null)
    : null
  const ctaHref = !user ? "/ads/signin" : advertiser ? "/ads" : "/ads/onboarding"
  return (
    <main className="advertise-page">
      <section className="hero">
        <div>
          <div className="eyebrow">All About Pawz · Advertising</div>
          <h1>Be part of the moments that matter.</h1>
          <p>
            Reach engaged pet parents, caregivers, professionals, and animal lovers
            across an ecosystem built around better everyday care.
          </p>
          <div className="buttons">
            <Link className="btn primary" href={ctaHref}>
              Start a conversation
            </Link>
            <a className="btn secondary" href="#opportunities">
              Explore opportunities
            </a>
          </div>
        </div>
        <div className="hero-art" aria-label="Advertising placement preview">
          <div className="ad-card">
            <div className="ad-label">Featured placement</div>
            <h3>Your brand, in context.</h3>
            <div className="fake-lines">
              <span></span>
              <span></span>
              <span></span>
            </div>
            <div className="ad-footer">
              <span>All About Pawz</span>
              <span className="dot"></span>
            </div>
          </div>
        </div>
      </section>

      <section className="section white" id="audience">
        <div className="wrap">
          <div className="section-head">
            <div>
              <div className="eyebrow">A connected audience</div>
              <h2>Show up when people are paying attention.</h2>
            </div>
            <p>
              All About Pawz brings shopping, grooming, veterinary care, learning,
              memberships, and digital tools together in one pet-centered experience.
              Advertising can meet customers closer to the decision—not just the
              impression.
            </p>
          </div>
          <div className="stats">
            <div className="stat">
              <strong>01</strong>
              <span>Pet care ecosystem</span>
            </div>
            <div className="stat">
              <strong>02</strong>
              <span>High-intent moments</span>
            </div>
            <div className="stat">
              <strong>03</strong>
              <span>Multiple touchpoints</span>
            </div>
            <div className="stat">
              <strong>04</strong>
              <span>Context-first storytelling</span>
            </div>
          </div>
        </div>
      </section>

      <section className="section" id="opportunities">
        <div className="wrap">
          <div className="section-head">
            <div>
              <div className="eyebrow">Opportunities</div>
              <h2>More than a banner.</h2>
            </div>
            <p>
              Build campaigns around where your message naturally belongs. From
              discovery to education to action, we can shape an advertising presence
              around your goal.
            </p>
          </div>
          <div className="grid">
            <article className="card">
              <div className="number">01 · DISCOVERY</div>
              <h3>Get noticed.</h3>
              <p>
                Introduce products, services, and ideas to an audience already
                exploring better ways to care for animals.
              </p>
            </article>
            <article className="card dark">
              <div className="number">02 · EDUCATION</div>
              <h3>Teach with purpose.</h3>
              <p>
                Support useful content and learning experiences that help customers
                understand a category, need, or solution.
              </p>
            </article>
            <article className="card orange">
              <div className="number">03 · ACTION</div>
              <h3>Make the next step easy.</h3>
              <p>
                Connect your message to relevant shopping, services, tools, or other
                moments where customers can act.
              </p>
            </article>
          </div>
        </div>
      </section>

      <section className="section white" id="formats">
        <div className="wrap">
          <div className="feature">
            <div className="feature-visual">
              <div className="shape1"></div>
              <div className="shape2"></div>
              <div className="media">
                <small>Campaign idea</small>
                <h3>Content that feels useful, not interruptive.</h3>
              </div>
            </div>
            <div className="feature-copy">
              <div className="eyebrow">Flexible formats</div>
              <h2>Build the right story for your brand.</h2>
              <p>
                Advertising can be shaped around your objective, audience, and
                campaign story. We can explore placements across the All About Pawz
                experience rather than forcing every idea into the same format.
              </p>
              <div className="checks">
                <div className="check">
                  <b>&#10003;</b>
                  <span>Sponsored and branded experiences</span>
                </div>
                <div className="check">
                  <b>&#10003;</b>
                  <span>Content and educational partnerships</span>
                </div>
                <div className="check">
                  <b>&#10003;</b>
                  <span>Relevant onsite placements</span>
                </div>
                <div className="check">
                  <b>&#10003;</b>
                  <span>Campaigns designed around a clear objective</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="wrap">
          <div className="quote">
            <blockquote>
              &ldquo;The best advertising doesn&rsquo;t feel like an interruption. It
              feels like the right information, at the right moment.&rdquo;
            </blockquote>
            <div className="quote-side">
              <div className="kicker">Our approach</div>
              <p>
                We believe brands can add value to the pet-care journey when the
                message is relevant, useful, and thoughtfully placed.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="cta" id="contact">
        <div className="cta-inner">
          <div>
            <div className="eyebrow" style={{ color: "#fff" }}>
              Advertise with us
            </div>
            <h2>Bring us the brief. We&rsquo;ll find the opportunity.</h2>
          </div>
          <div>
            <p>
              Tell us about your brand, audience, campaign goals, and timing. Our
              advertising team can help shape the next step.
            </p>
            <Link className="btn" href={ctaHref}>
              Contact Advertising
            </Link>
          </div>
        </div>
      </section>
    </main>
  )
}
