import { getProgramBySlug, COURSES_PROGRAMS } from '@/lib/courses-data';
import { CoursePageBody } from '@/components/site/CoursePageBody';
import { DesignChrome } from '@/components/site/design-chrome';
import { SearchHome, queryFromSegments } from '@/components/site/shop/search-home';
import '../course.css';

export function generateStaticParams() {
  return COURSES_PROGRAMS.map((p) => ({ slug: p.slug }));
}

// Owner directive (2026-10-21): "Every page needs to be wrapped in the side
// chrome... the hamburger menu for the AI, the search bar, the navigation
// bar. None of the learned pages have that." The course DETAIL pages rode
// bare (ProgramDetailView with no chrome) while /learn and /learn/courses
// had it — every course page now carries the ONE global chrome.
export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const program = getProgramBySlug(slug);
  // No such course: the address serves the shop search for the slug's
  // words in place (owner doctrine 2026-10-22: no 404 pages).
  if (!program) {
    return (
      <DesignChrome>
        <SearchHome query={queryFromSegments([slug])} />
      </DesignChrome>
    );
  }
  return (
    <DesignChrome>
      <CoursePageBody program={program} />
    </DesignChrome>
  );
}
