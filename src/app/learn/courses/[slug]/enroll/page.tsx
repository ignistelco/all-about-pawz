import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getProgramBySlug, COURSES_PROGRAMS } from "@/lib/courses-data"
import { DesignChrome } from "@/components/site/design-chrome"
import { EnrollCard } from "@/components/site/EnrollCard"
import { sessionForSiteFlow } from "@/lib/portal-session-scope"
import { pgQuery } from "@/lib/pg"
import { SITE_URL } from "@/lib/site-url"
import "../../course.css"

export const dynamic = "force-dynamic"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const program = getProgramBySlug(slug)
  if (!program) return {}
  return {
    title: `Enroll — ${program.title} | All About Pawz`,
    alternates: { canonical: `${SITE_URL}/learn/courses/${slug}/enroll` },
  }
}

/**
 * The enrollment flow (Jaizon 2026-10-21):
 *  - Not signed in → the card offers Google or email sign-in, both of
 *    which return the person to THIS card.
 *  - Signed in → the enrollment card: name, phone, address, and the
 *    chosen course (changeable). Submitting writes the real
 *    lms.enrollments row (via /api/learn/enroll) and lands the person
 *    in the classroom canvas — the platform's Learn door (owner's
 *    ruling 2026-10-22) — with the just-enrolled course open
 *    (Journey L11).
 */
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const program = getProgramBySlug(slug)
  // LMS fallback (2026-10-24): a published LMS course the static file
  // never named still gets an enroll page; the enroll route resolves
  // its slug to the LMS course under the same published gates.
  let lmsCourse: { title: string; code: string | null } | null = null
  if (!program) {
    const rows = await pgQuery<Record<string, any>>(
      `SELECT title, code FROM lms.courses WHERE slug = $1 AND is_published LIMIT 1`,
      [slug],
    )
    if (!rows[0]) notFound()
    lmsCourse = { title: String(rows[0].title), code: rows[0].code ? String(rows[0].code) : null }
  }

  const enrollPath = `/learn/courses/${slug}/enroll`
  const { user } = await sessionForSiteFlow()

  let initial = { name: "", phone: "", address: "", city: "", state: "", postalCode: "" }
  if (user) {
    const rows = await pgQuery<Record<string, any>>(
      `SELECT "firstName", "lastName", phone, address, city, state, "postalCode"
         FROM public.customers WHERE "userId" = $1 LIMIT 1`,
      [user.authUserId],
    )
    const c = rows[0]
    if (c) {
      initial = {
        name: [c.firstName, c.lastName].filter(Boolean).join(" "),
        phone: c.phone || "",
        address: c.address || "",
        city: c.city || "",
        state: c.state || "",
        postalCode: c.postalCode || "",
      }
    }
  }

  const courses = program
    ? COURSES_PROGRAMS.map((c) => ({ slug: c.slug, title: c.title, code: c.code }))
    : [...COURSES_PROGRAMS.map((c) => ({ slug: c.slug, title: c.title, code: c.code })), { slug, title: lmsCourse!.title, code: lmsCourse!.code ?? '' }]
  const pageTitle = program ? program.title : lmsCourse!.title
  const pageCode = program ? program.code : (lmsCourse!.code ?? '')

  return (
    <DesignChrome>
      <div className="course-page">
        <section className="section" style={{ paddingTop: 44 }}>
          <div className="container" style={{ maxWidth: 860 }}>
            <div className="breadcrumbs">
              <Link href="/learn">Learn</Link>
              <span className="crumb-sep">/</span>
              <Link href={`/learn/courses/${slug}`}>{pageTitle}</Link>
              <span className="crumb-sep">/</span>
              <span>Enroll</span>
            </div>
            <div className="section-head" style={{ marginTop: 26 }}>
              <div>
                <div className="eyebrow">{pageCode} / Enrollment</div>
                <h2>Enroll in {pageTitle}.</h2>
              </div>
              {program && (
                <p>
                  {program.totalModules} modules · {program.totalClockHours} clock hours ·{" "}
                  {program.totalWeeks} weeks
                </p>
              )}
            </div>

            {!user ? (
              <div className="overview-grid" style={{ gridTemplateColumns: "1fr" }}>
                <article className="overview-copy">
                  <div className="eyebrow">Sign in to enroll</div>
                  <h3>One account for everything at All About Pawz.</h3>
                  <p>
                    Sign in first — enrollment attaches to your account, and your course,
                    modules, and progress live in your customer portal.
                  </p>
                  <div className="actions" style={{ marginTop: 18, display: "flex", gap: 12, flexWrap: "wrap" }}>
                    <a
                      className="btn primary"
                      href={`/api/auth/google?portal=customer&next=${encodeURIComponent(enrollPath)}`}
                    >
                      Continue with Google <span>↗</span>
                    </a>
                    <Link className="btn secondary" href={`/access-customer?redirect=${encodeURIComponent(enrollPath)}`}>
                      Continue with email <span>↗</span>
                    </Link>
                  </div>
                </article>
              </div>
            ) : (
              <EnrollCard courses={courses} initialSlug={slug} initial={initial} />
            )}
          </div>
        </section>
      </div>
    </DesignChrome>
  )
}
