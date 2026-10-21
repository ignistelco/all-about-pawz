import type { Metadata } from "next"
import { SITE_URL } from "@/lib/site-url"
import "./pharmacy.css"

export const metadata: Metadata = {
  title: "Become a Pharmacy Partner | All About Pawz",
  description:
    "Join a pharmacy network built around pet parents. Choose the model that fits your business: fulfill prescriptions platform-wide as the central pharmacy partner, or stay independent and receive trusted leads by zip code.",
  alternates: { canonical: `${SITE_URL}/become-a-pharmacy-partner` },
}

/**
 * /become-a-pharmacy-partner — a NEW route (Jaizon directive 2026-10-21:
 * new pages from his uploads get new routes named for the file). Straight
 * conversion of ONE design, no combining: become-a-pharmacy-partner.html
 * — hero, the two partner models, verification/trust (compliance),
 * repeat-prescription-demand benefits, the application section, and the
 * final CTA.
 * Chrome-wrapped: the (site) layout's global header/footer win; the HTML
 * file's own announcement bar, header, and footer are NOT carried over.
 * Section numbering from the template (01 / 02 model chips, benefit
 * counters, 01–05 application step numbers) is removed per directive —
 * headings carry the meaning.
 * Font purge applied: the template's Georgia serif and italic accents
 * are normalized to Inter with normal style; the orange/teal accent
 * colors and sage surfaces stay.
 * Wiring: every apply/application CTA goes to the real onboarding door
 * /onboarding?type=pharmacy (the precedent on /partners/pharmacy);
 * model-comparison links are in-page anchors to #models.
 */
export default function PharmacyPartnerPage() {
  return (
    <div className="pharmacy-page">
<section className="ph-hero">
<div className="container ph-hero-grid">
<div>
<p className="ph-kicker">Partners / Pharmacy</p>
<h1>Prescriptions for pets, <em>fulfilled your way.</em></h1>
<p className="ph-copy">Join a pharmacy network built around pet parents. Choose the model that fits your business: fulfill prescriptions platform-wide as the central pharmacy partner, or stay independent and receive trusted leads by zip code.</p>
<div className="ph-actions"><a className="ph-btn primary" href="/onboarding?type=pharmacy">Apply as a Partner</a><a className="ph-btn" href="#models">Explore the Two Models</a></div>
</div>
<aside className="ph-hero-card"><div><p className="ph-eyebrow">The pharmacy opportunity</p><h2>Pet prescriptions routed to trusted pharmacy partners.</h2><p>New scripts, refills, and Pawzsly referrals can flow through a model designed around licensed pharmacies.</p></div><div className="ph-mini-grid"><div><span>Model one</span><strong>Central fulfillment</strong></div><div><span>Model two</span><strong>Local leads by zip</strong></div></div></aside>
</div>
</section>

<section className="ph-section" id="models">
<div className="container">
<div className="ph-head"><div><p className="ph-eyebrow">Partner program</p><h2>Two ways to partner.</h2></div><p>Apply as the central fulfillment center for the platform, or as an independent pharmacist receiving leads by zip code. Both models are designed around licensed pharmacy partners and secure prescription handling.</p></div>
<div className="ph-models">
<article className="ph-model featured"><div><span className="num">FULFILLMENT CENTER</span><h3>Fulfill for the whole platform.</h3><p>Become the central pharmacy partner that dispenses prescriptions platform-wide, including new scripts, refills, and renewals.</p><ul><li>Platform-wide prescription fulfillment</li><li>Centralized dispensing workflow</li><li>Direct partnership with our team</li></ul></div><a className="ph-btn teal" href="/onboarding?type=pharmacy">Apply as Fulfillment Center</a></article>
<article className="ph-model"><div><span className="num">INDEPENDENT PHARMACY</span><h3>Stay independent. Grow locally.</h3><p>Receive pharmacy leads by zip code when Pawzsly routes pet parents to a trusted local pharmacy.</p><ul><li>Leads by the zip codes you serve</li><li>Recommended by Pawzsly</li><li>Keep your pharmacy independent</li></ul></div><a className="ph-btn" href="/onboarding?type=pharmacy">Apply for Leads</a></article>
</div>
</div>
</section>

<section className="ph-section alt">
<div className="container">
<div className="ph-head"><div><p className="ph-eyebrow">Compliance first</p><h2>Trust starts with verification.</h2></div><p>Only licensed pharmacies may apply. License numbers are verified before a pharmacy is listed or receives fulfillment access.</p></div>
<div className="ph-compliance"><div className="ph-compliance-copy"><p className="ph-eyebrow">Built for responsible pharmacy partnerships</p><h2>Prescription care deserves a higher standard.</h2><p>All About Pawz puts licensed pharmacy partners at the center of the prescription experience, with verification and secure handling built into the partner model.</p></div><div className="ph-compliance-list"><div className="ph-compliance-item"><strong>License verification</strong><span>Every pharmacy license number is verified before anything goes live.</span></div><div className="ph-compliance-item"><strong>Secure handling</strong><span>Prescription workflows are designed around responsible pharmacy fulfillment.</span></div><div className="ph-compliance-item"><strong>Licensed only</strong><span>Only licensed pharmacies are eligible for listing or fulfillment access.</span></div><div className="ph-compliance-item"><strong>Clear partner paths</strong><span>Choose centralized fulfillment or independent local demand based on your model.</span></div></div></div>
</div>
</section>

<section className="ph-section">
<div className="container">
<div className="ph-head"><div><p className="ph-eyebrow">Why partner with All About Pawz?</p><h2>A better way to build repeat prescription demand.</h2></div><p>Connect pharmacy expertise with an ecosystem that helps pet parents discover care, manage their pets' needs, and return when prescriptions need attention.</p></div>
<div className="ph-benefits">
<div className="ph-benefit"><h3>Real prescription volume.</h3><p>Pet parents buying through All About Pawz can send prescriptions to partner pharmacies instead of disappearing into a faceless mail-order experience.</p></div>
<div className="ph-benefit"><h3>Pawzsly referrals.</h3><p>Pawzsly can recommend licensed partner pharmacies by location, giving independent pharmacies a path to local demand.</p></div>
<div className="ph-benefit"><h3>Refills that stick.</h3><p>Refill and renewal workflows help make your pharmacy the trusted destination for repeat prescriptions.</p></div>
</div>
</div>
</section>

<section className="ph-apply" id="apply">
<div className="container ph-apply-grid">
<div><p className="ph-eyebrow">Apply as a pharmacy partner</p><h2>One application. <em>Choose your model.</em></h2><p className="ph-apply-copy">Start with the pharmacy model that fits your business. Sign in to begin at step one, and your answers save as you go. Only licensed pharmacies are listed or given fulfillment access.</p><div className="ph-actions"><a className="ph-btn primary" href="/onboarding?type=pharmacy">Start Application</a><a className="ph-btn" href="#models">Compare Models</a></div></div>
<div className="ph-steps">
<div className="ph-step"><div><strong>Choose your partner model</strong><span>Start as a fulfillment center or independent pharmacy receiving leads.</span></div></div>
<div className="ph-step"><div><strong>Introduce your pharmacy</strong><span>Tell us about your pharmacy, business, contact information, and service area.</span></div></div>
<div className="ph-step"><div><strong>Verify your credentials</strong><span>Provide the required pharmacy license information for verification.</span></div></div>
<div className="ph-step"><div><strong>Complete your application</strong><span>Finish the required business, service, policy, and partner details.</span></div></div>
<div className="ph-step"><div><strong>Get ready to go live</strong><span>Once approved, your pharmacy can move into the applicable partner workflow.</span></div></div>
</div>
</div>
</section>

<section className="ph-final">
<div className="container ph-final-inner"><div><p className="ph-eyebrow">Pharmacy partners</p><h2>Bring trusted prescription care to more pet parents.</h2><p>Apply as the central fulfillment center or as an independent pharmacy serving your local zip codes.</p></div><div className="ph-final-actions"><a className="ph-btn primary" href="/onboarding?type=pharmacy">Apply as a Partner</a><a className="ph-btn" href="#models">Review Partner Paths</a></div></div>
</section>
    </div>
  )
}
