import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { getActorIdFromRequest } from "@/lib/quick-actions/audit"
import { decideQualityFlag } from "@/lib/telemedicine/quality"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/admin/telemed/quality-flags/[id]/decide — clinical ops
// decides a quality flag (§11.1 / §11.4): resolve or dismiss, from open
// or acknowledged, stamping resolved_at. Status-guarded — deciding an
// already-decided flag changes nothing and answers 409. The decision's
// reasoning rides the audit row (the flag store carries no
// decision-notes column; the raiser's notes are never overwritten).
// Body: { action: "resolve" | "dismiss", note? }.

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
  const action = String(body?.action || "").trim()
  if (action !== "resolve" && action !== "dismiss") {
    return NextResponse.json(
      { error: "Decision must be 'resolve' or 'dismiss'." },
      { status: 400 },
    )
  }
  const note = body?.note ? String(body.note).trim().slice(0, 1000) : null
  const result = await withPg(async (client) => {
    return decideQualityFlag(client, tenant, actorId, req, id, action, note)
  }).catch(() => null)
  if (!result) {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  }
  if (!result.ok) {
    if (result.error === "not_found") {
      return NextResponse.json({ error: "Flag not found." }, { status: 404 })
    }
    return NextResponse.json(
      { error: `This flag is already ${result.status}.` },
      { status: 409 },
    )
  }
  return NextResponse.json({ flag: result.flag })
}
