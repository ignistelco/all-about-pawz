// ---------------------------------------------------------------------------
// /advertise — the advertising landing page (owner directive 2026-10-20).
//
// Pixel-for-pixel reproduction of upload/advertising-marketing.html:
// announcement bar, sticky header, hero + ad-card preview, audience stats,
// opportunities grid, formats feature, quote band, contact CTA, and the
// site footer — every value, section, and string carried over verbatim.
//
// The reference's `#` placeholder hrefs are wired to the app's real routes
// (the same targets the live site chrome uses); in-page anchors (#contact,
// #opportunities, #audience, #formats) and the mailto CTA are exactly as
// the reference specifies.
//
// Mounted in the (marketing) group, bare — like the landing page, this
// design carries its OWN chrome, so it must not be wrapped in SiteChrome.
// ---------------------------------------------------------------------------

import type { Metadata } from "next"
import Link from "next/link"
import { SITE_URL } from "@/lib/site-url"
import "./advertise.css"

export const metadata: Metadata = {
  title: "Advertising | All About Pawz",
  description:
    "Reach engaged pet parents, caregivers, professionals, and animal lovers across an ecosystem built around better everyday care. Advertise with All About Pawz.",
  alternates: { canonical: `${SITE_URL}/advertise` },
}

export default function AdvertisePage() {
  return (
    <div className="advertise-page">
      <div className="announcement">
        Advertising with All About Pawz · Put your brand where pet care decisions happen
      </div>

      <header>
        <nav className="nav">
          <Link className="brand" href="/">
            <span className="brand-mark">p</span>
            <span>all about pawz.</span>
          </Link>
          <div className="navlinks">
            <a href="#opportunities">Opportunities</a>
            <a href="#audience">Audience</a>
            <a href="#formats">Formats</a>
            <a href="#contact" className="nav-cta">
              Advertise With Us
            </a>
          </div>
        </nav>
      </header>

      <main>
        <section className="hero">
          <div>
            <div className="eyebrow">All About Pawz · Advertising</div>
            <h1>Be part of the moments that matter.</h1>
            <p>
              Reach engaged pet parents, caregivers, professionals, and animal lovers
              across an ecosystem built around better everyday care.
            </p>
            <div className="buttons">
              <a className="btn primary" href="#contact">
                Start a conversation
              </a>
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
              <a className="btn" href="mailto:advertising@allaboutpawz.com">
                Contact Advertising
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer>
        <div className="footer-top">
          <div className="footer-brand">
            <Link className="brand" href="/">
              <span className="brand-mark">p</span>
              <span>all about pawz.</span>
            </Link>
            <p>A global marketplace for the animals who make life better.</p>
          </div>
          <div className="footer-col">
            <h4>Support</h4>
            <Link href="/feedback">Open a Ticket</Link>
            <Link href="/policies/refunds-returns">Start a Return</Link>
            <Link href="/feedback">Leave Feedback</Link>
            <Link href="/docs">Find Help</Link>
            <Link href="/partners">Partner Directory</Link>
          </div>
          <div className="footer-col">
            <h4>Services</h4>
            <Link href="/book/appointment">Book Grooming</Link>
            <Link href="/book/vet">Book Veterinary Care</Link>
            <Link href="/telemed">AI Teletriage</Link>
          </div>
          <div className="footer-col">
            <h4>Shop</h4>
            <Link href="/subscriptions">Subscription Perks</Link>
            <Link href="/shop">Shop by Animal</Link>
            <Link href="/gift-cards">Gift Cards</Link>
            <Link href="/offers">Promo</Link>
            <Link href="/pet-insurance">Pet Insurance</Link>
          </div>
          <div className="footer-col">
            <h4>Partners</h4>
            <Link href="/seller">Become a Seller</Link>
            <Link href="/veterinary-partners">Become a Veterinary Partner</Link>
            <Link href="/partners/grooming">Become a Grooming Partner</Link>
            <Link href="/partners/pharmacy">Become a Pharmacy Partner</Link>
          </div>
          <div className="footer-col">
            <h4>Education</h4>
            <Link href="/learn">Enroll in Pawzsly U</Link>
            <Link href="/pawzsly-u">Pet Education Center</Link>
            <Link href="/pawzsly-u">Pet – Care Blog</Link>
          </div>
          <div className="footer-col">
            <h4>Corporate</h4>
            <Link href="/about">About Us</Link>
            <Link href="/docs/help/contact/contact-us">Investors</Link>
            <Link href="/policies/sustainability">Sustainability</Link>
            <a href="#contact">Advertise With Us</a>
            <Link href="/policies">Legal</Link>
            <Link href="/developers">Developers</Link>
          </div>
        </div>
        <div className="footer-bottom">
          <div>© 2026 All About Pawz</div>
          <div>
            <span>Privacy</span>
            <span>Accessibility</span>
            <span>Legal</span>
          </div>
        </div>
      </footer>
    </div>
  )
}
