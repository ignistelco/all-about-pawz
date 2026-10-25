import type { Metadata } from "next"
import { SITE_URL } from "@/lib/site-url"
import { OptOutForm } from "@/components/site/islands/opt-out-form"
import { ReopenCookiePanelButton } from "@/components/site/islands/reopen-cookie-panel-button"
import { OPT_OUT_FORMS } from "@/lib/opt-out/config"
import "../request-form.css"

const config = OPT_OUT_FORMS["do-not-sell-or-share"]

export const metadata: Metadata = {
  title: config.pageTitle,
  description: config.metaDescription,
  alternates: { canonical: `${SITE_URL}${config.path}` },
}

/**
 * /opt-out/do-not-sell — the dedicated Do Not Sell or Share page
 * (owner principle 2026-10-25: footer DNSMPI is a LINK TO A PAGE,
 * never a popup modal). Same filed mechanism as the other opt-out
 * pathways: the shared OptOutForm wired to POST /api/opt-out, which
 * files a Support Desk ticket (category: privacy_request) with a
 * receipt — the legal notification. Cookie toggles are not set here;
 * the button below reopens the banner's Customize panel (page →
 * banner is allowed; footer → modal is not).
 */
export default function DoNotSellPage() {
  return (
    <div className="optout-form-page">
      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow">{config.heroEyebrow}</div>
          <h1>{config.heroTitle}</h1>
          <p>{config.heroCopy}</p>
        </div>
        <aside className="hero-aside">
          <div className="kicker">Purpose-built process</div>
          <p>{config.asideCopy}</p>
        </aside>
      </section>
      <OptOutForm config={config} />
      <section style={{ maxWidth: 1184, margin: "32px auto", padding: "0 28px" }}>
        <p style={{ color: "#666965", fontSize: 14, marginBottom: 12 }}>
          Want to adjust cookies too? The banner&apos;s Customize panel controls
          cookie categories (including advertising) separately from this legal opt-out.
        </p>
        <ReopenCookiePanelButton />
      </section>
    </div>
  )
}
