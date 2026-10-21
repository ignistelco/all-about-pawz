import type { Metadata } from "next"
import "./etriage-marketing.css"

// ---------------------------------------------------------------------------
// /e-triage — direct conversion of the owner's e-triage-marketing.html
// mockup (2026-10-20): identical structure, classes, CSS (etriage-marketing
// .css, scoped under .etriage-mkt), and copy. The mockup's announcement bar,
// header, and footer are NOT ported — DesignChrome (the (site) layout)
// supplies the repo header, the teal newsletter band, and the global
// footer. The mockup's final CTA pointed at the e-triage.html file; that
// page is the /e-triage/onboard route in the app.
// ---------------------------------------------------------------------------

export const metadata: Metadata = {
  title: "e-Triage — All About Pawz",
}

export default function ETriageMarketingPage() {
  return (
    <div className="etriage-mkt">
      <section className="hero">
        <div className="container hero-grid">
          <div>
            <p className="eyebrow">All About Pawz e-Triage</p>
            <h1>
              Know what to do <em>next.</em>
            </h1>
            <p className="hero-copy">
              A guided digital starting point for pet-care questions — helping you organize what is
              happening, understand the next step, and decide when professional veterinary care may
              be needed.
            </p>
            <a className="btn" href="#start">
              Start e-Triage
            </a>
            <a className="btn secondary" href="#how" style={{ marginLeft: "8px" }}>
              How it works
            </a>
          </div>
          <div className="hero-card">
            <div className="big">01</div>
            <h3>Start with what you see.</h3>
            <p>
              Describe your pet&apos;s situation and work through a guided experience before deciding
              what comes next.
            </p>
          </div>
        </div>
      </section>

      <section className="section" id="how">
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">The experience</p>
              <h2>
                A calmer way
                <br />
                to start.
              </h2>
            </div>
            <p>
              e-Triage is designed as a first step — not a replacement for a veterinarian. The goal
              is to help make the next decision clearer.
            </p>
          </div>

          <div className="steps">
            <article className="step">
              <span className="step-num">01 / DESCRIBE</span>
              <h3>Tell us what&apos;s happening.</h3>
              <p>
                Start with the signs, symptoms, concerns, and details you notice about your pet.
              </p>
            </article>
            <article className="step">
              <span className="step-num">02 / UNDERSTAND</span>
              <h3>Work through the guidance.</h3>
              <p>
                Move through a structured experience that helps organize the situation and possible
                next steps.
              </p>
            </article>
            <article className="step">
              <span className="step-num">03 / ACT</span>
              <h3>Know where to go next.</h3>
              <p>
                Use the result to decide whether monitoring, contacting a veterinary professional,
                or seeking urgent care is appropriate.
              </p>
            </article>
          </div>
        </div>
      </section>

      <section className="dark" id="benefits">
        <div className="container dark-grid">
          <div>
            <p className="eyebrow">Why e-Triage</p>
            <h2>
              Less guessing.
              <br />
              <em>More direction.</em>
            </h2>
            <p>
              Pet concerns can be stressful, especially when you are unsure whether something is
              minor or needs attention. e-Triage creates a clear starting point for the
              conversation.
            </p>
          </div>
          <div className="benefits">
            <div className="benefit">
              <b>01</b>
              <span>A structured first step when you are unsure what to do.</span>
            </div>
            <div className="benefit">
              <b>02</b>
              <span>
                Helps organize the information you may want to share with a veterinary professional.
              </span>
            </div>
            <div className="benefit">
              <b>03</b>
              <span>Designed around practical next-step guidance.</span>
            </div>
            <div className="benefit">
              <b>04</b>
              <span>Available as part of the All About Pawz digital care experience.</span>
            </div>
          </div>
        </div>
      </section>

      <section className="section boundary">
        <div className="container boundary-grid">
          <div>
            <p className="eyebrow">Important</p>
            <h2>e-Triage helps you decide what to do next.</h2>
            <p>
              It does not replace a veterinary examination, diagnosis, treatment plan, or emergency
              care. When your pet appears seriously ill or injured, seek appropriate veterinary care
              immediately.
            </p>
          </div>
          <div className="list">
            <div>Not a diagnosis or veterinary examination</div>
            <div>Not a substitute for professional veterinary care</div>
            <div>Urgent or emergency concerns require appropriate immediate care</div>
            <div>Use professional veterinary guidance whenever you are concerned about your pet</div>
          </div>
        </div>
      </section>

      <section className="audience" id="who">
        <div className="container">
          <div className="section-head">
            <div>
              <p className="eyebrow">Built for real pet moments</p>
              <h2>
                One starting point.
                <br />
                Many situations.
              </h2>
            </div>
            <p>
              e-Triage can be useful whenever you have a question about what you are seeing and need
              help thinking through the next step.
            </p>
          </div>
          <div className="audience-grid">
            <article className="audience-card">
              <span>01</span>
              <h3>Something changed</h3>
              <p>Your pet is behaving differently or showing a new concern.</p>
            </article>
            <article className="audience-card">
              <span>02</span>
              <h3>You&apos;re unsure</h3>
              <p>You don&apos;t know whether a concern can wait or needs attention.</p>
            </article>
            <article className="audience-card">
              <span>03</span>
              <h3>You need context</h3>
              <p>You want to organize what you are noticing before contacting a professional.</p>
            </article>
            <article className="audience-card">
              <span>04</span>
              <h3>You need a next step</h3>
              <p>You want a clearer path toward the appropriate care option.</p>
            </article>
          </div>
        </div>
      </section>

      <section className="cta" id="start">
        <div className="container">
          <p className="eyebrow">Your next step</p>
          <h2>
            Start with a little <em>clarity.</em>
          </h2>
          <p>
            When you&apos;re ready, enter the e-Triage experience and begin with what you know about
            your pet and what you&apos;re seeing.
          </p>
          <a className="btn" href="/e-triage/onboard">
            Start e-Triage
          </a>
        </div>
      </section>
    </div>
  )
}
