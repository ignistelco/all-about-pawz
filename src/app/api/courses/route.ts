import { NextResponse } from "next/server";
import {
  classroomLearner,
  companionOf,
  loadCourseWork,
  publishedCatalog,
  visibleCourses,
} from "@/lib/lms/classroom";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// /api/courses — the canvas's course list, re-pointed from the island
// `course` table to the caller's REAL lms enrollments. Each course
// carries its companion built from lms modules/lessons/content_blocks/
// quizzes/assignments in authored order, a stable NUMERIC surrogate id
// (the canvas keys courses by number), and — as an extra field the
// canvas ignores — the lms uuid the classroom doors navigate with.
export async function GET() {
  try {
    const learner = await classroomLearner();
    if (!learner) {
      return NextResponse.json({ error: "not_signed_in" }, { status: 401 });
    }
    const courses = await visibleCourses(learner.userId);
    const catalog = await publishedCatalog(learner.userId);
    const { getAuthorsByCourseIds } = await import("@/lib/lms/authors");
    const authorsById = await getAuthorsByCourseIds([
      ...new Set([...courses.map((c) => c.uuid), ...catalog.map((c) => c.uuid)]),
    ]).catch(() => ({} as Record<string, unknown[]>));
    const out: Record<string, unknown>[] = [];
    for (const c of courses) {
      const work = await loadCourseWork(c.uuid, learner.userId);
      out.push({
        id: c.numericId,
        uuid: c.uuid,
        title: c.title,
        grade: c.difficultyLevel || "",
        area: c.category || c.courseType || "",
        statute: c.code || "",
        companion: companionOf(work),
        authors: authorsById[c.uuid] ?? [],
      });
    }
    return NextResponse.json({
      courses: out,
      catalog: catalog.map((c) => ({
        id: c.numericId,
        uuid: c.uuid,
        title: c.title,
        grade: c.difficultyLevel || "",
        area: c.category || c.courseType || "",
        statute: c.code || "",
        description: c.description || "",
        modules: c.modules,
        enrollable: c.enrollable,
        stateBoardApproved: (c as { stateBoardApproved?: boolean | null }).stateBoardApproved ?? null,
        authors: authorsById[c.uuid] ?? [],
      })),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to load courses." },
      { status: 500 },
    );
  }
}
