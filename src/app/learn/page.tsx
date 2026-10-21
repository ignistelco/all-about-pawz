import type { Metadata } from "next"
import { DesignChrome } from '@/components/site/design-chrome';
import { LearnLanding } from '@/components/site/LearnLanding';
import { SITE_URL } from '@/lib/site-url';

// /learn — the Learn landing (Jaizon's learn-Landing.html, 2026-10-21):
// the learning ecosystem home. Pawzsly U (curriculum tracks + courses)
// lives here; the course catalog stays at /learn/courses and Pet
// Education (the article library) at /pet-education. Owner directive:
// every public surface carries the ONE global chrome (design header +
// teal newsletter band + the global footer). The deeper learn/ tree
// (admin, classroom, instructor, sign-in) stays unchromed: those are
// portal surfaces, not public pages.

export const metadata: Metadata = {
  title: "Learn — All About Pawz",
  description:
    "Build practical animal-care knowledge through focused learning paths, professional curriculum tracks, and useful education from All About Pawz.",
  alternates: { canonical: `${SITE_URL}/learn` },
}

export default function LearnPage() {
  return (
    <DesignChrome>
      <LearnLanding />
    </DesignChrome>
  );
}
