import Classroom from "@/components/classroom";
import { DesignChrome } from "@/components/site/design-chrome";
import "../classroom.css";

// /learn/classroom — the owner's designed classroom canvas, mounted.
// Its API family (/api/identity, /api/courses, /api/school, /api/day,
// /api/workspace, /api/classroom) no longer runs on the island store:
// every route reads and writes the real lms schema under the signed-in
// portal session (lib/lms/classroom.ts), so the canvas shows the
// learner's actual enrollments, companion, progress and submissions.
// The canvas component itself is the owner's design and is mounted
// exactly as designed.
// Owner directive 2026-10-21: the learning center rides in the SITE
// chrome like every other public surface — the global header is how a
// learner sees they're signed in. The canvas itself is unchanged.
export default function Page() {
  return (
    <DesignChrome>
      <link rel="stylesheet" href="/fonts/fonts.css" />
      <Classroom />
    </DesignChrome>
  );
}
