import { getProgramBySlug, COURSES_PROGRAMS } from '@/lib/courses-data';
import { notFound } from "next/navigation";
import { CoursePageBody } from '@/components/site/CoursePageBody';
import { DesignChrome } from '@/components/site/design-chrome';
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
  // No such course: no such page. Owner ruling 2026-10-23 (revokes the 2026-10-22 no-404 doctrine): an address that matches nothing is GONE - a true 404. No search page served in its place, no redirect.
  if (!program) notFound();
  return (
    <DesignChrome>
      <CoursePageBody program={program} />
    </DesignChrome>
  );
}
