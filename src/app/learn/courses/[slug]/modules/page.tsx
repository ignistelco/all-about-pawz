import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getProgramBySlug, COURSES_PROGRAMS } from "@/lib/courses-data"
import { DesignChrome } from "@/components/site/design-chrome"
import { SITE_URL } from "@/lib/site-url"
import "../../course.css"

export function generateStaticParams() {
  return COURSES_PROGRAMS.map((p) => ({ slug: p.slug }))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const program = getProgramBySlug(slug)
  if (!program) return {}
  return {
    title: `${program.title} — Full Course Catalog & Term Breakdown | All About Pawz`,
    description: `Every module of the ${program.title} track with hours, organized by term — ${program.totalModules} modules, ${program.totalClockHours} clock hours, ${program.totalWeeks} weeks.`,
    alternates: { canonical: `${SITE_URL}/learn/courses/${slug}/modules` },
  }
}

/**
 * The SEE ALL page behind "Explore the building blocks" (Jaizon
 * 2026-10-21): the course's FULL module catalog from lib/courses-data
 * (the Leashed Course Catalog & Syllabi) — every term, every module
 * with its hours — plus the term breakdown (technical / business /
 * applied split per term and for the program).
 */
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const program = getProgramBySlug(slug)
  if (!program) notFound()
  const p = program
  const enrollHref = `/learn/courses/${p.slug}/enroll`

  return (
    <DesignChrome>
      <div className="course-page">
        <section className="section" style={{ paddingTop: 44 }}>
          <div className="container">
            <div className="breadcrumbs">
              <Link href="/learn">Learn</Link>
              <span className="crumb-sep">/</span>
              <Link href="/learn/courses">Course catalog</Link>
              <span className="crumb-sep">/</span>
              <Link href={`/learn/courses/${p.slug}`}>{p.title}</Link>
              <span className="crumb-sep">/</span>
              <span>Full catalog</span>
            </div>
            <div className="section-head" style={{ marginTop: 26 }}>
              <div>
                <div className="eyebrow">{p.code} / Full course catalog</div>
                <h2>
                  Every module,
                  <br />
                  <em className="nobr">term by term.</em>
                </h2>
              </div>
              <p>
                {p.title} — {p.totalModules} modules · {p.totalClockHours} clock hours ·{" "}
                {p.totalWeeks} weeks · {p.termsCount} {p.termsCount === 1 ? "term" : "terms"}.
              </p>
            </div>

            {p.terms.map((t) => (
              <div key={t.termNumber} style={{ marginBottom: 44 }}>
                <div className="termband">
                  <span>
                    <b>
                      {t.name} — {t.durationWeeks}
                    </b>
                  </span>
                  <span>{t.modulesCount} modules</span>
                  <span>{t.termHours} hours</span>
                  <span>Technical {t.modulesSummary.technicalHours}h</span>
                  <span>Business {t.modulesSummary.businessHours}h</span>
                  <span>Applied {t.modulesSummary.appliedHours}h</span>
                </div>
                {t.courseHighlights.map((m) => (
                  <div className="modrow" key={m.code}>
                    <span className="code">{m.code}</span>
                    <div>
                      <h4>{m.title}</h4>
                      <p>{m.description}</p>
                    </div>
                    <span className="hrs">{m.hours} hrs</span>
                  </div>
                ))}
                {t.technicalModules
                  .filter((code) => !t.courseHighlights.some((h) => h.code === code))
                  .map((code) => (
                    <div className="modrow" key={code}>
                      <span className="code">{code}</span>
                      <div>
                        <h4>{code}</h4>
                      </div>
                    </div>
                  ))}
                {t.businessModules ? (
                  <div className="modrow">
                    <span className="code">BUSINESS</span>
                    <div>
                      <h4>{t.businessModules}</h4>
                    </div>
                    <span className="hrs">{t.businessHours} hrs</span>
                  </div>
                ) : null}
                {t.appliedModule ? (
                  <div className="modrow">
                    <span className="code">APPLIED</span>
                    <div>
                      <h4>{t.appliedModule}</h4>
                    </div>
                    <span className="hrs">{t.appliedHours} hrs</span>
                  </div>
                ) : null}
              </div>
            ))}

            <div className="seeall" style={{ justifyContent: "flex-start", paddingTop: 30 }}>
              <Link href={enrollHref}>Enroll in {p.title} →</Link>
            </div>
          </div>
        </section>
      </div>
    </DesignChrome>
  )
}
