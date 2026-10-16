import Classroom from "@/components/classroom";
import "../classroom.css";

// /learn/classroom — the owner's designed classroom canvas, mounted.
// Its API family (/api/identity, /api/courses, /api/school, /api/day,
// /api/workspace, /api/classroom) no longer runs on the island store:
// every route reads and writes the real lms schema under the signed-in
// portal session (lib/lms/classroom.ts), so the canvas shows the
// learner's actual enrollments, companion, progress and submissions.
// The canvas component itself is the owner's design and is mounted
// exactly as designed.
export default function Page() {
  return <Classroom />;
}
