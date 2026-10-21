import type { Metadata } from "next"
import { SITE_URL } from "@/lib/site-url"
import { LeaveFeedbackForm } from "@/components/site/islands/leave-feedback-form"
import "./feedback.css"

export const metadata: Metadata = {
  title: "Leave Feedback — All About Pawz",
  description:
    "Tell us what worked, what didn't, or what you would like to see next. Leave feedback for the All About Pawz team.",
  alternates: { canonical: `${SITE_URL}/leave-feedback` },
}

/**
 * /leave-feedback from Jaizon's leave-feedback.html: chrome-wrapped
 * (the global logo + footer win; the template's own header/footer and
 * announcement bar never render), its support strip rides as the
 * on-page subnav, and the form is wired to the production feedback
 * endpoint (POST /api/feedback — lands in feedback_submissions and the
 * Support Desk). No page-level newsletter bar; the global footer's
 * band is the one email capture.
 */
const SUBNAV = [
  { label: "Find Help", href: "/help" },
  { label: "Open a Ticket", href: "/open-a-ticket" },
  { label: "Start a Return", href: "/start-a-return" },
  { label: "Leave Feedback", href: "/leave-feedback" },
  { label: "Legal", href: "/docs/legal" },
]

export default function LeaveFeedbackPage() {
  return (
    <div className="feedback-page">
      <div style={{ borderBottom: "1px solid var(--line)", background: "#fff" }}>
        <div className="container" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 28, minHeight: 52 }}>
          <nav aria-label="Support" style={{ display: "flex", gap: 26, flexWrap: "wrap" }}>
            {SUBNAV.map((l) => (
              <a key={l.label} href={l.href} style={{ font: "11px var(--mono)", textTransform: "uppercase", letterSpacing: ".1em" }}>{l.label}</a>
            ))}
          </nav>
          <a href="#feedback" style={{ font: "11px var(--mono)", textTransform: "uppercase", letterSpacing: ".1em", borderLeft: "1px solid var(--line)", paddingLeft: 26 }}>Leave Feedback</a>
        </div>
      </div>

      <section className="feedback-hero">
        <div className="container">
          <div className="feedback-hero-grid">
            <div>
              <p className="eyebrow">Support / Leave Feedback</p>
              <h1>
                Tell us what you <em>think.</em>
              </h1>
              <p className="feedback-copy">
                Your feedback helps us improve the All About Pawz experience.
                Tell us what worked, what didn&apos;t, or what you would like to see next.
              </p>
            </div>

            <aside className="feedback-panel">
              <p className="eyebrow">We read it.</p>
              <h2>Good, bad, or somewhere in between.</h2>
              <p>
                A useful note does not need to be long. Tell us what happened and
                what would have made the experience better.
              </p>
              <ul>
                <li>Share a recent experience</li>
                <li>Tell us what could be easier</li>
                <li>Suggest something you&apos;d like to see</li>
              </ul>
            </aside>
          </div>
        </div>
      </section>

      <section className="feedback-section" id="feedback">
        <div className="container">
          <div className="feedback-layout">
            <LeaveFeedbackForm />

            <aside className="feedback-side">
              <h3>Need help with something specific?</h3>
              <p>
                Feedback is best for telling us about the experience. If you need
                someone to resolve an issue, open a support ticket instead.
              </p>
              <div className="side-rule">
                <a href="/open-a-ticket">Open a Ticket</a>
              </div>
              <div className="side-rule">
                <a href="/help">Find Help</a>
              </div>
            </aside>
          </div>
        </div>
      </section>
    </div>
  )
}
