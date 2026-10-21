import type { Metadata } from "next"
import Link from "next/link"
import { AboutNewsletter } from "@/components/site/AboutNewsletter"
import "./about.css"

// ---------------------------------------------------------------------------
// /about — the owner's uploaded about-us.html, implemented in full
// (2026-10-21). This REPLACES the retired salon-themed About page:
// no brown, no gold, none of the old page survives. His sections,
// copy, and inline SVG artwork render as designed, wrapped in the
// site chrome (the current logo and footer win — his private
// header/footer are not rendered; his header's links ride in an
// on-page subnav). The newsletter form posts to the real
// /api/cms/newsletter path; every link routes to a real page.
// ---------------------------------------------------------------------------

export const metadata: Metadata = {
  title: "About Us | All About Pawz",
  description:
    "The story of All About Pawz — from a love of grooming in Memphis, Tennessee to a national marketplace built around the animals who make life better.",
}

export default function AboutPage() {
  return (
    <div className="about-page">
      {/* On-page navigation — his header's links, under the global
          header (the site logo and header win). */}
      <div className="subnav">
        <div className="container subnav-in">
          <nav className="navlinks" aria-label="On-page">
            <Link href="/shop">Shop</Link>
            <Link href="/services">Book Care</Link>
            <Link href="/learn">Learn</Link>
            <Link href="/about">About</Link>
          </nav>
          <Link className="search-link" href="/shop">
            Explore
          </Link>
        </div>
      </div>

      <section className="hero">
        <div className="container hero-grid">
          <div>
            <p className="eyebrow">About All About Pawz</p>
            <h1>
              Built from a love of <em>pets.</em>
            </h1>
            <p className="hero-copy">
              What started with grooming, a pair of caring hands, and a deep belief that pets
              deserve better is growing into a marketplace built for the people who love them —
              in Memphis, across the country, and eventually around the world.
            </p>
          </div>
          <aside className="hero-note">
            <strong>Every good story starts with care.</strong>
            <p>
              We began by taking care of pets one appointment at a time. Today, we&apos;re
              building the place where pet parents can discover care, services, products, and
              trusted partners in one connected experience.
            </p>
          </aside>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">Where it began</p>
              <h2>
                Memphis was the <em>beginning.</em>
              </h2>
            </div>
            <p>
              Before there was a marketplace, there was the simple work of caring for animals
              well — listening to pet parents, learning every personality, and making every
              visit feel safe, calm, and special.
            </p>
          </div>

          <div className="origin-grid">
            <article className="story-card">
              <div className="icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <path d="M7 10c-2.2-3.2.3-6.2 2.3-3.9L12 9l2.7-2.9C16.7 3.8 19.2 6.8 17 10c-1.2 1.8-2.7 2.4-5 2.4S8.2 11.8 7 10Z" />
                  <path d="M5.5 14.5c-1.4 1.8-.6 4.5 1.7 4.5 1.7 0 2.6-1.1 3.8-1.1s2.1 1.1 3.8 1.1c2.3 0 3.1-2.7 1.7-4.5" />
                </svg>
              </div>
              <div className="num">01 / ORIGIN</div>
              <h3>Grooming came first.</h3>
              <p>
                Our roots are in hands-on grooming and the belief that a grooming visit should
                be more than a transaction. It should be an experience built around comfort,
                trust, patience, and the individual animal in front of us.
              </p>
            </article>

            <article className="story-card dark">
              <div className="icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <path d="M12 21s-7-4.4-7-10.2C5 7.6 7.1 5 9.8 5c1.5 0 2.6.7 3.2 1.8C13.6 5.7 14.7 5 16.2 5 18.9 5 21 7.6 21 10.8 21 16.6 12 21 12 21Z" />
                </svg>
              </div>
              <div className="num">02 / BELIEF</div>
              <h3>Pets are family.</h3>
              <p>
                That sounds simple. It changes everything. It changes how we handle a nervous
                dog, how we build a storefront, how we choose partners, and how we think about
                the people who trust us with the animals they love.
              </p>
            </article>

            <article className="story-card orange">
              <div className="icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <path d="M4 19h16" />
                  <path d="M6 16V8" />
                  <path d="M12 16V5" />
                  <path d="M18 16v-9" />
                  <path d="m4 11 4-3 4 2 6-5" />
                </svg>
              </div>
              <div className="num">03 / EXPANSION</div>
              <h3>From local care to a bigger idea.</h3>
              <p>
                We saw the same opportunity everywhere: pet parents deserve one trusted place
                to discover products, grooming, veterinary care, pharmacy services, education,
                and the people behind them.
              </p>
            </article>

            <article className="story-card">
              <div className="icon" aria-hidden="true">
                <svg viewBox="0 0 24 24">
                  <circle cx="12" cy="12" r="8.5" />
                  <path d="M3.8 12h16.4M12 3.5c2.2 2.3 3.4 5.1 3.4 8.5s-1.2 6.2-3.4 8.5c-2.2-2.3-3.4-5.1-3.4-8.5s1.2-6.2 3.4-8.5Z" />
                </svg>
              </div>
              <div className="num">04 / THE MARKETPLACE</div>
              <h3>Memphis is our starting point. The world is the horizon.</h3>
              <p>
                We are building a national marketplace with a global ambition: connect pet
                lovers with better choices, better care, and trusted businesses wherever they
                are.
              </p>
            </article>
          </div>
        </div>
      </section>

      <section className="section alt">
        <div className="container big-story">
          <div>
            <p className="eyebrow">A note from the heart</p>
            <p className="story-quote">
              “We don&apos;t just love <em>pets.</em> We build around the people who love them.”
            </p>
          </div>
          <div className="story-body">
            <p>
              Every part of All About Pawz comes back to a real relationship: a pet and the
              person who cares for them. That is why our experience is designed to feel
              connected instead of fragmented.
            </p>
            <p>
              Shop something thoughtful. Find a groomer. Talk to a veterinary professional.
              Discover a pharmacy. Learn something new. Meet a trusted partner. The goal is
              simple — make the next step easier while keeping the love at the center.
            </p>
            <p>We are proud of where we started, and even more excited about where this can go.</p>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">What we believe</p>
              <h2>
                Our standards are <em>personal.</em>
              </h2>
            </div>
            <p>
              These aren&apos;t words on a wall. They&apos;re the principles we want people to
              feel in every interaction with All About Pawz.
            </p>
          </div>

          <div className="values">
            <article className="value">
              <div className="icon">
                <svg viewBox="0 0 24 24">
                  <path d="M12 20s-7-4.2-7-10.1C5 6.8 7.2 4 10 4c1.1 0 2 .5 2 1.7C12 4.5 12.9 4 14 4c2.8 0 5 2.8 5 5.9C19 15.8 12 20 12 20Z" />
                </svg>
              </div>
              <span>01 / CARE</span>
              <h3>Lead with empathy.</h3>
              <p>Every animal is different. Every pet parent deserves to be heard.</p>
            </article>
            <article className="value">
              <div className="icon">
                <svg viewBox="0 0 24 24">
                  <path d="M4 12.5 9 17l11-11" />
                  <circle cx="12" cy="12" r="9" />
                </svg>
              </div>
              <span>02 / TRUST</span>
              <h3>Earn confidence.</h3>
              <p>Be clear, responsible, and worthy of the trust people place in us.</p>
            </article>
            <article className="value">
              <div className="icon">
                <svg viewBox="0 0 24 24">
                  <path d="M12 4v16M5 9h14M7 20h10" />
                  <path d="M5 9 2.8 13h4.4L5 9ZM19 9l-2.2 4h4.4L19 9Z" />
                </svg>
              </div>
              <span>03 / QUALITY</span>
              <h3>Make it better.</h3>
              <p>From care to commerce, we keep raising the standard for the experience.</p>
            </article>
            <article className="value">
              <div className="icon">
                <svg viewBox="0 0 24 24">
                  <path d="M4 12c4-7 12-7 16 0-4 7-12 7-16 0Z" />
                  <circle cx="12" cy="12" r="2.5" />
                </svg>
              </div>
              <span>04 / CURIOSITY</span>
              <h3>Keep discovering.</h3>
              <p>There is always something new to learn about animals, care, and the people who love them.</p>
            </article>
          </div>
        </div>
      </section>

      <section className="section alt">
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">Our evolution</p>
              <h2>
                One local idea. A <em>bigger mission.</em>
              </h2>
            </div>
            <p>
              We&apos;re building deliberately — keeping the intimacy of a local pet-care
              business while creating the infrastructure of a modern marketplace.
            </p>
          </div>

          <div className="timeline">
            <article className="milestone">
              <div className="year">01 / MEMPHIS, TN</div>
              <h3>Start with care.</h3>
              <p>
                Hands-on grooming taught us what pet parents value most: safety, trust,
                communication, consistency, and genuine affection for the animals in our care.
              </p>
            </article>
            <article className="milestone">
              <div className="year">02 / NATIONAL</div>
              <h3>Connect the ecosystem.</h3>
              <p>
                Expand beyond one service into a marketplace that brings together products,
                grooming, veterinary care, pharmacy, education, and trusted partners.
              </p>
            </article>
            <article className="milestone">
              <div className="year">03 / GLOBAL</div>
              <h3>Serve pet lovers everywhere.</h3>
              <p>
                Build technology, partnerships, and experiences that can travel — while
                preserving the human warmth that started it all.
              </p>
            </article>
          </div>
        </div>
      </section>

      <section className="mission">
        <div className="container mission-grid">
          <div>
            <p className="eyebrow">Our mission</p>
            <h2>
              Make life better for the animals who make <em>life better.</em>
            </h2>
          </div>
          <div className="mission-copy">
            <p>
              All About Pawz exists to make pet care and pet life feel more connected. We want
              to make discovery easier, trusted care easier to find, and great businesses
              easier to support.
            </p>
            <div className="mission-points">
              <div className="mission-point">
                <b>01</b>
                <span>Put animals and their people at the center.</span>
              </div>
              <div className="mission-point">
                <b>02</b>
                <span>Build a marketplace people can trust.</span>
              </div>
              <div className="mission-point">
                <b>03</b>
                <span>Help great pet businesses grow.</span>
              </div>
              <div className="mission-point">
                <b>04</b>
                <span>Take a Memphis-born idea to the world.</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="cta">
        <div className="container cta-grid">
          <div>
            <p className="eyebrow" style={{ color: "#fff0e9" }}>
              Come be part of it
            </p>
            <h2>For the pets. For the people. For what&apos;s next.</h2>
            <p>
              Explore the marketplace, discover care, or learn more about the people and
              partners helping build All About Pawz.
            </p>
          </div>
          <Link className="btn" href="/shop">
            Explore All About Pawz ↗
          </Link>
        </div>
      </section>

      <section className="newsletter">
        <div className="container newsletter-grid">
          <div>
            <h2>Good things for good companions.</h2>
            <p>Care ideas, new discoveries, and updates from All About Pawz.</p>
          </div>
          <AboutNewsletter />
        </div>
      </section>
    </div>
  )
}
