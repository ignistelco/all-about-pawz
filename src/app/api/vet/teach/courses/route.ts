import { NextRequest, NextResponse } from "next/server"
import { teachSession, listTeachCourses, createTeachCourse } from "@/lib/lms/teach"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// GET lists the caller's authorable courses; POST creates a DRAFT
// (is_published forced false in createTeachCourse — no vet or
// contributor write can publish a course; admin publish is the gate).
export async function GET() {
  const actor = await teachSession()
  if (!actor) return NextResponse.json({ error: "Teach access required." }, { status: 403 })
  return NextResponse.json({ courses: await listTeachCourses(actor) })
}

export async function POST(req: NextRequest) {
  const actor = await teachSession()
  if (!actor) return NextResponse.json({ error: "Teach access required." }, { status: 403 })
  const body = await req.json().catch(() => ({}))
  const created = await createTeachCourse(actor, {
    title: String(body?.title || ""),
    code: typeof body?.code === "string" ? body.code : undefined,
    category: typeof body?.category === "string" ? body.category : undefined,
    description: typeof body?.description === "string" ? body.description : undefined,
  })
  if (!created) return NextResponse.json({ error: "Give the course a title." }, { status: 400 })
  return NextResponse.json({ course: created }, { status: 201 })
}
