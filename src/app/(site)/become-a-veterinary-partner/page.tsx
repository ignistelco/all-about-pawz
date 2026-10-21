import type { Metadata } from "next"
import { SITE_URL } from "@/lib/site-url"
import "./vetpartners.css"

export const metadata: Metadata = {
  title: "Become a Veterinary Partner | All About Pawz",
  description:
    "Join the marketplace as a veterinary partner. Create your professional account, tell us about your practice, and choose how you want to connect with pet parents — through local care referrals, digital veterinary services, or both.",
  alternates: { canonical: `${SITE_URL}/become-a-veterinary-partner` },
}

/**
 * /become-a-veterinary-partner — a NEW route combining TWO of Jaizon's
 * veterinary partner designs into ONE page (directive 2026-10-21: the
 * two vet pages combine into one "Become a Veterinary Partner" page,
 * the same treatment as the seller and grooming-partner combinations):
 *   Primary skeleton — all-about-pawz-veterinary-partners.html:
 *     hero, trust strip, partner paths, credentials, onboarding steps,
 *     dark network section, application section, teal final CTA.
 *   Folded in from become-a-veterinary-partner.html (unique sections):
 *     "Expertise should carry your name." benefits, the Pawzsly /
 *     Pawzsly U / vet portal callout with the "One application."
 *     ten-row application outline, and the final disclaimer.
 * Where both files cover the same beat (hero, paths, steps, final CTA)
 * the primary's version stands. The primary file's demo signup form is
 * NOT carried: its own copy states it creates no account, so the
 * application section wires to the real onboarding door instead
 * (/onboarding?type=veterinarian — the live precedent on
 * /veterinary-partners), with the form's own labels as the card copy.
 * Chrome-wrapped: the global header/footer win; neither file's own
 * header, footer, or announcement bar is carried. Per standing
 * conversion law, section numbering is removed throughout and the
 * templates' display type is normalized to Inter.
 */
export default function VeterinaryPartnerPage() {
  return (
    <div className="vp-page">
      <section className="hero vet-hero">
        <div className="hero-copy">
          <div className="eyebrow">All About Pawz · Veterinary partner network</div>
          <h1>
            Your expertise.
            <br />
            <span className="headline-accent">More pets helped.</span>
          </h1>
          <p>
            Join the marketplace as a veterinary partner. Create your professional account, tell us about your
            practice, and choose how you want to connect with pet parents—through local care referrals, digital
            veterinary services, or both.
          </p>
          <div className="buttons">
            <a className="btn primary" href="#signup">
              Create partner account <span aria-hidden="true">↗</span>
            </a>
            <a className="btn secondary" href="#partner-paths">
              Explore partner paths
            </a>
          </div>
          <div className="hero-proof">
            <span className="proof-dot"></span>
            <span>For licensed veterinary professionals</span>
            <span className="proof-divider">/</span>
            <span>Credential verification required</span>
          </div>
        </div>
        <div className="vet-hero-art" aria-label="Illustration of veterinary care connecting with pet parents">
          <div className="vet-orbit vet-orbit-one"></div>
          <div className="vet-orbit vet-orbit-two"></div>
          <div className="vet-clinic-card">
            <div className="clinic-top">
              <span className="clinic-cross">+</span>
              <div>
                <b>PARTNER PRACTICE</b>
                <small>Veterinary care, connected</small>
              </div>
              <span className="clinic-status">
                <i></i> PROFILE
              </span>
            </div>
            <div className="clinic-main">
              <div className="clinic-symbol">✚</div>
              <div>
                <strong>Care starts with trust.</strong>
                <p>Professional expertise. Clear next steps.</p>
              </div>
            </div>
            <div className="clinic-bottom">
              <span>LICENSED PROFESSIONALS</span>
              <span className="clinic-line"></span>
              <span>✳</span>
            </div>
          </div>
          <div className="vet-float vet-float-top">
            <span className="vet-float-icon">⌖</span>
            <div>
              <b>Local connections</b>
              <small>Reach your service area</small>
            </div>
          </div>
          <div className="vet-float vet-float-bottom">
            <span className="vet-float-icon teal">♡</span>
            <div>
              <b>Professional profile</b>
              <small>Your practice, your credentials</small>
            </div>
          </div>
          <span className="vet-spark vet-spark-a">✳</span>
          <span className="vet-spark vet-spark-b">✦</span>
          <span className="vet-art-caption">Better connections. Better care.</span>
        </div>
      </section>

      <section className="trust-strip">
        <div className="trust-inner">
          <span>VETERINARY PARTNERS</span>
          <b>Independent clinics</b>
          <i></i>
          <b>Veterinary professionals</b>
          <i></i>
          <b>Digital care providers</b>
          <i></i>
          <b>Multi-location practices</b>
        </div>
      </section>

      <section className="section white" id="partner-paths">
        <div className="wrap">
          <div className="section-head">
            <div>
              <div className="eyebrow">Choose how you participate</div>
              <h2>One marketplace. Your kind of practice.</h2>
            </div>
            <p>
              Create one partner account and select the services that fit your practice. You can express interest in
              one path or both, then complete the relevant practice and professional verification steps.
            </p>
          </div>
          <div className="vet-path-grid">
            <article className="vet-path-card">
              <div className="vet-path-art local-art">
                <div className="local-pin">⌖</div>
                <div className="local-ring ring-a"></div>
                <div className="local-ring ring-b"></div>
                <span className="local-paw">✣</span>
                <span className="local-label">YOUR SERVICE AREA</span>
              </div>
              <div className="vet-path-copy">
                <div className="module-number">LOCAL CARE</div>
                <h3>Connect with nearby pet parents.</h3>
                <p>
                  Make your practice discoverable to people looking for veterinary care in the areas you serve. Set up
                  your clinic profile and define your service area.
                </p>
                <ul>
                  <li>Practice and location profile</li>
                  <li>Service-area preferences</li>
                  <li>Local care connection opportunities</li>
                </ul>
                <label className="path-select">
                  <input type="checkbox" name="partnerPath" value="local" defaultChecked />
                  <span>Include local care connections</span>
                  <i>✓</i>
                </label>
              </div>
            </article>
            <article className="vet-path-card">
              <div className="vet-path-art digital-art">
                <div className="digital-window">
                  <span className="digital-dot"></span>
                  <span className="digital-dot"></span>
                  <span className="digital-dot"></span>
                  <div className="digital-cross">+</div>
                  <div className="digital-wave"></div>
                  <span className="digital-caption">VETERINARY EXPERTISE</span>
                </div>
                <span className="digital-spark">✳</span>
              </div>
              <div className="vet-path-copy">
                <div className="module-number">DIGITAL VETERINARY CARE</div>
                <h3>Bring your expertise online.</h3>
                <p>
                  Explore digital veterinary services, structured case information, and opportunities to help pet
                  parents understand the next step in their care journey.
                </p>
                <ul>
                  <li>Professional profile and credentials</li>
                  <li>Digital service preferences</li>
                  <li>Availability and service setup</li>
                </ul>
                <label className="path-select">
                  <input type="checkbox" name="partnerPath" value="digital" />
                  <span>Include digital care services</span>
                  <i>✓</i>
                </label>
              </div>
            </article>
          </div>
          <p className="vet-path-note">
            <span>✳</span> Select either path or both. Your selections will be included in your partner account setup.
          </p>
        </div>
      </section>

      <section className="section sage-section">
        <div className="wrap">
          <div className="section-head">
            <div>
              <div className="eyebrow">Built around professional trust</div>
              <h2>Your credentials matter. Your time does, too.</h2>
            </div>
            <p>
              Partner onboarding is designed to gather the right information, verify professional credentials, and
              help your practice present its services clearly to pet parents.
            </p>
          </div>
          <div className="benefit-grid">
            <article className="benefit-card">
              <div className="benefit-symbol teal-symbol">✓</div>
              <div className="module-number">VERIFIED PROFILE</div>
              <h3>Show your professional standing.</h3>
              <p>
                Provide your veterinary license details and practice information so eligibility can be reviewed before
                relevant services go live.
              </p>
              <span className="card-underline"></span>
            </article>
            <article className="benefit-card benefit-featured">
              <div className="benefit-symbol">⌖</div>
              <div className="module-number">RIGHT-FIT CONNECTIONS</div>
              <h3>Define where and how you work.</h3>
              <p>
                Set your locations, service areas, and partner preferences around your practice’s actual capabilities.
              </p>
              <span className="card-underline"></span>
            </article>
            <article className="benefit-card">
              <div className="benefit-symbol teal-symbol">↗</div>
              <div className="module-number">CLEAR NEXT STEPS</div>
              <h3>Build your partner profile.</h3>
              <p>
                Organize your services, professional details, and supporting documents in a consistent onboarding
                journey.
              </p>
              <span className="card-underline"></span>
            </article>
          </div>
        </div>
      </section>

      <section className="section white">
        <div className="wrap">
          <div className="vp-head">
            <h2>Expertise should carry your name.</h2>
            <p>
              Partner with All About Pawz to put licensed veterinary guidance closer to the pet parents who need it.
            </p>
          </div>
          <div className="vp-benefits">
            <article className="vp-benefit">
              <span className="tag">Credited expertise</span>
              <h3>Your guidance, your credentials.</h3>
              <p>
                Answers carry your name and credentials, so pet parents know the guidance comes from a licensed
                veterinarian.
              </p>
            </article>
            <article className="vp-benefit">
              <span className="tag">Local reach</span>
              <h3>Meet local pet parents.</h3>
              <p>
                Connect with Memphis-area families looking for a clinic they can trust — as leads in your zip codes or
                as telemedicine visits.
              </p>
            </article>
            <article className="vp-benefit">
              <span className="tag">Better visits</span>
              <h3>Start with better questions.</h3>
              <p>Clients who read vetted guidance arrive with better questions and clearer expectations.</p>
            </article>
          </div>
        </div>
      </section>

      <section className="section white" id="onboarding">
        <div className="wrap">
          <div className="section-head">
            <div>
              <div className="eyebrow">Partner onboarding</div>
              <h2>Set up your account in clear steps.</h2>
            </div>
            <p>
              Start with your login, then add your practice and professional information. Keep your details together
              as you work through the partner setup process.
            </p>
          </div>
          <div className="vet-steps">
            <article className="vet-step">
              <span>ACCOUNT</span>
              <div className="vet-step-icon">↗</div>
              <h3>Create your login.</h3>
              <p>Use a professional email and secure password to start your partner account.</p>
            </article>
            <article className="vet-step">
              <span>PRACTICE</span>
              <div className="vet-step-icon">⌂</div>
              <h3>Add your practice.</h3>
              <p>Enter your clinic or professional entity, contact details, and locations.</p>
            </article>
            <article className="vet-step">
              <span>CREDENTIALS</span>
              <div className="vet-step-icon">✓</div>
              <h3>Submit for verification.</h3>
              <p>Provide license information and the required supporting documents.</p>
            </article>
            <article className="vet-step">
              <span>SERVICES</span>
              <div className="vet-step-icon">✳</div>
              <h3>Finish your profile.</h3>
              <p>Choose your partner services and complete the required setup before activation.</p>
            </article>
          </div>
        </div>
      </section>

      <section className="section dark-section">
        <div className="wrap">
          <div className="seller-tools-grid">
            <div className="seller-tools-copy">
              <div className="eyebrow">Your practice, connected</div>
              <h2>Care works better when the next step is clear.</h2>
              <p>
                All About Pawz brings pet parents and pet-focused businesses into one marketplace. Veterinary partners
                help make trusted professional care easier to discover—while maintaining the boundaries, standards, and
                responsibilities of veterinary practice.
              </p>
              <a className="btn light-btn" href="#signup">
                Set up your partner account <span>↗</span>
              </a>
            </div>
            <div className="vet-network-visual">
              <div className="vet-network-ring"></div>
              <div className="vet-network-ring ring-inner"></div>
              <svg viewBox="0 0 500 420" role="presentation" aria-hidden="true">
                <path d="M250 210 L115 95 M250 210 L385 95 M250 210 L115 325 M250 210 L385 325" />
              </svg>
              <div className="network-node network-center">
                <span>✚</span>
                <b>
                  VETERINARY
                  <br />
                  PARTNER
                </b>
              </div>
              <div className="network-node net-one">
                <span>⌂</span>
                <b>Practice</b>
                <small>Clinic profile</small>
              </div>
              <div className="network-node net-two">
                <span>⌖</span>
                <b>Local care</b>
                <small>Service area</small>
              </div>
              <div className="network-node net-three">
                <span>✓</span>
                <b>Credentials</b>
                <small>Verification</small>
              </div>
              <div className="network-node net-four">
                <span>♡</span>
                <b>Pet parents</b>
                <small>Marketplace</small>
              </div>
              <div className="network-foot">A CONNECTED PET-CARE JOURNEY</div>
            </div>
          </div>
        </div>
      </section>

      <section className="section alt-section">
        <div className="wrap vp-split">
          <aside className="vp-callout">
            <p className="vp-kicker">More ways to contribute</p>
            <h2>Pawzsly, Pawzsly U, and the vet portal.</h2>
            <p>
              Pet parents can describe symptoms to Pawzsly and get an urgency read. Cases that need a vet can be routed
              to a partner. Veterinarians can also share knowledge through Pawzsly U.
            </p>
            <div className="vp-actions">
              <a className="vp-btn secondary" href="#signup">
                Talk to our team
              </a>
            </div>
          </aside>
          <div>
            <div className="vp-head vp-head-block">
              <h2>One application. A clear path forward.</h2>
              <p>
                The partner application covers both paths. Choose lead-only or telemedicine in step one, then complete
                the verification and practice details.
              </p>
            </div>
            <div className="vp-application">
              <div className="vp-app-row">
                <div>
                  <h3>Practice &amp; entity</h3>
                  <p>Tell us about your practice and professional entity.</p>
                </div>
              </div>
              <div className="vp-app-row">
                <div>
                  <h3>Contact &amp; service area</h3>
                  <p>Provide contact details and the areas you serve.</p>
                </div>
              </div>
              <div className="vp-app-row">
                <div>
                  <h3>Identity &amp; tax packet</h3>
                  <p>Complete the required identity and tax information.</p>
                </div>
              </div>
              <div className="vp-app-row">
                <div>
                  <h3>License &amp; credentials</h3>
                  <p>Submit the professional credentials used for verification.</p>
                </div>
              </div>
              <div className="vp-app-row">
                <div>
                  <h3>Professional documents</h3>
                  <p>Provide the documents required for your partner profile.</p>
                </div>
              </div>
              <div className="vp-app-row">
                <div>
                  <h3>Services</h3>
                  <p>Choose the services and capabilities you want represented.</p>
                </div>
              </div>
              <div className="vp-app-row">
                <div>
                  <h3>Payout setup</h3>
                  <p>Complete payout setup through Stripe Connect.</p>
                </div>
              </div>
              <div className="vp-app-row">
                <div>
                  <h3>Policy acceptance</h3>
                  <p>Review and accept the applicable partner policies.</p>
                </div>
              </div>
              <div className="vp-app-row">
                <div>
                  <h3>State placement</h3>
                  <p>Confirm your states of licensure and telemedicine eligibility where applicable.</p>
                </div>
              </div>
              <div className="vp-app-row">
                <div>
                  <h3>Submit &amp; resume</h3>
                  <p>Progress saves as a draft so you can return and finish the application.</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="section application-section" id="signup">
        <div className="wrap application-wrap">
          <div className="application-intro">
            <div className="eyebrow">Veterinary partner signup</div>
            <h2>Start with your professional account.</h2>
            <p>
              Create your partner login and select how your practice wants to participate. The next onboarding stages
              cover practice details, license verification, services, and any required business setup.
            </p>
            <div className="application-aside">
              <span className="aside-mark">✚</span>
              <div>
                <b>Professional verification comes first.</b>
                <small>Only appropriately verified partners should be activated for veterinary services.</small>
              </div>
            </div>
            <div className="signup-checklist">
              <b>Your signup checklist</b>
              <span>
                <i>✓</i> Login details
              </span>
              <span>
                <i>✓</i> Practice information
              </span>
              <span>
                <i>✓</i> License and credentials
              </span>
              <span>
                <i>✓</i> Partner services
              </span>
            </div>
          </div>
          <div className="apply-card">
            <div className="form-heading">
              <span>CREATE PARTNER ACCOUNT</span>
            </div>
            <div className="form-row">
              <span className="apply-label">I’m signing up as</span>
              <p className="apply-types">
                Individual licensed veterinarian · Veterinary practice / clinic · Multi-location practice group ·
                Digital veterinary care provider
              </p>
            </div>
            <div className="form-row">
              <span className="apply-label">Partner services</span>
              <div className="signup-paths">
                <a href="/onboarding?type=veterinarian">
                  <span>
                    <b>Local care connections</b>
                    <small>Clinic profile and service-area preferences</small>
                  </span>
                  <i>↗</i>
                </a>
                <a href="/onboarding?type=veterinarian">
                  <span>
                    <b>Digital veterinary services</b>
                    <small>Professional profile for eligible digital care offerings</small>
                  </span>
                  <i>↗</i>
                </a>
              </div>
            </div>
            <a className="btn primary submit-btn" href="/onboarding?type=veterinarian">
              Create partner account <span>↗</span>
            </a>
          </div>
        </div>
      </section>

      <section className="cta seller-cta">
        <div className="cta-inner">
          <div>
            <div className="eyebrow">All About Pawz veterinary partners</div>
            <h2>Make trusted veterinary care easier to find.</h2>
          </div>
          <div>
            <p>Create your partner account, select your path, and take the first step toward joining the marketplace.</p>
            <a className="btn" href="/onboarding?type=veterinarian">
              Create partner account <span>↗</span>
            </a>
          </div>
        </div>
      </section>

      <section className="vp-final-note">
        <div className="wrap">
          <p className="vp-disclaimer">
            Pawzsly provides general guidance only and is not a substitute for veterinary care. Licensed veterinarians
            only; credentials are verified before anything goes live.
          </p>
        </div>
      </section>
    </div>
  )
}
