// Partner Hub — exact conversion of partner-Hub.html (2026-10-21).
// Mockup chrome replaced by the repo DesignChrome; body sections, copy,
// classes and in-page anchors carried over exactly. The mockup's
// prototype (space-z.ai) application links are wired to the site's real
// onboarding doors — the same targets this page's previous face used —
// and the brand opt-out band points at the real /brand-opt-out claim page.
export default function PartnerHubLanding() {
  return (
    <div className="phub-scope">
      <section className="partner-hero" id="partner-paths">
        <div>
          <div className="eyebrow">All About Pawz · Partnerships</div>
          <h1>Good things happen when we work together.</h1>
          <p>Four doors in — pick the one that fits your business. Every application is reviewed by our partnerships team and tracked from the moment you submit it.</p>
          <div className="buttons">
            <a className="btn primary" href="#partner-options">Find your partnership</a>
            <a className="btn secondary" href="#how-it-works">How it works</a>
          </div>
        </div>
        <div className="partner-art" aria-label="All About Pawz partnership overview">
          <div className="partner-panel">
            <div className="kicker">One connected pet-care marketplace</div>
            <h3>Different businesses. One better experience.</h3>
            <p>Care, services, prescriptions and products—connected through All About Pawz.</p>
            <div className="ad-footer"><span>Partnerships at All About Pawz</span><span className="dot"></span></div>
          </div>
        </div>
      </section>

      <section className="path-section" id="partner-options">
        <div className="wrap">
          <div className="section-head">
            <div><div className="eyebrow">Choose your path</div><h2>Find your place in the ecosystem.</h2></div>
            <p>Whether you provide care, deliver services, dispense prescriptions or sell products, there’s a clear path to get started. Choose the application that matches your business.</p>
          </div>
          <div className="path-grid">
            <article className="path-card" id="veterinary">
              <div className="number">01 · VETERINARY</div>
              <h3>Veterinary Partners</h3>
              <p>Get vet leads by zip code, or join the vet portal to answer pet parents on Pawzsly and run telemedicine sessions.</p>
              <div className="path-actions"><a className="path-link" href="/onboarding?type=veterinarian">Apply as a veterinarian <span aria-hidden="true"> ↗</span></a></div>
            </article>
            <article className="path-card dark" id="grooming">
              <div className="number">02 · GROOMING &amp; LEASHED</div>
              <h3>Grooming Partners &amp; Leashed</h3>
              <p>Independent groomers and salon owners can take bookings through All About Pawz—or run their whole business on Leashed, our software platform.</p>
              <div className="path-actions">
                <a className="path-link" href="/onboarding?type=groomer">Apply as a groomer ↗</a>
                <a className="path-link secondary" href="/onboarding?type=franchise">Apply for Leashed ↗</a>
              </div>
            </article>
            <article className="path-card orange" id="pharmacy">
              <div className="number">03 · PHARMACY</div>
              <h3>Pharmacy Partners</h3>
              <p>Licensed pharmacies can fill prescriptions for our customers and telemedicine patients, with a full audit trail.</p>
              <div className="path-actions"><a className="path-link" href="/onboarding?type=pharmacy">Apply as a pharmacy ↗</a></div>
            </article>
            <article className="path-card" id="sellers">
              <div className="number">04 · SELLERS &amp; BRANDS</div>
              <h3>Sellers &amp; Brands</h3>
              <p>Sell on the All About Pawz marketplace. Brand authorization is verified before listings go live.</p>
              <div className="path-actions"><a className="path-link" href="/become-a-seller">Start selling ↗</a></div>
            </article>
          </div>
        </div>
      </section>

      <section className="process" id="how-it-works">
        <div className="wrap process-grid">
          <div className="process-copy">
            <div className="eyebrow">A clear process</div>
            <h2>From application to next step.</h2>
            <p>Every application goes to our partnerships team for review. The process starts with choosing the right path and submitting the details for your business.</p>
          </div>
          <div className="process-steps">
            <div className="process-step"><div className="step-no">STEP 01</div><div><h3>Choose your partner type.</h3><p>Select the application that best matches your business and the way you want to participate.</p></div></div>
            <div className="process-step"><div className="step-no">STEP 02</div><div><h3>Submit your application.</h3><p>Use the relevant application link to send your business details to the All About Pawz team.</p></div></div>
            <div className="process-step"><div className="step-no">STEP 03</div><div><h3>Our team reviews it.</h3><p>Applications are reviewed by the partnerships team and tracked from submission.</p></div></div>
          </div>
        </div>
      </section>

      <section className="optout" id="brand-opt-out">
        <div className="optout-inner">
          <div className="optout-copy">
            <div className="eyebrow">For manufacturers</div>
            <h2>Brand opt-out</h2>
            <p>If you manufacture a brand sold on our marketplace and want it removed, file a brand opt-out claim. Claims are recorded, verified, and answered by our team.</p>
          </div>
          <a className="btn secondary" href="/brand-opt-out">Ask about a brand claim ↗</a>
        </div>
      </section>
    </div>
  );
}
