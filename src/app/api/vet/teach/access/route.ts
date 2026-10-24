import { NextResponse } from "next/server"
import { teachSession, listTeachCourses } from "@/lib/lms/teach"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET /api/vet/teach/access — the Teach door's own gate answer: whether
// this identity may author (instructor / vet roster / contributor),
// and the courses they may author. Admin scope alone is NOT a pass.
export async function GET() {
  const actor = await teachSession()
  if (!actor) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Teach is for veterinarians and course instructors: an active instructor assignment, a vet roster record, or an accepted contributor invitation is required.",
      },
      { status: 403 },
    )
  }
  const courses = await listTeachCourses(actor)
  return NextResponse.json({
    ok: true,
    actor: {
      isInstructor: actor.isInstructor,
      isVet: actor.isVet,
      isContributor: actor.isContributor,
    },
    courses,
  })
}
