import type { Metadata } from "next"
import { SITE_URL } from "@/lib/site-url"
import { DnsmpiHubCard } from "@/components/site/islands/dnsmpi-hub-card"
import "./opt-out.css"

export const metadata: Metadata = {
  title: "Opt-Out & Request Center | All About Pawz",
  description:
    "Use the All About Pawz Request Center to find the right path for a removal, opt-out, privacy request, or marketplace concern.",
  alternates: { canonical: `${SITE_URL}/opt-out` },
}

/**
 * /opt-out from Jaizon's platform-opt-out-center.html: chrome-wrapped
 * (the global header/footer win — his announcement, header and footer
 * never render), his seven pathway cards routed to the dedicated form
 * pages, each of which files into the Support Desk via /api/opt-out.
 */
export default function OptOutCenterPage() {
  return (
    <div className="optout-page">
      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow">A clear path for every request</div>
          <h1>
            Your request.
            <br />
            Your terms.
          </h1>
          <p>
            Use the All About Pawz Request Center to find the right path for a removal, opt-out,
            privacy request, or marketplace concern. Each request type has its own focused process,
            so you only see the questions relevant to your situation.
          </p>
        </div>
        <aside className="hero-aside">
          <div className="kicker">Start here</div>
          <p>
            Choose the option that best describes what you need. If you are reporting a seller or
            listing that may be unauthorized or in violation of brand rights, there is a dedicated
            path for that, too.
          </p>
          <a className="text-link" href="#request-paths">
            Explore request types <span aria-hidden="true">↗</span>
          </a>
        </aside>
      </section>

      <section className="pathways" id="request-paths">
        <div className="wrap">
          <div className="section-head">
            <div>
              <div className="eyebrow">Select your pathway</div>
              <h2>
                Different needs.
                <br />
                Purpose-built processes.
              </h2>
            </div>
            <p>
              Choose a category to continue to its dedicated form. Each pathway can collect the
              specific details and evidence needed for that type of request.
            </p>
          </div>
          <div className="path-grid">
            <a className="path-card" href="/opt-out/brand-or-product" aria-label="Continue to brand or product opt-out">
              <div className="path-top">
                <span className="path-number">01 / MARKETPLACE</span>
                <span className="path-icon">
                  <svg viewBox="0 0 24 24">
                    <path d="M4 8h16l-1 12H5L4 8Z" />
                    <path d="M8 8a4 4 0 0 1 8 0M9 12v1m6-1v1" />
                  </svg>
                </span>
              </div>
              <h3>Brand or product removal</h3>
              <p>
                For manufacturers, brand owners, and authorized representatives requesting removal
                of a brand or product listing.
              </p>
              <span className="card-link">
                Brand opt-out form <span>↗</span>
              </span>
            </a>
            <a className="path-card" href="/opt-out/report-a-listing" aria-label="Continue to report a seller or listing">
              <div className="path-top">
                <span className="path-number">02 / BRAND PROTECTION</span>
                <span className="path-icon">
                  <svg viewBox="0 0 24 24">
                    <path d="M12 3 21 7v5c0 5-3.5 8-9 9-5.5-1-9-4-9-9V7l9-4Z" />
                    <path d="M12 8v5m0 3h.01" />
                  </svg>
                </span>
              </div>
              <h3>Report a seller or listing</h3>
              <p>
                Flag a seller or product you believe is unauthorized, misrepresented, counterfeit,
                or otherwise violating your brand rights or platform rules.
              </p>
              <span className="card-link">
                Report a concern <span>↗</span>
              </span>
            </a>
            <a className="path-card" href="/opt-out/seller-account" aria-label="Continue to seller account opt-out">
              <div className="path-top">
                <span className="path-number">03 / SELLER ACCOUNTS</span>
                <span className="path-icon">
                  <svg viewBox="0 0 24 24">
                    <path d="M3 10 5 4h14l2 6M4 10v10h16V10M3 10h18M9 20v-6h6v6" />
                  </svg>
                </span>
              </div>
              <h3>Seller or business account</h3>
              <p>
                Request account deactivation, marketplace withdrawal, or a change to a seller or
                business&apos;s participation.
              </p>
              <span className="card-link">
                Account request <span>↗</span>
              </span>
            </a>
            <a className="path-card" href="/opt-out/partner-directory" aria-label="Continue to partner or service listing request">
              <div className="path-top">
                <span className="path-number">04 / SERVICE DIRECTORY</span>
                <span className="path-icon">
                  <svg viewBox="0 0 24 24">
                    <path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" />
                    <circle cx="12" cy="10" r="2.5" />
                  </svg>
                </span>
              </div>
              <h3>Partner or service listing</h3>
              <p>
                Request removal or correction of a veterinary practice, groomer, pharmacy, or other
                service-directory listing.
              </p>
              <span className="card-link">
                Directory request <span>↗</span>
              </span>
            </a>
            <a className="path-card" href="/opt-out/marketing-preferences" aria-label="Continue to marketing preferences">
              <div className="path-top">
                <span className="path-number">05 / COMMUNICATIONS</span>
                <span className="path-icon">
                  <svg viewBox="0 0 24 24">
                    <rect x="3" y="5" width="18" height="14" rx="2" />
                    <path d="m4 7 8 6 8-6" />
                  </svg>
                </span>
              </div>
              <h3>Marketing preferences</h3>
              <p>
                Opt out of promotional emails or other marketing communications without changing
                essential account or transaction messages.
              </p>
              <span className="card-link">
                Manage preferences <span>↗</span>
              </span>
            </a>
            <a className="path-card" href="/opt-out/privacy-rights" aria-label="Continue to privacy and personal data request">
              <div className="path-top">
                <span className="path-number">06 / PRIVACY</span>
                <span className="path-icon">
                  <svg viewBox="0 0 24 24">
                    <path d="M12 3 20 6v6c0 4.5-3 7.5-8 9-5-1.5-8-4.5-8-9V6l8-3Z" />
                    <path d="M9 12h6m-3-3v6" />
                  </svg>
                </span>
              </div>
              <h3>Privacy &amp; personal data</h3>
              <p>
                Submit a request to access, correct, or delete personal data, or exercise other
                privacy choices available to you.
              </p>
              <span className="card-link">
                Privacy request <span>↗</span>
              </span>
            </a>
            <a className="path-card" href="/opt-out/other-request" aria-label="Continue to other opt-out request">
              <div className="path-top">
                <span className="path-number">07 / OTHER</span>
                <span className="path-icon">
                  <svg viewBox="0 0 24 24">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 11v5m0-8h.01" />
                  </svg>
                </span>
              </div>
              <h3>Something else?</h3>
              <p>
                If your request does not fit one of these categories, tell us what you need and we
                will route it to the appropriate team.
              </p>
              <span className="card-link">
                Find the right team <span>↗</span>
              </span>
            </a>
            <DnsmpiHubCard />
          </div>
        </div>
      </section>

      <section className="guidance" id="how-it-works">
        <div className="wrap guidance-inner">
          <div className="guidance-copy">
            <div className="eyebrow">A considered process</div>
            <h2>Clear from the first step.</h2>
            <p>
              We want requests to reach the right team with the right context—without asking
              everyone to complete the same generic form.
            </p>
            <div className="privacy-note">
              <div className="kicker">Good to know</div>
              <p>
                Some requests require proof of identity, ownership, or authorization. Submitting a
                request does not mean a listing, account, or data record has already been changed.
              </p>
            </div>
          </div>
          <div className="steps">
            <div className="step">
              <div className="step-num">01</div>
              <div>
                <h3>Choose the closest match</h3>
                <p>
                  Select the pathway that describes your request. Brand removal and reports about a
                  potentially violating seller are separate processes.
                </p>
              </div>
            </div>
            <div className="step">
              <div className="step-num">02</div>
              <div>
                <h3>Complete the dedicated form</h3>
                <p>
                  The next step should ask only for details relevant to your request, such as product
                  identifiers, listing links, account information, or privacy choices.
                </p>
              </div>
            </div>
            <div className="step">
              <div className="step-num">03</div>
              <div>
                <h3>Review and verification</h3>
                <p>
                  The appropriate team reviews the information and may contact you for additional
                  evidence or verification before taking action.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
