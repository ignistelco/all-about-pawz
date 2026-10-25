import type { Metadata } from "next"
import { SITE_URL } from "@/lib/site-url"
import "./seller.css"
import SellerApplyForm from "./seller-apply-form"

export const metadata: Metadata = {
  title: "Become a Seller | All About Pawz",
  description:
    "Bring your products and services to a community that puts animals first. Meet new customers, build lasting relationships, and grow your business with All About Pawz.",
  alternates: { canonical: `${SITE_URL}/become-a-seller` },
}

/**
 * /become-a-seller — a NEW route combining two of Jaizon's designs
 * (directive 2026-10-21: combine the two seller pages into one, the
 * same treatment as the grooming partner page):
 *   Primary skeleton — seller-page.html: hero, trust strip, why-sell,
 *     who-can-sell, how-it-works, seller tools, seller fit, the
 *     application section, and the final CTA.
 *   Folded in — become-a-seller.html: more than a storefront, a
 *     sharper way to grow, from application to first sale, and Seller U
 *     (learn the playbook). Where both files cover the same beat
 *     (hero, final CTA), the primary's version carries the page and
 *     the fold-in's unique copy and actions are merged into it.
 * Section numbering from both templates is removed per directive; the
 * headings carry the meaning. Chrome-wrapped: the global header/footer
 * win; the files' own header/footer/announcement bars are not carried.
 * Apply CTAs wire to the real onboarding door
 * (/onboarding?type=business_seller); seller sign-in goes to
 * /access-seller and the seller portal to /seller.
 */
export default function BecomeASellerPage() {
  return (
    <div className="sl-page">
      <div className="sl-main">
        <section className="hero seller-hero">
          <div className="hero-copy">
            <div className="eyebrow">The All About Pawz partner network</div>
            <h1>
              Your business.
              <br />
              <span className="headline-accent">More pawzsibilities.</span>
            </h1>
            <p>
              Bring your products and services to a community that puts
              animals first. Meet new customers, build lasting
              relationships, and grow your business with All About Pawz.
            </p>
            <div className="buttons">
              <a className="btn primary" href="#apply">
                Become a seller <span aria-hidden="true">↗</span>
              </a>
              <a className="btn secondary" href="#how-it-works">
                See how it works
              </a>
            </div>
            <div className="hero-proof">
              <span className="proof-dot"></span>
              <span>Built for pet businesses with big plans</span>
              <span className="proof-divider">/</span>
              <span>One connected ecosystem</span>
            </div>
          </div>
          <div
            className="seller-hero-art"
            aria-label="Illustration of a connected pet marketplace"
          >
            <div className="orbit orbit-one"></div>
            <div className="orbit orbit-two"></div>
            <div className="float-card float-card-top">
              <span className="float-icon">✳</span>
              <div>
                <b>More ways to be found</b>
                <small>Discoverability, built in</small>
              </div>
              <span className="float-arrow">↗</span>
            </div>
            <div className="seller-orb">
              <div className="orb-inner">
                <span className="paw-large">✣</span>
                <span className="orb-label">
                  GOOD THINGS
                  <br />
                  GROW TOGETHER
                </span>
              </div>
            </div>
            <div className="float-card float-card-bottom">
              <span className="avatar-stack">
                <i>●</i>
                <i>●</i>
                <i>●</i>
              </span>
              <div>
                <b>Your next customer</b>
                <small>Could be around the corner</small>
              </div>
            </div>
            <span className="art-spark spark-a">✳</span>
            <span className="art-spark spark-b">✦</span>
            <span className="art-spark spark-c">✳</span>
            <div className="art-caption">A marketplace with heart.</div>
          </div>
        </section>

        <section className="trust-strip">
          <div className="trust-inner">
            <span>MADE FOR PET PEOPLE</span>
            <b>Independent brands</b>
            <i></i>
            <b>Local services</b>
            <i></i>
            <b>Animal-first businesses</b>
            <i></i>
            <b>Growing teams</b>
          </div>
        </section>
      </div>

      <div className="sl-seller">
        <section className="seller-section">
          <div className="container">
            <aside className="seller-hero-card">
              <div>
                <p className="eyebrow">The seller opportunity</p>
                <h2>More than a storefront.</h2>
                <p>
                  Build your presence, manage your products, and reach
                  customers through an ecosystem designed around pets and
                  the people who care for them.
                </p>
              </div>
              <div className="seller-stat">
                <span>Built for</span>
                <strong>Pet-first brands</strong>
              </div>
            </aside>
          </div>
        </section>
      </div>

      <div className="sl-main">
        <section className="section white" id="why-sell">
          <div className="wrap">
            <div className="section-head">
              <div>
                <div className="eyebrow">A better place to grow</div>
                <h2>Good businesses deserve to be discovered.</h2>
              </div>
              <p>
                You’ve built something worth sharing. All About Pawz helps
                bring your products, expertise, and services into one
                pet-focused destination—so customers can discover what you
                do and come back for more.
              </p>
            </div>
            <div className="benefit-grid">
              <article className="benefit-card benefit-featured">
                <div className="benefit-symbol">↗</div>
                <div className="module-number">REACH</div>
                <h3>Find your people.</h3>
                <p>
                  Put your business in front of customers already looking
                  for ways to care for the animals they love.
                </p>
                <span className="card-underline"></span>
              </article>
              <article className="benefit-card">
                <div className="benefit-symbol teal-symbol">◎</div>
                <div className="module-number">PRESENCE</div>
                <h3>Show what makes you different.</h3>
                <p>
                  Give your brand a home where your products, services,
                  and story can shine.
                </p>
                <span className="card-underline"></span>
              </article>
              <article className="benefit-card">
                <div className="benefit-symbol">⌁</div>
                <div className="module-number">CONNECTION</div>
                <h3>Build lasting relationships.</h3>
                <p>
                  Create a smoother path from first discovery to repeat
                  customers and long-term loyalty.
                </p>
                <span className="card-underline"></span>
              </article>
            </div>
          </div>
        </section>
      </div>

      <div className="sl-seller">
        <section className="seller-section">
          <div className="container">
            <div className="seller-section-head">
              <p className="eyebrow">Why sell with us</p>
              <h2>A sharper way to grow your pet business.</h2>
              <p>
                Put your products in front of a relevant audience while
                keeping the tools and experience simple enough to actually
                use.
              </p>
            </div>
            <div className="seller-benefits">
              <article className="seller-benefit">
                <div className="num">REACH</div>
                <h3>Meet the right customers.</h3>
                <p>
                  Show up where pet owners are already looking for
                  products, services, ideas, and better ways to care for
                  their animals.
                </p>
              </article>
              <article className="seller-benefit">
                <div className="num">CONTROL</div>
                <h3>Your brand, your catalog.</h3>
                <p>
                  Present your products with a storefront experience that
                  keeps your identity visible while making discovery
                  easier for customers.
                </p>
              </article>
              <article className="seller-benefit">
                <div className="num">GROWTH</div>
                <h3>Built to scale with you.</h3>
                <p>
                  Start with the essentials and grow into the tools,
                  education, and seller resources you need as your
                  business develops.
                </p>
              </article>
            </div>
          </div>
        </section>
      </div>

      <div className="sl-main">
        <section className="section sage-section" id="who-can-sell">
          <div className="wrap">
            <div className="section-head">
              <div>
                <div className="eyebrow">
                  Your kind of business belongs here
                </div>
                <h2>Big-hearted businesses. All kinds.</h2>
              </div>
              <p>
                Whether you make, sell, care, or advise, there’s room for
                businesses that help animals live happier, healthier lives.
              </p>
            </div>
            <div className="category-grid">
              <article className="category-card category-products">
                <div className="category-art product-art">
                  <span className="product-bottle bottle-one"></span>
                  <span className="product-bottle bottle-two"></span>
                  <span className="product-ball"></span>
                  <span className="product-star">✳</span>
                </div>
                <div className="category-content">
                  <span className="category-count">PRODUCTS</span>
                  <h3>Products with purpose.</h3>
                  <p>
                    Pet essentials, toys, accessories, nutrition, and
                    thoughtful finds.
                  </p>
                  <a href="#apply" className="text-link">
                    Sell products <span>↗</span>
                  </a>
                </div>
              </article>
              <article className="category-card category-services">
                <div className="category-art service-art">
                  <div className="service-ring"></div>
                  <span className="service-paw">✣</span>
                  <span className="service-plus">+</span>
                </div>
                <div className="category-content">
                  <span className="category-count">SERVICES</span>
                  <h3>Care that makes a difference.</h3>
                  <p>
                    Grooming, veterinary care, wellness, training, and
                    other trusted services.
                  </p>
                  <a href="#apply" className="text-link">
                    Offer services <span>↗</span>
                  </a>
                </div>
              </article>
              <article className="category-card category-brands">
                <div className="category-art brand-art">
                  <div className="brand-window">
                    <span>
                      YOUR
                      <br />
                      BRAND
                    </span>
                    <b>✳</b>
                  </div>
                  <span className="brand-spark">✦</span>
                </div>
                <div className="category-content">
                  <span className="category-count">SPECIALISTS</span>
                  <h3>Expertise worth sharing.</h3>
                  <p>
                    Specialty retailers, makers, pet-care professionals,
                    and niche experts.
                  </p>
                  <a href="#apply" className="text-link">
                    Join the network <span>↗</span>
                  </a>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section className="section white" id="how-it-works">
          <div className="wrap">
            <div className="section-head">
              <div>
                <div className="eyebrow">Simple by design</div>
                <h2>From application to animal-loving customers.</h2>
              </div>
              <p>
                A clear path to get started. Tell us about your business,
                work through onboarding, and prepare your presence for the
                Pawz community.
              </p>
            </div>
            <div className="steps-line">
              <article className="step-card">
                <div className="step-icon">↗</div>
                <h3>Tell us your story.</h3>
                <p>
                  Share your business details, what you offer, and what
                  makes you special.
                </p>
                <span className="step-connector"></span>
              </article>
              <article className="step-card">
                <div className="step-icon">◌</div>
                <h3>Get set up.</h3>
                <p>
                  Work through the seller onboarding steps and provide the
                  details your business needs.
                </p>
                <span className="step-connector"></span>
              </article>
              <article className="step-card">
                <div className="step-icon">✳</div>
                <h3>Build your presence.</h3>
                <p>
                  Prepare your listings or service information so customers
                  understand what you offer.
                </p>
                <span className="step-connector"></span>
              </article>
              <article className="step-card">
                <div className="step-icon">♡</div>
                <h3>Grow relationships.</h3>
                <p>
                  Help customers discover your business and give them
                  reasons to return.
                </p>
              </article>
            </div>
          </div>
        </section>
      </div>

      <div className="sl-seller">
        <section className="seller-section alt">
          <div className="container">
            <div className="seller-process">
              <div>
                <div className="seller-section-head">
                  <p className="eyebrow">How it works</p>
                  <h2>From application to first sale.</h2>
                  <p>
                    A clear path keeps the onboarding process focused. Get
                    approved, set up your shop, and start building your
                    presence.
                  </p>
                </div>
                <div className="process-list">
                  <div className="process-row">
                    <div>
                      <h3>Apply to sell</h3>
                      <p>
                        Tell us about your business, your products, and
                        what you bring to the marketplace.
                      </p>
                    </div>
                  </div>
                  <div className="process-row">
                    <div>
                      <h3>Build your storefront</h3>
                      <p>
                        Complete your seller profile, add your catalog,
                        and make your brand easy to understand.
                      </p>
                    </div>
                  </div>
                  <div className="process-row">
                    <div>
                      <h3>Go live</h3>
                      <p>
                        Publish your products and begin reaching customers
                        through the All About Pawz ecosystem.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
              <aside className="process-card">
                <h3>Simple by design.</h3>
                <p>
                  We believe seller onboarding should feel like a
                  launchpad, not a maze. Everything starts with a clear
                  application and a strong storefront.
                </p>
              </aside>
            </div>
          </div>
        </section>
      </div>

      <div className="sl-main">
        <section className="section dark-section" id="seller-tools">
          <div className="wrap">
            <div className="seller-tools-grid">
              <div className="seller-tools-copy">
                <div className="eyebrow">Your business, connected</div>
                <h2>Spend less time piecing it together.</h2>
                <p>
                  All About Pawz is building a connected ecosystem for the
                  pet-care journey. Your seller experience is part of a
                  bigger picture—bringing discovery, commerce, services,
                  and support closer together.
                </p>
                <a className="btn light-btn" href="#apply">
                  Explore seller onboarding <span aria-hidden="true">↗</span>
                </a>
              </div>
              <div className="tools-visual">
                <div className="tool-node node-center">
                  <span>✣</span>
                  <b>
                    YOUR
                    <br />
                    BUSINESS
                  </b>
                </div>
                <div className="tool-node node-one">
                  <span>▤</span>
                  <b>Listings</b>
                  <small>Showcase your offer</small>
                </div>
                <div className="tool-node node-two">
                  <span>♡</span>
                  <b>Customers</b>
                  <small>Build relationships</small>
                </div>
                <div className="tool-node node-three">
                  <span>↗</span>
                  <b>Discovery</b>
                  <small>Be easier to find</small>
                </div>
                <div className="tool-node node-four">
                  <span>⌁</span>
                  <b>Support</b>
                  <small>Help when you need it</small>
                </div>
                <svg
                  className="connectors"
                  viewBox="0 0 500 420"
                  role="presentation"
                  aria-hidden="true"
                >
                  <path d="M250 210 L115 95 M250 210 L385 95 M250 210 L115 325 M250 210 L385 325" />
                </svg>
                <span className="tools-note">ONE CONNECTED COMMUNITY</span>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div className="sl-seller">
        <section className="seller-section" id="seller-u">
          <div className="container">
            <div className="seller-platform">
              <div className="platform-panel">
                <div>
                  <p className="eyebrow">Seller U</p>
                  <h2>Learn the playbook.</h2>
                  <p>
                    Resources and guidance to help you build a stronger
                    seller presence and get more from the platform.
                  </p>
                </div>
                <a className="seller-btn" href="/seller">
                  Explore Seller U
                </a>
              </div>
              <div className="platform-copy">
                <h3>Tools are only useful when you know how to use them.</h3>
                <p>
                  Seller U gives you a dedicated place to learn, prepare,
                  and keep improving as your business grows.
                </p>
                <div className="platform-points">
                  <div>Getting your storefront ready</div>
                  <div>Product presentation and merchandising</div>
                  <div>Growing your seller presence</div>
                  <div>Best practices and ongoing education</div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      <div className="sl-main">
        <section className="section white" id="seller-fit">
          <div className="wrap">
            <div className="section-head">
              <div>
                <div className="eyebrow">A community built on care</div>
                <h2>Good for your business. Better for pets.</h2>
              </div>
              <p>
                We believe the best pet-care ecosystem is one where trusted
                businesses can thrive and customers can make more informed
                choices for the animals in their lives.
              </p>
            </div>
            <div className="values-grid">
              <article className="value-card">
                <h3>Care comes first.</h3>
                <p>
                  Put animal wellbeing at the center of the products and
                  services you provide.
                </p>
              </article>
              <article className="value-card">
                <h3>Trust is earned.</h3>
                <p>
                  Be clear about what you offer and create an experience
                  customers can feel good about.
                </p>
              </article>
              <article className="value-card">
                <h3>Growth is shared.</h3>
                <p>
                  Join a wider community of businesses working toward
                  better outcomes for pets and people.
                </p>
              </article>
            </div>
          </div>
        </section>

        <section className="section application-section" id="apply">
          <div className="wrap application-wrap">
            <div className="application-intro">
              <div className="eyebrow">Your next chapter starts here</div>
              <h2>Let’s get your business out there.</h2>
              <p>
                Tell us a little about your business to start the seller
                conversation. We’ll use these details to understand your
                fit and next steps.
              </p>
              <div className="application-aside">
                <span className="aside-mark">✳</span>
                <div>
                  <b>Made for the pet community.</b>
                  <small>
                    One more good business can make a big difference.
                  </small>
                </div>
              </div>
            </div>
            <SellerApplyForm />
          </div>
        </section>

        <section className="cta seller-cta" id="contact">
          <div className="cta-inner">
            <div>
              <div className="eyebrow" style={{ color: "#fff" }}>
                All About Pawz partners
              </div>
              <h2>Let’s make more good things happen for pets.</h2>
            </div>
            <div>
              <p>
                Have a question before applying? Start a conversation with
                our team and take the next step at your pace.
              </p>
              <p>
                Start your seller application or sign in if you already
                have an account.
              </p>
              <div className="buttons">
                <a className="btn" href="#apply">
                  Become a Seller
                </a>
                <a className="btn" href="mailto:partners@allaboutpawz.com">
                  Talk to our team <span aria-hidden="true">↗</span>
                </a>
                <a className="btn" href="/access-seller">
                  Login
                </a>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
