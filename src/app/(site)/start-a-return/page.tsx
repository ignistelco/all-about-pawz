import type { Metadata } from "next"
import Link from "next/link"
import { SITE_URL } from "@/lib/site-url"
import { StartReturnForm } from "@/components/site/islands/start-return-form"
import "./returns.css"

export const metadata: Metadata = {
  title: "Start a Return — All About Pawz",
  description:
    "Start a return in three steps: find your order, select the item, choose your resolution — refund, exchange, or store credit.",
  alternates: { canonical: `${SITE_URL}/start-a-return` },
}

// /start-a-return from Jaizon's start-a-return-.html: chrome-wrapped
// (global logo + footer win; his header rides as the on-page subnav),
// the form wired to /api/support/returns — order number + email loads
// the order's real items, and submitting starts the return in
// erp_return_authorizations and returns the RMA number.
const SUBNAV = [
  { label: "Find Help", href: "/help" },
  { label: "Open a Ticket", href: "/open-a-ticket" },
  { label: "Legal", href: "/docs/legal" },
  { label: "Partners", href: "/partners" },
]

export default function StartReturnPage() {
  return (
    <div className="returns-scope">
      <nav className="subnav" aria-label="Support">
        <div className="container">
          {SUBNAV.map((l) => (
            <Link key={l.label} href={l.href}>{l.label}</Link>
          ))}
        </div>
      </nav>
      <main className="return-page">
        <section className="return-hero">
          <div className="container">
            <p className="eyebrow">Support / Start a Return</p>
            <div className="return-hero-grid">
              <div>
                <h1>
                  Let&apos;s make your return <em>easy.</em>
                </h1>
                <p className="return-copy">
                  Start your return by locating your order first. Then select the item, tell us why
                  you&apos;re returning it, and choose how you&apos;d like us to resolve it.
                </p>
              </div>
              <aside className="return-aside">
                <p className="eyebrow">Return process</p>
                <h2>Three simple steps.</h2>
                <p>
                  This is a return workflow—not a support ticket. We&apos;ll collect the order and
                  item details needed to move the return forward.
                </p>
                <ul>
                  <li>Find your order</li>
                  <li>Select the item</li>
                  <li>Choose your resolution</li>
                </ul>
                <Link className="page-link" href="/open-a-ticket">Open a Ticket</Link>
              </aside>
            </div>
          </div>
        </section>

        <section className="form-section">
          <div className="container">
            <div className="form-grid-wrap">
              <div className="form-card">
                <div className="form-note">
                  <strong>Step 01 / Find your order</strong>
                  <p>
                    Enter your order number and email address. We&apos;ll use these details to
                    identify the purchase you&apos;re returning.
                  </p>
                </div>
                <StartReturnForm />
              </div>
              <aside className="form-side">
                <h3>What happens next?</h3>
                <p>
                  After your order is identified, we&apos;ll confirm eligibility, send your return
                  instructions, and keep you posted as your refund, exchange, or credit moves.
                </p>
                <div className="form-side-list">
                  <div><b>01 / Order</b><span>Verify the order and item.</span></div>
                  <div><b>02 / Eligibility</b><span>Show the applicable return options.</span></div>
                  <div><b>03 / Resolution</b><span>Confirm refund, exchange, or credit.</span></div>
                </div>
              </aside>
            </div>
          </div>
        </section>

        <section className="return-steps">
          <div className="container">
            <div className="steps">
              <div className="step">
                <span className="step-num">01 / ORDER</span>
                <h3>Find the purchase</h3>
                <p>Use the order number and email tied to the original purchase.</p>
              </div>
              <div className="step">
                <span className="step-num">02 / ITEM</span>
                <h3>Choose what goes back</h3>
                <p>Select the exact item and tell us why you&apos;re returning it.</p>
              </div>
              <div className="step">
                <span className="step-num">03 / RESOLUTION</span>
                <h3>Choose what happens next</h3>
                <p>Select your available refund, exchange, or credit preference.</p>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
