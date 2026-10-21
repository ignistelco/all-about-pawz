// Pet Insurance — exact conversion of pet-insurance.html (2026-10-21).
// Mockup chrome replaced by the repo DesignChrome; body sections, copy,
// classes and in-page anchors carried over exactly.
export default function PetInsuranceLanding() {
  return (
    <div className="ins-scope">
      <section className="ins-hero" id="insurance">
        <div className="container">
          <div className="ins-hero-grid">
            <div>
              <p className="eyebrow">Insurance / Protect the plan</p>
              <h1>When the unexpected happens, <em>be ready.</em></h1>
              <p className="ins-hero-copy">Pet insurance can help make eligible veterinary expenses easier to manage. Explore the benefits, understand the tradeoffs, and compare coverage before you need it.</p>
              <div className="actions"><a className="btn primary" href="#get-insurance">Get Pet Insurance</a><a className="btn secondary" href="#carriers">Explore Carriers</a></div>
            </div>
            <aside className="hero-card">
              <div><span className="card-index">01 / PROTECTION</span><h2>Coverage that helps you stay focused on care.</h2><p>The right policy can provide a financial cushion for covered accidents, illnesses, and other eligible veterinary expenses.</p></div>
              <div className="hero-card-bottom"><span>Compare before you buy</span><strong>Care first.</strong></div>
            </aside>
          </div>
        </div>
      </section>
      <section className="ins-section" id="get-insurance">
        <div className="container">
          <div className="section-head"><div><p className="eyebrow">The benefits</p><h2>More confidence when care gets complicated.</h2></div><p>Insurance is not a replacement for routine budgeting. It is a way to prepare for eligible costs that can arrive when your pet needs more than everyday care.</p></div>
          <div className="benefits">
            <article className="benefit"><span className="benefit-num">01 / ACCIDENTS</span><div><h3>Handle the unexpected.</h3><p>Help manage eligible expenses tied to injuries and accidents, depending on the policy and coverage you select.</p></div></article>
            <article className="benefit"><span className="benefit-num">02 / ILLNESS</span><div><h3>Plan for bigger diagnoses.</h3><p>Coverage may help with eligible treatment for illnesses and conditions that begin after applicable waiting periods.</p></div></article>
            <article className="benefit"><span className="benefit-num">03 / CHOICE</span><div><h3>Protect your options.</h3><p>A stronger financial cushion can give you more room to focus on the veterinary care conversation instead of only the immediate price.</p></div></article>
          </div>
        </div>
      </section>
      <section className="ins-section coverage-section">
        <div className="container">
          <div className="section-head"><div><p className="eyebrow">Know what you&apos;re buying</p><h2>Look past the monthly premium.</h2></div><p>Policies can differ substantially. Compare the pieces that determine what you pay, what is covered, and how reimbursement works.</p></div>
          <div className="coverage-grid">
            <article className="coverage-card"><span>Coverage</span><h3>Accident + illness</h3><p>Many policies combine accident and illness protection. Some also offer accident-only options or optional wellness benefits.</p></article>
            <article className="coverage-card"><span>Cost sharing</span><h3>Deductible + reimbursement</h3><p>Compare what you pay before reimbursement and the percentage of eligible covered expenses the policy reimburses.</p></article>
            <article className="coverage-card"><span>Limits</span><h3>Annual maximums</h3><p>Check whether the policy has an annual benefit limit and understand how that limit applies to covered expenses.</p></article>
            <article className="coverage-card"><span>Fine print</span><h3>Exclusions + waiting periods</h3><p>Pre-existing conditions, waiting periods, age rules, state availability, and other exclusions can materially change coverage.</p></article>
          </div>
          <p className="disclaimer">Insurance availability, pricing, eligibility, coverage, reimbursement, exclusions, and policy terms vary by carrier, plan, pet, location, and state. Review the actual policy documents before purchase.</p>
        </div>
      </section>
      <section className="ins-section carrier-wrap" id="carriers">
        <div className="container">
          <div className="carrier-panel">
            <div className="carrier-grid">
              <div>
                <p className="eyebrow">Carrier conversations</p>
                <h2>The right carrier matters as much as the right coverage.</h2>
                <p className="lead">All About Pawz can make the carrier decision feel less like a research project and more like a clear comparison. This section is designed to grow into a curated carrier marketplace as partnerships are finalized.</p>
                <div className="carrier-list"><div className="carrier-item">Coverage options</div><div className="carrier-item">Plan flexibility</div><div className="carrier-item">Claims experience</div><div className="carrier-item">State availability</div></div>
              </div>
              <aside className="carrier-card">
                <span className="mini">Carrier marketplace</span>
                <h3>Built for the next conversation.</h3>
                <p>Carrier names, logos, quote flows, disclosures, and partner details can be introduced here once commercial relationships and approvals are finalized.</p>
                <a className="btn" href="#carrier-discussion">Discuss Carrier Partnerships</a>
              </aside>
            </div>
          </div>
        </div>
      </section>
      <section className="ins-section compare-section" id="carrier-discussion">
        <div className="container">
          <div className="section-head"><div><p className="eyebrow">How we&apos;ll organize it</p><h2>Make insurance easier to understand.</h2></div><p>Keep the experience focused on the decisions that actually matter instead of burying pet parents in insurance jargon.</p></div>
          <div className="compare-box">
            <div className="compare-row"><div className="label">01 / Coverage</div><h3>What does the plan actually cover?</h3><p>Accidents, illnesses, exams, medications, therapies, wellness options, and exclusions can all vary.</p></div>
            <div className="compare-row"><div className="label">02 / Cost</div><h3>What happens when you file a claim?</h3><p>Look at deductibles, reimbursement levels, annual limits, premiums, and the policy&apos;s claim calculation method.</p></div>
            <div className="compare-row"><div className="label">03 / Fit</div><h3>Does it make sense for this pet?</h3><p>Age, breed, location, existing conditions, budget, and the level of financial protection you want all matter.</p></div>
          </div>
        </div>
      </section>
      <section className="final-cta">
        <div className="container"><p className="eyebrow">Pet insurance</p><h2>Protect the care you never want to <em>postpone.</em></h2><p>Explore coverage, compare carriers, and choose a plan with the details clearly in front of you.</p><div className="actions" style={{ justifyContent: "center" }}><a className="btn primary" href="#carriers">Explore Carriers</a><a className="btn secondary" href="#get-insurance">Review Benefits</a></div></div>
      </section>
    </div>
  );
}
