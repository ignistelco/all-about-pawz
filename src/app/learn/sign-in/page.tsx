import { redirect } from "next/navigation";

// This route used to render an EnrollingSoon placeholder. The
// platform's real Learn experience — the learner's enrolled courses,
// lessons, quizzes, grades and progress over the lms.* stores — lives
// in the customer portal at /customer/learn, and that is where this
// route sends learners now. (The designed canvas in
// src/components/classroom.tsx is NOT the platform's classroom: it
// drives a separate visitor-workspace data model — lib/db.ts reads a
// singular `course` table with companion JSON, keyed by visitor
// cookie — disconnected from lms enrollments, courses and progress.
// Mounting it here would show learners a parallel universe. See the
// header note on classroom.tsx.)
export default function Page() {
  redirect("/customer/learn");
}
