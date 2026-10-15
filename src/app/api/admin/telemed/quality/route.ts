import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { getActorIdFromRequest } from "@/lib/quick-actions/audit"
import {
  isFlagSeverity,
  isFlagTargetType,
  listAdminIncidents,
  listAdminQualityFlags,
  raiseQualityFlag,
} from "@/lib/telemedicine/quality"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/admin/telemed/quality — the clinical-quality desk (Telemedicine
// tree §11; the original tree's /vet/admin/clinical-quality +
// /vet/admin/incidents, "clinical ops — admin role only"; the data
// graph's "Clinical quality flags ← M11 Admin" + "Incident reviews
// ← M11 Admin").
//
// GET — the tenant's two §11 queues: quality flags and incident
//   reports, read from the stores the vet faces write.
// POST — raise a quality flag (§11.1). The target is validated in the
//   tenant and the vet the flag concerns is DERIVED from it (a vet
//   target is its own subject; a session takes the session's vet; a
//   prescription takes its session's vet; a pharmacy concerns no
//   vet). Decisions happen at quality-flags/[id]/decide; incident
//   review at incidents/[id]/advance.
// ============================================================================

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("telemed", "read")
  if (denied) return denied
  const tenant = resolveTenantId(req)
  const out = await withPg(async (client) => {
    const [flags, incidents] = await Promise.all([
      listAdminQualityFlags(client, tenant),
      listAdminIncidents(client, tenant),
    ])
    return { flags, incidents }
  }).catch(() => null)
  if (!out) {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  }
  return NextResponse.json({
    ...out,
    counts: { flags: out.flags.length, incidents: out.incidents.length },
  })
}

export async function POST(req: NextRequest) {
  const denied = await requireModuleApi("telemed", "write")
  if (denied) return denied
  const tenant = resolveTenantId(req)
  const actorId = await getActorIdFromRequest(req).catch(() => null)
  let body: any = {}
  try {
    body = await req.json()
  } catch {
    /* validation below answers */
  }
  const targetType = body?.targetType ? String(body.targetType).trim() : ""
  const targetId = body?.targetId ? String(body.targetId).trim() : ""
  const flagType = body?.flagType
    ? String(body.flagType).trim().slice(0, 100)
    : ""
  const severityRaw = body?.severity
    ? String(body.severity).trim()
    : "warning"
  const notes = body?.notes ? String(body.notes).trim().slice(0, 4000) : null
  if (!isFlagTargetType(targetType)) {
    return NextResponse.json(
      { error: "Target must be a vet, session, prescription, or pharmacy." },
      { status: 400 },
    )
  }
  if (!targetId || !UUID_RE.test(targetId)) {
    return NextResponse.json(
      { error: "The flag's target is not a valid id." },
      { status: 400 },
    )
  }
  if (!flagType) {
    return NextResponse.json(
      { error: "Name the kind of flag being raised." },
      { status: 400 },
    )
  }
  if (!isFlagSeverity(severityRaw)) {
    return NextResponse.json(
      { error: "Severity must be info, warning, serious, or critical." },
      { status: 400 },
    )
  }
  const result = await withPg(async (client) => {
    return raiseQualityFlag(client, tenant, actorId, req, {
      targetType,
      targetId,
      flagType,
      severity: severityRaw,
      notes,
    })
  }).catch(() => null)
  if (!result) {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  }
  if (!result.ok) {
    return NextResponse.json(
      { error: "That target does not exist in this tenant." },
      { status: 404 },
    )
  }
  return NextResponse.json({ flag: result.flag }, { status: 201 })
}
