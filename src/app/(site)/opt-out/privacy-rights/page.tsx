import type { Metadata } from "next"
import { SITE_URL } from "@/lib/site-url"
import { OptOutForm } from "@/components/site/islands/opt-out-form"
import { OPT_OUT_FORMS } from "@/lib/opt-out/config"
import "../request-form.css"

const config = OPT_OUT_FORMS["privacy-personal-data-request"]

export const metadata: Metadata = {
  title: config.pageTitle,
  description: config.metaDescription,
  alternates: { canonical: `${SITE_URL}${config.path}` },
}

/**
 * /opt-out/privacy-rights from Jaizon's
 * all-about-pawz-privacy-personal-data-request.html: chrome-wrapped
 * via the (site) layout, his hero + four-step form, wired to
 * POST /api/opt-out (Support Desk category: privacy_request).
 */
export default function PrivacyRightsPage() {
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
    </div>
  )
}
