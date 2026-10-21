import { DesignChrome } from '@/components/site/design-chrome';
import { CoursesCatalogView } from '@/components/CoursesCatalogView';

// /learn — the Learning Academy (public catalog). Owner directive: every
// public surface carries the ONE global chrome (design header + teal
// newsletter band + the global footer) — the academy page is no exception.
// The deeper learn/ tree (admin, classroom, instructor, sign-in) stays
// unchromed: those are portal surfaces, not public pages.
export default function LearnPage() {
  return (
    <DesignChrome>
      <CoursesCatalogView />
    </DesignChrome>
  );
}
