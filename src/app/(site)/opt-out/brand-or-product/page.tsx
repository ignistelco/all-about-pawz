import type { Metadata } from "next"
import { SITE_URL } from "@/lib/site-url"
import { OptOutForm } from "@/components/site/islands/opt-out-form"
import { OPT_OUT_FORMS } from "@/lib/opt-out/config"
import "../request-form.css"

const config = OPT_OUT_FORMS["brand-or-product-removal"]

export const metadata: Metadata = {
  title: config.pageTitle,
  description: config.metaDescription,
  alternates: { canonical: `${SITE_URL}${config.path}` },
}

/**
 * /opt-out/brand-or-product from Jaizon's
 * all-about-pawz-brand-or-product-removal.html: chrome-wrapped via
 * the (site) layout, his hero + four-step form, wired to
 * POST /api/opt-out (Support Desk category: trust_safety).
 */
export default function BrandOrProductPage() {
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
