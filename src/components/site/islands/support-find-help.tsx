"use client"

// ---------------------------------------------------------------------------
// SupportFindHelp — Step 17 exact conversion of the owner mockup
// support-find-help.html (2026-10-20). Mechanical HTML→React conversion:
// identical structure, class names, CSS (src/app/support.css, scoped
// .pawz-support), and copy. The mockup's announcement bar / header /
// footer are NOT ported — the (site) layout's DesignChrome renders the
// ONE global chrome (design header + teal newsletter band + footer).
//
// WIRING (inside the unchanged structure):
//   – The hero search form posts the typed text to the REAL support
//     ticket intake — POST /api/customer/messages, the endpoint the
//     /customer/support thread uses (getOrCreateCustomerTicket →
//     support_tickets store) — then lands the user on /customer/support,
//     where a signed-in customer's case thread lives. Signed out, the
//     portal's sign-in flow takes over on the same destination.
//   – "Open a Case" / "Open a Support Case" and the topic rows link to
//     the real branch surfaces (customer portal, /policies, /partners,
//     /book). In-page anchors the mockup points at its own sections
//     (#help, #topics, #open-case) are preserved.
// ---------------------------------------------------------------------------

import { useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"

export function SupportFindHelp() {
  const router = useRouter()
  const [query, setQuery] = useState("")

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault()
    const text = query.trim()
    if (text) {
      try {
        await fetch("/api/customer/messages", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: text }),
        })
      } catch {
        // The intake requires a customer session; signed-out visitors
        // land on the same support surface and sign in there.
      }
    }
    router.push("/customer/support")
  }

  return (
    <div className="pawz-support">
      <section className="hero" id="search">
        <div className="container">
          <p className="eyebrow">Support / Find Help</p>
          <h1>
            How can we <em>help?</em>
          </h1>
          <p className="hero-copy">
            Find answers, manage your account, open a support case, or get connected with the right All About Pawz team.
          </p>
          <form className="searchbox" onSubmit={handleSearch}>
            <input
              type="search"
              placeholder="Search help, services, policies, and more…"
              aria-label="Search help"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button type="submit">Search</button>
          </form>
        </div>
      </section>

      <section className="section" id="help">
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">Start here</p>
              <h2>Find the right place.</h2>
            </div>
            <p>Choose a support path and we&apos;ll point you toward the information, tools, or people you need.</p>
          </div>

          <div className="help-grid">
            <Link className="help-card" href="/help">
              <span className="card-num">01 / HELP</span>
              <div>
                <h3>Find Help</h3>
                <p>Browse answers and support topics for accounts, orders, services, subscriptions, and more.</p>
              </div>
              <span className="card-link">Browse Help</span>
            </Link>

            <Link className="help-card" href="/customer/support" id="cases">
              <span className="card-num">02 / CASES</span>
              <div>
                <h3>Open a Case</h3>
                <p>Need personal assistance? Start a support case and give our team the details they need.</p>
              </div>
              <span className="card-link">Open a Case</span>
            </Link>

            <Link className="help-card" href="/legal" id="legal">
              <span className="card-num">03 / LEGAL</span>
              <div>
                <h3>Legal Center</h3>
                <p>Review privacy, terms, accessibility, legal notices, and other important policies.</p>
              </div>
              <span className="card-link">Visit Legal</span>
            </Link>

            <Link className="help-card" href="/partner-u" id="partners">
              <span className="card-num">04 / PARTNERS</span>
              <div>
                <h3>Partner Help</h3>
                <p>Resources and support for sellers, veterinary partners, grooming partners, and pharmacy partners.</p>
              </div>
              <span className="card-link">Partner U</span>
            </Link>

            <Link className="help-card" href="/legal/everyone/returns-and-refunds-policy">
              <span className="card-num">05 / ORDERS</span>
              <div>
                <h3>Returns &amp; Refunds</h3>
                <p>Get help starting a return, checking a refund, or understanding an order issue.</p>
              </div>
              <span className="card-link">Manage a Return</span>
            </Link>

            <Link className="help-card" href="/developers">
              <span className="card-num">06 / DEVELOPERS</span>
              <div>
                <h3>Developers</h3>
                <p>APIs, integrations, webhooks, and technical documentation for builders.</p>
              </div>
              <span className="card-link">Developer Portal</span>
            </Link>
          </div>
        </div>
      </section>

      <section className="feature">
        <div className="container feature-grid">
          <div>
            <p className="eyebrow">Need a person?</p>
            <h2>Open a case. We&apos;ll take it from here.</h2>
          </div>
          <div>
            <p>
              When you can&apos;t find the answer you&apos;re looking for, open a support case and provide a few details about what you need.
            </p>
            <div className="actions">
              <a className="btn primary" href="#open-case">
                Open a Case
              </a>
              <a className="btn" href="#help">
                Browse Help
              </a>
            </div>
          </div>
        </div>
      </section>

      <section className="section topics" id="topics">
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">Popular topics</p>
              <h2>What are you looking for?</h2>
            </div>
          </div>

          <div className="topic-list">
            <Link className="topic" href="/customer/orders">
              <span>01</span>
              <div>
                <h3>Orders &amp; delivery</h3>
                <p>Order status, delivery questions, damaged or missing items.</p>
              </div>
              <span className="topic-arrow">↗</span>
            </Link>
            <Link className="topic" href="/legal/everyone/returns-and-refunds-policy">
              <span>02</span>
              <div>
                <h3>Returns &amp; refunds</h3>
                <p>Start a return or find information about your refund.</p>
              </div>
              <span className="topic-arrow">↗</span>
            </Link>
            <Link className="topic" href="/customer/profile">
              <span>03</span>
              <div>
                <h3>Account &amp; payments</h3>
                <p>Account access, payment methods, subscriptions, and billing.</p>
              </div>
              <span className="topic-arrow">↗</span>
            </Link>
            <Link className="topic" href="/book">
              <span>04</span>
              <div>
                <h3>Veterinary &amp; grooming services</h3>
                <p>Questions about appointments, services, and care.</p>
              </div>
              <span className="topic-arrow">↗</span>
            </Link>
            <Link className="topic" href="/partner-u">
              <span>05</span>
              <div>
                <h3>Partners &amp; sellers</h3>
                <p>Partner resources, marketplace support, and partner onboarding.</p>
              </div>
              <span className="topic-arrow">↗</span>
            </Link>
            <Link className="topic" href="/legal">
              <span>06</span>
              <div>
                <h3>Privacy, legal &amp; accessibility</h3>
                <p>Policies, legal information, privacy, and accessibility resources.</p>
              </div>
              <span className="topic-arrow">↗</span>
            </Link>
          </div>
        </div>
      </section>

      <section className="cta" id="open-case">
        <div className="container">
          <p className="eyebrow">Still need help?</p>
          <h2>
            Let&apos;s get you to the <em>right team.</em>
          </h2>
          <p>Open a support case and we&apos;ll help route your request.</p>
          <Link className="orange-btn" href="/customer/support">
            Open a Support Case
          </Link>
        </div>
      </section>
    </div>
  )
}
