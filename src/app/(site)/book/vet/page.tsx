import type { Metadata } from "next";
import Link from "next/link";
import { SITE_URL } from "@/lib/site-url";
import "./vet-landing.css";

// ---------------------------------------------------------------------------
// /book/vet — Book Veterinary Care landing (exact conversion of
// veterinary_booking_landing.html, owner-supplied 2026-10-21): mockup
// chrome replaced by the repo DesignChrome; sections and copy carried
// over. The landing routes to the actual booking stepper at
// /book/vet/book — landing first, stepper second, the same shape as
// e-Triage (marketing → onboard).
// ---------------------------------------------------------------------------

export const metadata: Metadata = {
  title: "Book Veterinary Care | All About Pawz",
  description:
    "Find the right veterinary pathway, prepare the information your care team needs, and move from concern to care.",
  alternates: { canonical: `${SITE_URL}/book/vet` },
};

export default function BookVetLandingPage() {
  return (
    <div className="vet-scope">
      <section className="hero">
        <div className="container heroGrid">
          <div>
            <div className="eyebrow">Book Veterinary Care</div>
            <h1>Care that starts with knowing what comes next.</h1>
            <p>Find the right veterinary pathway, prepare the information your care team needs, and move from concern to care without making the process harder than it needs to be.</p>
            <p style={{ marginTop: "28px" }}>
              <Link className="btn" href="/book/vet/book">Book veterinary care →</Link>
            </p>
          </div>
          <div className="heroArt">
            <div className="artCard">
              <div className="eyebrow">A clearer care journey</div>
              <h2>One place to prepare, book, and follow through.</h2>
              <span className="pill">Appointments</span>
              <span className="pill">Telemedicine*</span>
              <span className="pill">Workup handoff</span>
              <span className="pill">Follow-up</span>
            </div>
          </div>
        </div>
      </section>

      <section className="section white">
        <div className="container">
          <div className="eyebrow">How it works</div>
          <h2>Less friction. More useful information.</h2>
          <p className="lead">The booking experience is designed around the information a veterinary team needs, while keeping the owner experience simple.</p>
          <div className="grid3">
            <div className="card"><b>01 · FIND</b><h3>Choose your care path.</h3><p>Start with the reason for care and the kind of support you need.</p></div>
            <div className="card"><b>02 · PREPARE</b><h3>Bring the story with you.</h3><p>Capture your pet&apos;s basics, what changed, timing, and relevant context.</p></div>
            <div className="card"><b>03 · FOLLOW THROUGH</b><h3>Keep care connected.</h3><p>Use the workup and appointment information as the bridge into the next step.</p></div>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="container">
          <div className="eyebrow">The care journey</div>
          <h2>Start where you are.</h2>
          <div className="steps">
            <div className="step"><b>01</b><h3>Concern</h3><p>Something changed and you want help deciding what to do.</p></div>
            <div className="step"><b>02</b><h3>Intake</h3><p>Answer focused questions so the care team has useful context.</p></div>
            <div className="step"><b>03</b><h3>Appointment</h3><p>Book the appropriate veterinary pathway when available.</p></div>
            <div className="step"><b>04</b><h3>Follow-up</h3><p>Carry the workup forward instead of starting from zero.</p></div>
          </div>
        </div>
      </section>

      <section className="band">
        <div className="container bandGrid">
          <div>
            <div className="eyebrow" style={{ color: "#ff8056" }}>Ready when you are</div>
            <h2>Let&apos;s get your pet to the right next step.</h2>
          </div>
          <div>
            <p>For urgent or emergency concerns, use e-Triage or seek local emergency veterinary care. Availability and service coverage depend on location.</p>
            <Link className="btn" href="/book/vet/book">Start booking →</Link>
          </div>
        </div>
      </section>

      <section className="section white">
        <div className="container">
          <div className="eyebrow">Questions</div>
          <h2>Before you book.</h2>
          <div className="faq">
            <div><strong>Can I start with e-Triage?</strong><p>Yes. e-Triage can organize a concern and help determine an appropriate next step before booking when appropriate.</p></div>
            <div><strong>What should I have ready?</strong><p>Your pet&apos;s name, species, age, main concern, timing, and relevant history are useful starting points.</p></div>
            <div><strong>Is this a diagnosis?</strong><p>No. Booking and e-Triage do not replace a veterinary examination or diagnosis.</p></div>
            <div><strong>What if this is an emergency?</strong><p>Do not wait for a routine appointment. Use the emergency pathway or contact a local emergency veterinary facility.</p></div>
          </div>
        </div>
      </section>
    </div>
  );
}
