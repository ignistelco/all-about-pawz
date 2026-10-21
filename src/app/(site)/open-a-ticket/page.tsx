import type { Metadata } from "next"
import { SITE_URL } from "@/lib/site-url"
import { OpenTicketForm } from "@/components/site/islands/open-ticket-form"
import "./ticket.css"

export const metadata: Metadata = {
  title: "Open a Ticket — All About Pawz",
  description:
    "Tell us what you need help with and our support team will route your request to the right place. Open a support ticket with All About Pawz.",
  alternates: { canonical: `${SITE_URL}/open-a-ticket` },
}

/**
 * /open-a-ticket from Jaizon's open-a-ticket.html: chrome-wrapped
 * (the global logo + footer win), his header links ride as the
 * on-page subnav routed to the real support destinations, and the
 * form is wired to POST /api/support/tickets. The template's own
 * header/footer/announcement never render; the page-level email bar
 * is dropped (the global footer carries one).
 */
const SUBNAV = [
  { label: "Find Help", href: "/help" },
  { label: "Open a Ticket", href: "/open-a-ticket" },
  { label: "Legal", href: "/docs/legal" },
  { label: "Partners", href: "/partners" },
]

export default function OpenTicketPage() {
  return (
    <div className="ticket-page">
      <div style={{ borderBottom: "1px solid var(--line)", background: "#fff" }}>
        <div className="container" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 28, minHeight: 52 }}>
          <nav aria-label="Support" style={{ display: "flex", gap: 26, flexWrap: "wrap" }}>
            {SUBNAV.map((l) => (
              <a key={l.label} href={l.href} style={{ font: "11px var(--mono)", textTransform: "uppercase", letterSpacing: ".1em" }}>{l.label}</a>
            ))}
          </nav>
          <a href="/start-a-return" style={{ font: "11px var(--mono)", textTransform: "uppercase", letterSpacing: ".1em", borderLeft: "1px solid var(--line)", paddingLeft: 26 }}>Start a Return</a>
        </div>
      </div>

      <section className="ticket-hero">
        <div className="container">
          <p className="eyebrow">Support / Open a Ticket</p>
          <div className="ticket-hero-grid">
            <div>
              <h1>Let&apos;s get this <em>sorted.</em></h1>
              <p className="ticket-copy">Tell us what you need help with and our support team will route your request to the right place. Include your order number or relevant details when you have them.</p>
            </div>
            <aside className="ticket-aside">
              <p className="eyebrow">Before you submit</p>
              <h2>A little detail goes a long way.</h2>
              <p>Give us enough context to help without making you repeat yourself later.</p>
              <ul>
                <li>Order number, if your request is order-related</li>
                <li>A short description of the issue</li>
                <li>Photos or other details when useful</li>
              </ul>
              <a className="page-link" href="/start-a-return">Start a Return</a>
            </aside>
          </div>
        </div>
      </section>

      <section className="form-section">
        <div className="container">
          <div className="form-grid-wrap">
            <OpenTicketForm />
            <aside className="form-side">
              <h3>We&apos;re here to help.</h3>
              <p>Use a ticket when you need a person to review an issue, investigate an order, or help with something that doesn&apos;t fit a standard support path.</p>
              <div className="form-side-list">
                <div><b>Orders</b><span>Delivery, missing items, damaged orders.</span></div>
                <div><b>Account</b><span>Access, payments, subscriptions, billing.</span></div>
                <div><b>Services</b><span>Veterinary, grooming, and partner services.</span></div>
              </div>
            </aside>
          </div>
        </div>
      </section>
    </div>
  )
}
