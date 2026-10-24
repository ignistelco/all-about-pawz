import { getProgramBySlug, COURSES_PROGRAMS } from '@/lib/courses-data';
import { notFound } from "next/navigation";
import Link from "next/link";
import { CoursePageBody } from '@/components/site/CoursePageBody';
import { DesignChrome } from '@/components/site/design-chrome';
import { AuthorCard } from '@/components/pawz/AuthorCard';
import { getCourseAuthors } from '@/lib/lms/authors';
import { pgQuery } from '@/lib/pg';
import '../course.css';

export function generateStaticParams() {
  return COURSES_PROGRAMS.map((p) => ({ slug: p.slug }));
}

// Owner directive (2026-10-21): "Every page needs to be wrapped in the side
// chrome... the hamburger menu for the AI, the search bar, the navigation
// bar. None of the learned pages have that." The course DETAIL pages rode
// bare (ProgramDetailView with no chrome) while /learn and /learn/courses
// had it — every course page now carries the ONE global chrome.
//
// LMS fallback (2026-10-24): a slug with no static program is NOT
// automatically a 404 — it may be a published LMS course the static file
// never named. Only when neither source has it does the 2026-10-23
// 404 doctrine apply.
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const program = getProgramBySlug(slug);
  if (program) {
    // Author card for the static track, joined from its LMS course
    // (matched by code). A track with no LMS row renders no card —
    // never a fabricated author.
    let authors: Awaited<ReturnType<typeof getCourseAuthors>> = [];
    let stateBoardApproved: boolean | null = null;
    try {
      const rows = await pgQuery<{ id: string; state_board_approved: boolean | null }>(
        `SELECT id::text AS id, state_board_approved FROM lms.courses WHERE code = $1 LIMIT 1`,
        [program.code],
      );
      if (rows[0]) {
        authors = await getCourseAuthors(rows[0].id);
        stateBoardApproved = rows[0].state_board_approved;
      }
    } catch {
      // Author lookup failure never blocks the course page itself.
    }
    return (
      <DesignChrome>
        <CoursePageBody program={program} />
        <div style={{ maxWidth: 900, margin: '0 auto', padding: '0 20px 40px' }}>
          <AuthorCard authors={authors} stateBoardApproved={stateBoardApproved} />
        </div>
      </DesignChrome>
    );
  }

  const rows = await pgQuery<Record<string, any>>(
    `SELECT c.id::text AS id, c.title, c.description, c.category, c.course_type,
            c.difficulty_level, c.total_estimated_hours, c.state_board_approved,
            EXISTS (SELECT 1 FROM lms.course_versions v
                     WHERE v.course_id = c.id AND v.status = 'published') AS enrollable
       FROM lms.courses c
      WHERE c.slug = $1 AND c.is_published
      LIMIT 1`,
    [slug],
  );
  const lms = rows[0];
  if (!lms) notFound();
  const authors = await getCourseAuthors(String(lms.id));
  const enrollable = Boolean(lms.enrollable);
  return (
    <DesignChrome>
      <div style={{ maxWidth: 900, margin: '0 auto', padding: '40px 20px' }}>
        <h1 style={{ fontSize: 28, fontWeight: 700 }}>{String(lms.title)}</h1>
        {lms.description && <p style={{ marginTop: 12 }}>{String(lms.description)}</p>}
        <p style={{ marginTop: 12, fontSize: 14, color: '#555' }}>
          {[lms.category, lms.course_type, lms.difficulty_level].filter(Boolean).join(' · ')}
          {lms.total_estimated_hours != null ? ` · ${Number(lms.total_estimated_hours)} hours` : ''}
        </p>
        <p style={{ marginTop: 12, fontSize: 14 }}>
          {enrollable
            ? 'Open for enrollment.'
            : 'Not yet enrollable — curriculum not published.'}
        </p>
        {enrollable && (
          <Link
            href={`/learn/courses/${slug}/enroll`}
            style={{ display: 'inline-block', marginTop: 16, background: '#087b72', color: '#fff', padding: '12px 24px', borderRadius: 999, fontWeight: 700, textDecoration: 'none' }}
          >
            Enroll
          </Link>
        )}
        <div style={{ marginTop: 24 }}>
          <AuthorCard authors={authors} stateBoardApproved={lms.state_board_approved == null ? null : Boolean(lms.state_board_approved)} />
        </div>
      </div>
    </DesignChrome>
  );
}
