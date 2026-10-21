import Link from "next/link"
import "./learn.css"

/**
 * The Learn landing — Jaizon's learn-Landing.html, chrome-wrapped
 * (DesignChrome supplies the global header + the turquoise email band
 * + the global footer; his private header/footer/newsletter are not
 * rendered). Curriculum track cards link to the REAL course pages at
 * /learn/courses/<slug> (all 15 slugs verified in courses-data).
 * The paths section wires the learning ecosystem: Learning Academy →
 * the course catalog, Pawzsly U → the tracks, Pet Education Center →
 * /pet-education (the article library's own home).
 */

const TRACKS: { code: string; title: string; blurb: string; slug: string }[] = [
  { code: "ABT", title: "Animal Behavior Technician", blurb: "Behavior-focused animal care learning.", slug: "animal-behavior-technician" },
  { code: "ACA", title: "Animal Care Assistant", blurb: "Build practical foundations for animal care.", slug: "animal-care-assistant" },
  { code: "EQN", title: "Equine Nursing Technicians", blurb: "Focused learning for equine nursing support.", slug: "equine-nursing-technicians" },
  { code: "FEL", title: "Felines & Health", blurb: "Understand feline health and care fundamentals.", slug: "felines-and-health" },
  { code: "GRO", title: "Pet Grooming", blurb: "Develop practical grooming knowledge and technique.", slug: "pet-grooming" },
  { code: "GSP", title: "Grooming Salon Practice Management", blurb: "Learn the operational side of grooming practice.", slug: "grooming-salon-practice-management" },
  { code: "PRT", title: "Professional Trainer", blurb: "Structured learning for professional training practice.", slug: "professional-trainer" },
  { code: "PVM", title: "Pre-Veterinary Medicine", blurb: "Build a strong foundation for veterinary study.", slug: "pre-veterinary-medicine" },
  { code: "VET", title: "Veterinary Assistant", blurb: "Practical preparation for veterinary support roles.", slug: "veterinary-assistant" },
  { code: "VPM", title: "Veterinary Practice Management", blurb: "Learn the business and operational side of practice.", slug: "veterinary-practice-management" },
  { code: "VPT", title: "Veterinary Pathology Technician", blurb: "Explore specialized veterinary pathology learning.", slug: "veterinary-pathology-technician" },
  { code: "VST", title: "Veterinary Surgical Technician", blurb: "Build knowledge for veterinary surgical support.", slug: "veterinary-surgical-technician" },
  { code: "VTE", title: "Veterinary Technician", blurb: "Develop core knowledge for veterinary technician work.", slug: "veterinary-technician" },
  { code: "VTN", title: "Veterinary Technology", blurb: "Go deeper into veterinary technology concepts.", slug: "veterinary-technology" },
  { code: "ZKA", title: "Zookeeper Assistant", blurb: "Explore animal-care learning for zoological settings.", slug: "zookeeper-assistant" },
]

const STEPS: { no: string; title: string; body: string }[] = [
  { no: "01 / DISCOVER", title: "Start with the subject that matters.", body: "Choose a curriculum track based on the area of animal care, health, training, grooming, or management you want to explore." },
  { no: "02 / BUILD", title: "Build knowledge in sequence.", body: "Move from foundational concepts toward more focused material without losing the bigger picture." },
  { no: "03 / PRACTICE", title: "Connect lessons to real work.", body: "Use structured learning to make animal-care concepts easier to understand, remember, and apply." },
  { no: "04 / CONTINUE", title: "Keep going as your goals change.", body: "Return to learning whenever you need a refresher or want to move into a more specialized subject." },
]

export function LearnLanding() {
  return (
    <div className="learn-page">
      <main>
        <section className="hero">
          <div className="container hero-grid">
            <div className="hero-copy">
              <div className="kicker"><span className="dot" /><span className="eyebrow">All About Pawz / Learning</span></div>
              <h1>Learn with<br /><em>purpose.</em></h1>
              <p>
                Build practical animal-care knowledge through focused learning paths,
                professional curriculum tracks, and useful education designed to help you
                feel more prepared for the work that matters.
              </p>
              <div className="actions">
                <a className="btn primary" href="#tracks">Explore curriculum <span>↗</span></a>
                <a className="btn quiet" href="#paths">See learning paths <span>↗</span></a>
              </div>
              <div className="hero-note">
                <strong>Knowledge should move you forward.</strong>
                Start with the subject you need, then go deeper when you&apos;re ready.
              </div>
            </div>
            <aside className="hero-side">
              <div>
                <div className="eyebrow">The learning ecosystem</div>
                <h2>From first question to deeper expertise.</h2>
                <p>Choose a practical starting point, build confidence through structured lessons, and keep learning connected to real animal care.</p>
              </div>
              <div className="hero-side-mark" aria-hidden="true">↗</div>
            </aside>
          </div>
        </section>

        <section className="section" id="tracks">
          <div className="container">
            <div className="section-head">
              <div>
                <div className="eyebrow">Curriculum tracks</div>
                <h2>Find your <em>next subject.</em></h2>
              </div>
              <p>Explore focused programs across animal behavior, grooming, veterinary care, management, and specialized animal health.</p>
            </div>
            <div className="tracks">
              {TRACKS.map((t) => (
                <Link className="track" key={t.slug} href={`/learn/courses/${t.slug}`}>
                  <div className="track-top"><span className="trackcode">{t.code}</span><span className="track-arrow">↗</span></div>
                  <h3>{t.title}</h3>
                  <p>{t.blurb}</p>
                  <span className="track-link">Explore track <span>↗</span></span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        <section className="section learn-split" id="curriculum">
          <div className="container learn-split-grid">
            <div className="learn-intro">
              <div className="eyebrow">A connected learning experience</div>
              <h2>Knowledge for the <em>whole journey.</em></h2>
              <p>Start with a focused topic, build useful context, and continue into deeper curriculum when you are ready. The experience is designed to make learning feel practical rather than overwhelming.</p>
              <a className="btn" href="#paths" style={{ borderColor: "#fff", color: "#fff", marginTop: 12 }}>See learning paths <span>↗</span></a>
            </div>
            <div className="curriculum-list">
              {STEPS.map((s) => (
                <article className="curriculum-item" key={s.no}>
                  <span className="curriculum-no">{s.no}</span>
                  <div><h3>{s.title}</h3><p>{s.body}</p></div>
                  <span className="curriculum-arrow">↗</span>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="section paths" id="paths">
          <div className="container">
            <div className="section-head">
              <div>
                <div className="eyebrow">Learning ecosystem</div>
                <h2>Choose how you want to <em>learn.</em></h2>
              </div>
              <p>Different starting points, one clear goal: make animal-care knowledge more useful and easier to navigate.</p>
            </div>
            <div className="path-grid">
              <article className="path">
                <span className="path-no">01 / LEARNING ACADEMY</span>
                <h3>Learn what matters now.</h3>
                <p>Practical explainers and learning paths for everyday animal care and the questions that come up along the way.</p>
                <Link className="textlink" href="/learn/courses">Explore the academy <span>↗</span></Link>
              </article>
              <article className="path">
                <span className="path-no">02 / PAWZSLY U</span>
                <h3>Build your knowledge.</h3>
                <p>Structured lessons and curriculum tracks designed to make animal-care learning easier to understand and follow.</p>
                <a className="textlink" href="#tracks">Explore Pawzsly U <span>↗</span></a>
              </article>
              <article className="path">
                <span className="path-no">03 / PET EDUCATION CENTER</span>
                <h3>Find a trusted starting point.</h3>
                <p>Browse useful guidance, discover relevant subjects, and figure out what you want to learn next.</p>
                <Link className="textlink" href="/pet-education">Visit education center <span>↗</span></Link>
              </article>
            </div>
          </div>
        </section>

        <section className="cta">
          <div className="container cta-grid">
            <div>
              <div className="eyebrow" style={{ color: "#171916" }}>Learn with purpose</div>
              <h2>Better informed.<br />Better prepared.</h2>
            </div>
            <div className="cta-copy">
              <p>Whether you are exploring animal care for the first time or building professional knowledge, start with one subject and take the next step from there.</p>
              <a className="btn" href="#tracks">Browse curriculum tracks <span>↗</span></a>
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
