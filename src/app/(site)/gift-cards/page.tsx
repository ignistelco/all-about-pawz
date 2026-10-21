import type { Metadata } from "next"
import { SITE_URL } from "@/lib/site-url"
import { GiftCardExperience } from "@/components/site/GiftCardExperience"
import "./gift-cards.css"

export const metadata: Metadata = {
  title: "Gift Cards | All About Pawz",
  description:
    "Give them something they'll actually use. All About Pawz gift cards — grooming, retail, care, and good things for their companions, delivered by email.",
  alternates: { canonical: `${SITE_URL}/gift-cards` },
}

/**
 * /gift-cards from Jaizon's gift-cards.html: chrome-wrapped (the global
 * logo + footer win), his header links ride as the on-page subnav, and
 * the builder is wired to the production gift-card checkout
 * (/api/gift-cards/checkout, Stripe embedded). Fully static page — no
 * database reads at render.
 */
const SUBNAV = [
  { label: "Gift Cards", href: "#gift" },
  { label: "Choose an Amount", href: "#choose" },
  { label: "How It Works", href: "#how" },
  { label: "Details", href: "#faq" },
]

export default function GiftCardsPage() {
  return (
    <div className="gc-page">
      <div style={{ borderBottom: "1px solid var(--line)", background: "#fff" }}>
        <div className="container" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 28, minHeight: 52 }}>
          <nav aria-label="On this page" style={{ display: "flex", gap: 26, flexWrap: "wrap" }}>
            {SUBNAV.map((l) => (
              <a key={l.label} href={l.href} style={{ font: "11px var(--mono)", textTransform: "uppercase", letterSpacing: ".1em" }}>{l.label}</a>
            ))}
          </nav>
          <a href="#choose" style={{ font: "11px var(--mono)", textTransform: "uppercase", letterSpacing: ".1em", borderLeft: "1px solid var(--line)", paddingLeft: 26 }}>Build Your Card</a>
        </div>
      </div>
      <GiftCardExperience />
    </div>
  )
}
