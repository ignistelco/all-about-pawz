import type { Metadata } from "next"
import { SITE_URL } from "@/lib/site-url"
import "./leashed.css"

export const metadata: Metadata = {
  title: "Leashed — Grooming Business Software & Leads | All About Pawz",
  description:
    "Leashed by All About Pawz gives grooming businesses the software and local leads they need to grow — $69/month for the full software platform, or $19.99/month for local grooming leads.",
  alternates: { canonical: `${SITE_URL}/become-a-grooming-partner` },
}

/**
 * /become-a-grooming-partner — a NEW route (Jaizon directive 2026-10-21:
 * create a new route; /partners/grooming keeps its own page). ONE long
 * page from three of Jaizon's designs
 * (directive 2026-10-21: three pages become one, built to be indexed):
 *   Part 1 — the SaaS page (pawzos-grooming-saas.html), renamed:
 *     the product is LEASHED, not PawzOS. Hero, platform, 15 modules,
 *     AI Ops, roles, and the "Build a better operating system for your
 *     shop." CTA.
 *   Part 2 — become-a-grooming-partner.html: hero, the two partner
 *     models, steps, benefits, apply CTA. (There is no franchise —
 *     the second model is the Leashed software partner.)
 *   Part 3 — Groomer_saas_pricing.html: only its big hero and the
 *     pricing cards ($19.99/mo leads, $69/mo software).
 * Chrome-wrapped: the global header/footer win; the SaaS file's nav
 * rides as the on-page subnav. Apply CTAs wire to the real onboarding
 * doors (/onboarding?type=groomer; the full-platform application).
 */
const SUBNAV = [
  { label: "Platform", href: "#platform" },
  { label: "Modules", href: "#modules" },
  { label: "AI Ops", href: "#ai" },
  { label: "Partner Models", href: "#models" },
  { label: "Apply", href: "#apply" },
  { label: "Pricing", href: "#pricing" },
]

export default function GroomingPartnersPage() {
  return (
    <div className="lz-page">
      <div style={{ borderBottom: "1px solid var(--line)", background: "#fff" }}>
        <div style={{ width: "min(1400px, calc(100% - 52px))", margin: "auto", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 28, minHeight: 52 }}>
          <nav aria-label="On this page" style={{ display: "flex", gap: 26, flexWrap: "wrap" }}>
            {SUBNAV.map((l) => (
              <a key={l.label} href={l.href} style={{ font: "11px var(--mono)", textTransform: "uppercase", letterSpacing: ".1em" }}>{l.label}</a>
            ))}
          </nav>
          <a href="#contact" style={{ font: "11px var(--mono)", textTransform: "uppercase", letterSpacing: ".1em", borderLeft: "1px solid var(--line)", paddingLeft: 26 }}>Book a Demo</a>
        </div>
      </div>

      <div className="lz-saas">
<section className="hero">
<div className="hero-copy">
<div className="eyebrow">Grooming business software</div>
<h1>Run the whole shop from one place.</h1>
<p>Leashed brings your grooming operation together—from CRM and point of sale to inventory, accounting, e-commerce, AI operations, marketing, websites, portals, leads, and reporting.</p>
<div className="buttons"><a className="btn primary" href="#contact">Book a demo</a><a className="btn secondary" href="#modules">Explore the platform</a></div>
</div>
<div className="hero-visual">
<div className="window">
<div className="window-top"><span className="win-dot"></span><span className="win-dot"></span><span className="win-dot"></span></div>
<div className="window-body">
<div className="sidebar"><div className="side-line active"></div><div className="side-line"></div><div className="side-line"></div><div className="side-line"></div><div className="side-line"></div><div className="side-line"></div></div>
<div className="dashboard">
<div className="dash-head"><b>Business overview</b><span className="mini-btn"></span></div>
<div className="metrics"><div className="metric"><small>Revenue</small><strong>$48.2K</strong></div><div className="metric"><small>Bookings</small><strong>842</strong></div><div className="metric"><small>Clients</small><strong>2.4K</strong></div></div>
<div className="chart"><div className="bars"><i></i><i></i><i></i><i></i><i></i><i></i></div></div>
</div>
</div>
</div>
</div>
</section>

<section className="section white" id="platform">
<div className="wrap">
<div className="section-head">
<div><div className="eyebrow">One platform</div><h2>One system. Every part of the business.</h2></div>
<p>Stop stitching together disconnected apps. Leashed is designed as a unified grooming software platform so your team, customers, operations, and numbers can work from the same source of truth.</p>
</div>
<div className="platform">
<div className="platform-art">
<div className="layer one"><div className="layer-title">Front office</div><h3>Customers + appointments</h3><div className="pills"><span className="pill">CRM</span><span className="pill">Support Desk</span><span className="pill">Website</span></div></div>
<div className="layer two"><div className="layer-title">Operations</div><h3>Shop + team + orders</h3><div className="pills"><span className="pill">POS</span><span className="pill">Inventory</span><span className="pill">Employee Portal</span></div></div>
<div className="layer three"><div className="layer-title">Growth</div><h3>Commerce + AI + insight</h3><div className="pills"><span className="pill">E-commerce</span><span className="pill">AI Ops</span><span className="pill">Reporting</span></div></div>
</div>
<div className="platform-copy">
<div className="eyebrow">Built for grooming</div>
<h2>Less switching. More doing.</h2>
<p>Give your front desk, groomers, managers, owners, and customers a connected experience that grows with your operation.</p>
<div className="checks"><div className="check"><b>✓</b><span>One login and one operational system</span></div><div className="check"><b>✓</b><span>Connected customer, order, and business data</span></div><div className="check"><b>✓</b><span>Tools that work together instead of around each other</span></div></div>
</div>
</div>
</div>
</section>

<section className="section" id="modules">
<div className="wrap">
<div className="section-head">
<div><div className="eyebrow">15 connected modules</div><h2>Everything your grooming business needs.</h2></div>
<p>Choose the capabilities you need today and build toward a fully connected operating system for your business.</p>
</div>
<div className="modules">
<article className="module"><span className="icon">01</span><div className="module-number">01 · CRM</div><h3>CRM</h3><p>Keep customers, pets, preferences, history, relationships, and conversations connected.</p></article>
<article className="module dark"><span className="icon">02</span><div className="module-number">02 · SUPPORT</div><h3>Support Desk</h3><p>Bring customer questions, cases, follow-ups, and team responses into one organized workspace.</p></article>
<article className="module"><span className="icon">03</span><div className="module-number">03 · ORDERS</div><h3>Orders</h3><p>Track purchases and order activity across your grooming and commerce operation.</p></article>
<article className="module"><span className="icon">04</span><div className="module-number">04 · INVENTORY</div><h3>Inventory</h3><p>Know what you have, what is moving, and what your team needs to keep the shop running.</p></article>
<article className="module orange"><span className="icon">05</span><div className="module-number">05 · SUPPORT</div><h3>Support Desk</h3><p>Give teams a second operational layer for service workflows, escalations, and internal support.</p></article>
<article className="module"><span className="icon">06</span><div className="module-number">06 · ACCOUNTING</div><h3>Accounting</h3><p>Connect the financial side of the business with the activity happening across your platform.</p></article>
<article className="module dark"><span className="icon">07</span><div className="module-number">07 · POINT OF SALE</div><h3>Point of Sale</h3><p>Process transactions at the counter while keeping customer and order context in one system.</p></article>
<article className="module"><span className="icon">08</span><div className="module-number">08 · E-COMMERCE</div><h3>Publish to Marketplace</h3><p>Publish products and offers directly to the All About Pawz marketplace.</p></article>
<article className="module orange"><span className="icon">09</span><div className="module-number">09 · AI OPS</div><h3>AI Ops</h3><p>Use intelligent workflows to help surface opportunities, reduce repetitive work, and keep operations moving.</p></article>
<article className="module"><span className="icon">10</span><div className="module-number">10 · MARKETING</div><h3>Social Marketing</h3><p>Plan and manage social marketing workflows that keep your grooming brand visible.</p></article>
<article className="module dark"><span className="icon">11</span><div className="module-number">11 · WEB</div><h3>Website</h3><p>Give your business a polished digital front door connected to the rest of your operation.</p></article>
<article className="module"><span className="icon">12</span><div className="module-number">12 · TEAM</div><h3>Employee Portal</h3><p>Give employees a dedicated place for the information, workflows, and resources they need.</p></article>
<article className="module orange"><span className="icon">13</span><div className="module-number">13 · CUSTOMER</div><h3>Customer Portal</h3><p>Let customers manage their relationship with your business through a branded digital experience.</p></article>
<article className="module"><span className="icon">14</span><div className="module-number">14 · LEADS</div><h3>Platform Leads</h3><p>Capture, organize, and work leads generated through the All About Pawz platform.</p></article>
<article className="module dark"><span className="icon">15</span><div className="module-number">15 · INSIGHT</div><h3>Reporting</h3><p>Turn activity across the platform into clear business visibility for owners and managers.</p></article>
</div>
</div>
</section>

<section className="section ai" id="ai">
<div className="wrap">
<div className="ai-grid">
<div><div className="eyebrow">AI Ops</div><h2>Let the platform handle more of the busywork.</h2><p style={{ fontSize: "18px", lineHeight: "1.6" }}>AI Ops is built into the operating system to help your team spot patterns, prioritize work, and move faster without adding another disconnected tool.</p><div className="workflow"><div className="flow"><b>01</b><h3>See</h3><p>Surface activity and signals.</p></div><div className="flow"><b>02</b><h3>Prioritize</h3><p>Focus attention where it matters.</p></div><div className="flow"><b>03</b><h3>Act</h3><p>Turn insight into workflow.</p></div><div className="flow"><b>04</b><h3>Learn</h3><p>Improve the operation over time.</p></div></div></div>
<div className="ai-visual"><div className="ai-orb"></div><div className="ai-panel"><small>AI Ops insight</small><h3>Tomorrow's schedule has an opportunity.</h3><p>Review staffing, appointment flow, customer follow-ups, and operational signals in one place.</p></div></div>
</div>
</div>
</section>

<section className="section white">
<div className="wrap">
<div className="section-head">
<div><div className="eyebrow">Made for every role</div><h2>One platform. Different views.</h2></div>
<p>Owners need the numbers. Managers need the operation. Employees need their work. Customers need an easy experience. Leashed connects those views without forcing everyone into the same workflow.</p>
</div>
<div className="modules">
<article className="module"><div className="module-number">OWNER</div><h3>Run the business.</h3><p>Reporting, accounting, leads, marketing, and operational visibility from one place.</p></article>
<article className="module"><div className="module-number">TEAM</div><h3>Run the day.</h3><p>Employee tools, orders, support, customers, inventory, and point of sale.</p></article>
<article className="module"><div className="module-number">CUSTOMER</div><h3>Stay connected.</h3><p>A modern customer portal, website, commerce experience, and support journey.</p></article>
</div>
</div>
</section>

<section className="cta" id="contact">
<div className="cta-inner">
<div><div className="eyebrow" style={{ color: "#fff" }}>Leashed for grooming</div><h2>Build a better operating system for your shop.</h2></div>
<div><p>See how the platform can bring your grooming business together.</p><a className="btn" href="mailto:sales@allaboutpawz.com">Book a demo</a></div>
</div>
</section>
      </div>

      <div className="lz-partner">
<section className="gp-hero">
  <div className="container gp-grid">
    <div>
      <div className="eyebrow">Grooming partners</div>
      <h1>Grow your grooming business with All About Pawz.</h1>
      <p>Two ways to partner — receive grooming leads by zip code, or run your whole shop on Leashed. Pick the model that fits your business and grow on your terms.</p>
      <div className="gp-actions">
        <a className="gp-btn primary" href="#apply">Apply as a partner ↗</a>
        <a className="gp-btn secondary" href="#models">Explore the models</a>
      </div>
    </div>
    <div className="gp-visual" aria-label="Grooming partner demand">
      <div className="gp-visual-inner">
        <div className="gp-stat"><strong>Partner demand this week</strong><span>Bath &amp; brush · Full grooms · De-shed &amp; nails<br />Demand is routed by the zip codes your salon serves.</span></div>
      </div>
    </div>
  </div>
</section>

<section className="gp-section" id="models">
  <div className="container">
    <div className="eyebrow">Partner program</div>
    <h2>Two ways to partner.</h2>
    <p className="gp-intro">Pick the model that fits your business — start with leads, or run on the full Leashed platform. You choose the path and the level of commitment.</p>
    <div className="gp-models">
      <article className="gp-card featured">
        <div className="num">01 / Lead partner</div>
        <h3>Get leads by zip code.</h3>
        <p>Independent groomers receive grooming demand in the zip codes they serve — stay independent, no software commitment.</p>
        <ul className="gp-list"><li>Apply with the zips you serve</li><li>Grooming leads routed to your salon</li><li>Stay fully independent</li></ul>
      </article>
      <article className="gp-card">
        <div className="num">02 / Software partner</div>
        <h3>Run on Leashed.</h3>
        <p>Run your salon on Leashed — the full All About Pawz software platform, with every tool built into one operating system.</p>
        <ul className="gp-list"><li>Your own admin portal and CRM</li><li>Booking and accounting built in</li><li>The full Leashed operating layer</li></ul>
      </article>
    </div>
  </div>
</section>

<section className="gp-section alt">
  <div className="container">
    <div className="eyebrow">Grow on your terms</div>
    <h2>Start where you are. Scale when you're ready.</h2>
    <div className="gp-three">
      <div className="gp-step"><span>STEP 01</span><h3>Set your services.</h3><p>Define the services and availability that make sense for your salon.</p></div>
      <div className="gp-step"><span>STEP 02</span><h3>Start with leads.</h3><p>Begin as a lead partner and receive demand for the zip codes you serve.</p></div>
      <div className="gp-step"><span>STEP 03</span><h3>Upgrade when ready.</h3><p>Move onto Leashed when your business is ready for the full platform.</p></div>
    </div>
  </div>
</section>

<section className="gp-section">
  <div className="container">
    <div className="eyebrow">Why partner with All About Pawz?</div>
    <h2>More demand. Better fit. More control.</h2>
    <div className="gp-benefits">
      <article className="gp-benefit"><div className="gp-icon">01</div><h3>Steady local demand</h3><p>Pet parents searching for grooming in your zip codes are routed to partner salons first.</p></article>
      <article className="gp-benefit"><div className="gp-icon">02</div><h3>Trusted referrals</h3><p>Pawzsly, our pet care assistant, recommends partner salons by location and service.</p></article>
      <article className="gp-benefit"><div className="gp-icon">03</div><h3>Bookings that fit</h3><p>You set your services, prices, and availability — leads only turn into bookings you can actually take.</p></article>
    </div>
  </div>
</section>

<section className="gp-cta" id="apply">
  <div className="container gp-cta-grid">
    <div>
      <div className="eyebrow" style={{ color: "#f6a27e" }}>Grooming partners</div>
      <h2>Get grooming leads in your zip codes.</h2>
      <p>Apply as a lead-only partner today, or talk to our team about running your shop on Leashed.</p>
      <div className="gp-actions">
        <a className="gp-btn primary" href="/onboarding?type=groomer">Apply as a partner ↗</a>
        <a className="gp-btn secondary" href="mailto:partners@allaboutpawz.com">Ask about Leashed</a>
      </div>
      <div className="gp-note">Partner applications are reviewed by our partnerships team. Lead routing is limited to the zip codes you list on your application.</div>
    </div>
  </div>
</section>
      </div>

      <div className="lz-pricing">
<section className="hero">
<div className="wrap hero-grid">
<div className="hero-copy">
<p className="eyebrow">01 / Meet Leashed</p>
<h1>Run the shop. <em>Fill the calendar.</em></h1>
<p>Leashed is the business layer for modern grooming partners — combining connected software with local grooming leads from All About Pawz.</p>
<div className="buttons">
<a className="btn primary" href="#pricing">See pricing</a>
<a className="btn secondary" href="#platform">Explore Leashed</a>
</div>
</div>
<div className="hero-art" aria-label="Leashed business dashboard preview">
<div className="product-window">
<div className="window-top"><span className="dot"></span><span className="dot"></span><span className="dot"></span></div>
<div className="window-body">
<div className="window-side"><div className="side-line active"></div><div className="side-line"></div><div className="side-line"></div><div className="side-line"></div><div className="side-line"></div><div className="side-line"></div></div>
<div className="window-main">
<div className="dashboard-title"><b>Leashed overview</b><span className="dash-action"></span></div>
<div className="metrics"><div className="metric"><small>Revenue</small><strong>$48.2K</strong></div><div className="metric"><small>Bookings</small><strong>842</strong></div><div className="metric"><small>Leads</small><strong>126</strong></div></div>
<div className="chart"><div className="chart-label">Business activity</div><div className="bars"><i></i><i></i><i></i><i></i><i></i><i></i></div></div>
</div>
</div>
</div>
</div>
</div>
</section>


<section className="section pricing" id="pricing">
<div className="wrap">
<div className="section-head">
<div><p className="eyebrow">06 / Simple pricing</p><h2>Choose what your business needs now.</h2></div>
<p>No confusing bundles. Start with local demand or run your business on the full Leashed software platform.</p>
</div>
<div className="pricing-grid">
<article className="price-card">
<p className="eyebrow">Leashed Leads</p><h3>Local demand</h3><p className="sub">For independent grooming businesses that want qualified local opportunities without adding the full software layer.</p>
<div className="big-price"><sup>$</sup>19.99</div><div className="per">per month</div>
<a className="button" href="/onboarding?type=groomer">Start with leads</a>
<div className="price-features"><div><b>✓</b> Zip-code based demand</div><div><b>✓</b> Grooming service matching</div><div><b>✓</b> Local partner visibility</div><div><b>✓</b> Independent business model</div></div>
</article>
<article className="price-card featured">
<span className="badge">Full platform</span>
<p className="eyebrow">Leashed Software</p><h3>Run the business</h3><p className="sub">For grooming businesses ready for one connected operating layer across customers, staff, commerce, leads, and reporting.</p>
<div className="big-price"><sup>$</sup>69</div><div className="per">per month</div>
<a className="button" href="/onboarding?type=franchise">Choose software</a>
<div className="price-features"><div><b>✓</b> CRM + customer and pet profiles</div><div><b>✓</b> Operations + POS + inventory</div><div><b>✓</b> Website + customer portal</div><div><b>✓</b> AI Ops + reporting</div><div><b>✓</b> Connected lead workflows</div></div>
</article>
</div>
</div>
</section>
      </div>
    </div>
  )
}
