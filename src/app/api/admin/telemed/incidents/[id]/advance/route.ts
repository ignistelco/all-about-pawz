import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { getActorIdFromRequest } from "@/lib/quick-actions/audit"
import {
  advanceIncident,
  type AdvanceIncidentAction,
} from "@/lib/telemedicine/quality"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/admin/telemed/incidents/[id]/advance — clinical ops works
// an incident report (§11.3; the data graph's "Incident reviews ← M11
// Admin"): review takes an open incident under review (reviewed_by /
// reviewed_at stamped on the row); resolve records the outcome in the
// store's resolution_notes (required) from open or under_review; close
// seals a resolved incident. Status-guarded — re-advancing a moved
// incident changes nothing and answers 409.
// Body: { action: "review" | "resolve" | "close", resolutionNotes? }.

const ACTIONS: AdvanceIncidentAction[] = ["review", "resolve", "close"]

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const denied = await requireModuleApi("telemed", "write")
  if (denied) return denied
  const tenant = resolveTenantId(req)
  const actorId = await getActorIdFromRequest(req).catch(() => null)
  const { id } = await params
  let body: any = {}
  try {
    body = await req.json()
  } catch {
    /* validation below answers */
  }
  const action = String(body?.action || "").trim() as AdvanceIncidentAction
  if (!ACTIONS.includes(action)) {
    return NextResponse.json(
      { error: "Action must be 'review', 'resolve', or 'close'." },
      { status: 400 },
    )
  }
  const resolutionNotes = body?.resolutionNotes
    ? String(body.resolutionNotes).trim().slice(0, 4000)
    : null
  const result = await withPg(async (client) => {
    return advanceIncident(client, tenant, actorId, req, id, action, resolutionNotes)
  }).catch(() => null)
  if (!result) {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  }
  if (!result.ok) {
    if (result.error === "not_found") {
      return NextResponse.json({ error: "Incident not found." }, { status: 404 })
    }
    if (result.error === "resolution_required") {
      return NextResponse.json(
        { error: "Record how this incident was resolved — the resolution is the record." },
        { status: 400 },
      )
    }
    return NextResponse.json(
      { error: `This incident is already ${result.status}.` },
      { status: 409 },
    )
  }
  return NextResponse.json({ incident: result.incident })
}
