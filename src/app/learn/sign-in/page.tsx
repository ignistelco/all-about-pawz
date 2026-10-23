import { permanentRedirect } from "next/navigation";

// This route used to render an EnrollingSoon placeholder. The
// platform's Learn door is the classroom canvas at /learn/classroom
// (owner's ruling 2026-10-22): the canvas is lms-backed (courses,
// modules, lessons, enrollments) and portal-session authenticated,
// and that is where this route sends learners now. (An earlier
// version of this note sent learners to /customer/learn on the
// island-verdict reasoning that the canvas was disconnected from
// lms — that verdict was superseded; see the header on
// src/components/classroom.tsx.)
export default function Page() {
  // Legacy alias: ONE permanent redirect (308) to the canonical canvas.
  permanentRedirect("/learn/classroom");
}
