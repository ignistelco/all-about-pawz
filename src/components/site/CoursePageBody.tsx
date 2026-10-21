import Link from "next/link"
import type { ProgramDetails } from "@/lib/courses-data"
import { CourseToggles } from "./CourseToggles"

/**
 * The course page — Jaizon's course template (the 15 uploaded files are
 * one shared design) rendered with the REAL catalog data in its slots
 * (lib/courses-data = the Leashed Course Catalog & Syllabi):
 *  - "Explore the building blocks" = the course's OWN first six modules
 *    (code, title, description) — course-specific, per his mockup ruling
 *    2026-10-21 — followed by the SEE ALL redirect to the full catalog.
 *  - Course topics = HIS template's five-topic curriculum section
 *    (structure, titles, classes verbatim from his file), each topic
 *    populated ONLY from this course's real catalog fields — the
 *    template's own scaffolding/publishing-note text never renders.
 *    The term-by-term catalog lives on the See All (modules) page.
 *  - Enroll enters /learn/courses/<slug>/enroll.
 * Chrome + the global turquoise email bar come from DesignChrome; his
 * files' private header/footer/newsletter never render.
 */
export function CoursePageBody({ program }: { program: ProgramDetails }) {
  const p = program
  const allHighlights = p.terms.flatMap((t) => t.courseHighlights)
  const blocks = allHighlights.slice(0, 6)
  const modulesHref = `/learn/courses/${p.slug}/modules`
  const enrollHref = `/learn/courses/${p.slug}/enroll`

  // HIS template's five curriculum topics (titles verbatim), each
  // populated ONLY from this course's real catalog fields — none of
  // the template's scaffolding or publishing-note text ever renders.
  const hourSplit: string[] = []
  if (p.donutData.technical > 0) hourSplit.push(`Technical — ${p.donutData.technical} hours`)
  if (p.donutData.businessPersonal > 0)
    hourSplit.push(`Business & personal — ${p.donutData.businessPersonal} hours`)
  if (p.donutData.applied > 0) hourSplit.push(`Applied — ${p.donutData.applied} hours`)
  const topics: { title: string; paragraphs: string[]; bullets: string[] }[] = [
    {
      title: "Course introduction & learning outcomes",
      paragraphs: p.overviewParagraphs,
      bullets: p.coreCompetencies.map((c) => c.label),
    },
    {
      title: "Core curriculum & subject areas",
      paragraphs: [p.programObjective],
      bullets: allHighlights.map((m) => `${m.code} — ${m.title} (${m.hours} hrs)`),
    },
    {
      title: "Learning activities & assessment",
      paragraphs: [p.overviewParagraphs[0]],
      bullets: [`${p.totalModules} modules · ${p.totalClockHours} clock hours`, ...hourSplit],
    },
    {
      title: "Course format & learner support",
      paragraphs: [p.scheduleWeekly],
      bullets: [
        p.totalWeeksFormatted,
        p.partTimeWeeksFormatted,
        `Admission: ${p.admissionRequirements}`,
        `${p.termsCount} ${p.termsCount === 1 ? "term" : "terms"} · ${p.totalModules} modules`,
      ],
    },
    {
      title: "Completion & progression",
      paragraphs: p.completionRequirements.slice(0, 1),
      bullets: [
        ...p.completionRequirements.slice(1),
        `Credential: ${p.credential}`,
        `Capstone: ${p.capstoneCode}`,
      ],
    },
  ]

  return (
    <div className="course-page">
      <CourseToggles />
      <section className="hero" id="top">
        <div className="container">
          <div className="breadcrumbs">
            <Link href="/learn">Learn</Link>
            <span className="crumb-sep">/</span>
            <Link href="/learn/courses">Course catalog</Link>
            <span className="crumb-sep">/</span>
            <span>{p.title}</span>
          </div>
          <div className="hero-grid">
            <div className="hero-copy">
              <div className="kicker">
                <span className="dot"></span>
                <span className="eyebrow">Pawzsly U / Course catalog</span>
              </div>
              <h1>
                {p.title} <em>Track.</em>
              </h1>
              <p>
                Explore the {p.title} learning track. Review the course information, understand
                the subject focus, and find the next step that fits your learning goals.
              </p>
              <div className="actions">
                <a className="btn primary" href="#curriculum">
                  Explore course topics <span>↗</span>
                </a>
                <a className="btn secondary" href="#overview">
                  Course overview <span>↓</span>
                </a>
                <Link className="btn secondary" href={enrollHref}>
                  Enroll <span>↗</span>
                </Link>
              </div>
            </div>
            <aside className="hero-panel">
              <div>
                <div className="eyebrow">A focused learning track</div>
                <h2>{p.heroQuote}</h2>
                <p>
                  {p.stats.weeks} · {p.stats.modules} · {p.stats.hours} · {p.stats.credential}
                </p>
              </div>
              <div className="panel-bottom">
                <span className="panel-label">{p.title}</span>
                <span className="panel-mark">↗</span>
              </div>
            </aside>
          </div>
        </div>
      </section>

      <nav className="quicknav" aria-label="On this page">
        <div className="container quicknav-inner">
          <a href="#overview">Overview</a>
          <a href="#focus">What you&apos;ll explore</a>
          <a href="#curriculum">Course topics</a>
          <a href="#pathways">Next steps</a>
          <a href="#faq">Questions</a>
        </div>
      </nav>

      <section className="section" id="overview">
        <div className="container">
          <div className="section-head">
            <div>
              <div className="eyebrow">01 / Course overview</div>
              <h2>
                Start with a clearer <em>understanding.</em>
              </h2>
            </div>
            <p>{p.subtitle}</p>
          </div>
          <div className="overview-grid">
            <article className="overview-copy">
              <div className="eyebrow">The learning focus</div>
              <h3>{p.programObjective}</h3>
              {p.overviewParagraphs.map((para, i) => (
                <p key={i}>{para}</p>
              ))}
            </article>
            <aside className="overview-aside">
              <div>
                <div className="eyebrow">A practical perspective</div>
                <h3>{p.tagline}</h3>
                <p>{p.scheduleWeekly}</p>
              </div>
              <div className="aside-foot">
                {p.title} · {p.credential}
              </div>
            </aside>
          </div>
        </div>
      </section>

      <section className="section" id="focus">
        <div className="container">
          <div className="section-head">
            <div>
              <div className="eyebrow">02 / Learning focus</div>
              <h2>
                Explore the <em>building blocks.</em>
              </h2>
            </div>
            <p>
              Six of this course&apos;s own modules — a preview of the full catalog. See all{" "}
              {p.totalModules} modules and the term breakdown on the catalog page.
            </p>
          </div>
          <div className="feature-grid">
            {blocks.map((m, i) => (
              <article className="feature" key={m.code}>
                <span className="feature-no">
                  {String(i + 1).padStart(2, "0")} / {m.code}
                </span>
                <h3>{m.title}</h3>
                <p>{m.description}</p>
              </article>
            ))}
          </div>
          <div className="seeall">
            <Link href={modulesHref}>See all modules &amp; term breakdown →</Link>
          </div>
        </div>
      </section>

      <section className="section curriculum" id="curriculum">
        <div className="container">
          <div className="section-head">
            <div>
              <div className="eyebrow">03 / Course topics</div>
              <h2>
                A closer look at the <em>subject.</em>
              </h2>
            </div>
            <p>Expand each topic to preview its focus.</p>
          </div>
          <div className="curriculum-list">
            {topics.map((topic, i) => (
              <article className="module" key={topic.title}>
                <button
                  className="module-toggle"
                  aria-expanded={i === 0 ? "true" : "false"}
                  type="button"
                >
                  <span className="module-no">{String(i + 1).padStart(2, "0")}</span>
                  <span className="module-title">{topic.title}</span>
                  <span className="module-icon">+</span>
                </button>
                <div className={i === 0 ? "module-content open" : "module-content"}>
                  {topic.paragraphs.map((para, j) => (
                    <p key={j}>{para}</p>
                  ))}
                  {topic.bullets.length > 0 && (
                    <ul>
                      {topic.bullets.map((b) => (
                        <li key={b}>{b}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="section pathway" id="pathways">
        <div className="container">
          <div className="section-head">
            <div>
              <div className="eyebrow">04 / Continue learning</div>
              <h2>
                Keep your learning <em>moving.</em>
              </h2>
            </div>
            <p>Connect this course category to the wider All About Pawz learning experience.</p>
          </div>
          <div className="path-grid">
            <article className="path">
              <span className="path-no">01 / DISCOVER</span>
              <h3>Browse the course catalog.</h3>
              <p>Compare subject areas and find another learning track that supports your interests.</p>
              <Link href="/learn/courses">
                Explore all courses <span>↗</span>
              </Link>
            </article>
            <article className="path">
              <span className="path-no">02 / DEEPEN</span>
              <h3>Build your knowledge.</h3>
              <p>Continue exploring structured learning through the Pawzsly U experience.</p>
              <Link href="/learn">
                Explore Pawzsly U <span>↗</span>
              </Link>
            </article>
            <article className="path">
              <span className="path-no">03 / GET SUPPORT</span>
              <h3>Have a question?</h3>
              <p>Reach out for help with course information, enrollment, or navigating the learning experience.</p>
              <Link href="/docs">
                Contact support <span>↗</span>
              </Link>
            </article>
          </div>
        </div>
      </section>

      <section className="section" id="faq">
        <div className="container">
          <div className="section-head">
            <div>
              <div className="eyebrow">05 / Helpful information</div>
              <h2>
                Questions before you <em>begin?</em>
              </h2>
            </div>
            <p>Answers to common course-page questions.</p>
          </div>
          <div className="faq-list">
            <article className="faq-item">
              <button className="faq-toggle" type="button" aria-expanded="true">
                What is the {p.title} course about?<span>+</span>
              </button>
              <div className="faq-answer open">{p.overviewParagraphs[0]}</div>
            </article>
            <article className="faq-item">
              <button className="faq-toggle" type="button" aria-expanded="false">
                How long is the course, and how is it delivered?<span>+</span>
              </button>
              <div className="faq-answer">
                {p.totalWeeksFormatted} ({p.totalWeeks} weeks · {p.partTimeWeeksFormatted}) ·{" "}
                {p.totalModules} modules · {p.totalClockHours} clock hours. Schedule:{" "}
                {p.scheduleWeekly}. Admission: {p.admissionRequirements}.
              </div>
            </article>
            <article className="faq-item">
              <button className="faq-toggle" type="button" aria-expanded="false">
                Does completing this course qualify me for a specific role?<span>+</span>
              </button>
              <div className="faq-answer">
                Review the official course terms and credential information. Do not assume a course
                completion grants a license, certification, or professional qualification unless
                the program explicitly confirms it.
              </div>
            </article>
            <article className="faq-item">
              <button className="faq-toggle" type="button" aria-expanded="false">
                Who can I contact if I need help?<span>+</span>
              </button>
              <div className="faq-answer">
                Use the Open a Ticket link in the Support section of the footer to contact the All
                About Pawz support team.
              </div>
            </article>
          </div>
        </div>
      </section>

      <section className="cta">
        <div className="container cta-grid">
          <div>
            <div className="eyebrow" style={{ color: "#171b19" }}>
              {p.title}
            </div>
            <h2>
              Make room for
              <br />
              better understanding.
            </h2>
          </div>
          <div className="cta-copy">
            <p>Explore the course topics, review the official program details, and take the next step when you&apos;re ready.</p>
            <Link className="btn" href={enrollHref}>
              Enroll in this course <span>↗</span>
            </Link>
          </div>
        </div>
      </section>
    </div>
  )
}
