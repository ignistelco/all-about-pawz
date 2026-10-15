import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { rxSessionUser } from "@/lib/telemedicine/prescriptions"
import {
  getWorkbenchSurface,
  resolveWorkbenchActor,
} from "@/lib/telemedicine/workbench"
import { telemedSection } from "@/lib/telemed/surfaces"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// GET /api/telemed/workbench?section=<slug>&table=<table> — the read
// API behind the /vet working surfaces (TelemedSurface). The section +
// surface must exist in the registry and the caller's resolved role
// must belong to the section (admin oversees all); the query itself is
// scoped to the caller's own records in workbench.ts. Rows are display
// cells keyed by the registry's column keys, plus the record id and
// the action keys the row's state allows.
// ============================================================================

export async function GET(req: NextRequest) {
  const user = await rxSessionUser()
  if (!user) {
    return NextResponse.json({ ok: false, error: "Sign in required." }, { status: 401 })
  }
  const sectionSlug = req.nextUrl.searchParams.get("section") || ""
  const table = req.nextUrl.searchParams.get("table") || ""
  // The dashboard's profile cards ride the same API under a
  // pseudo-section; their queries self-scope to the caller's profile.
  const isDashboard = sectionSlug === "dashboard"
  const section = isDashboard ? null : telemedSection(sectionSlug)
  const surfaceKnown = isDashboard
    ? table === "vet_profiles" || table === "pharmacy_profiles"
    : Boolean(section?.surfaces.some((s) => s.table === table))
  if (!surfaceKnown) {
    return NextResponse.json({ ok: false, error: "That surface doesn't exist." }, { status: 404 })
  }
  const result = await withPg(async (client) => {
    const actor = await resolveWorkbenchActor(client, user)
    if (!actor) return { kind: "no_actor" as const }
    if (
      section &&
      actor.role !== "admin" &&
      !section.roles.includes(actor.role as "vet" | "pharmacy")
    ) {
      return { kind: "wrong_role" as const }
    }
    const rows = await getWorkbenchSurface(client, actor, sectionSlug, table)
    if (!rows) return { kind: "no_surface" as const }
    return { kind: "ok" as const, rows, role: actor.role }
  })
  if (!result) {
    return NextResponse.json({ ok: false, error: "Database unavailable." }, { status: 503 })
  }
  if (result.kind === "no_actor") {
    return NextResponse.json(
      { ok: false, error: "This account doesn't have a telemedicine workspace." },
      { status: 403 },
    )
  }
  if (result.kind === "wrong_role") {
    return NextResponse.json(
      { ok: false, error: "That section belongs to a different workspace." },
      { status: 403 },
    )
  }
  if (result.kind === "no_surface") {
    return NextResponse.json({ ok: false, error: "That surface doesn't exist." }, { status: 404 })
  }
  return NextResponse.json({ ok: true, role: result.role, rows: result.rows })
}
