import { NextResponse } from "next/server";
import { classroomLearner } from "@/lib/lms/classroom";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// /api/identity — the classroom canvas's identity probe, re-pointed
// from the island visitor cookie (lib/visitor) to the portal session:
// the signed-in person's auth id IS the learner identity (the same
// door-free sessionForSiteFlow pattern /api/customer/learn uses).
// No session → { id: null } and the canvas shows its sign-in state.
export async function GET() {
  try {
    const learner = await classroomLearner();
    if (!learner) return NextResponse.json({ id: null, name: "Visitor" });
    return NextResponse.json({ id: learner.userId, name: learner.name });
  } catch {
    return NextResponse.json({ id: null, name: "Visitor" });
  }
}
