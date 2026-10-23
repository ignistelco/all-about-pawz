import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { resolveTenantId } from "@/lib/admin-api"
import { requireModuleApi } from "@/lib/admin/modules"
import { getActorIdFromRequest } from "@/lib/quick-actions/audit"
import {
  getTelemedRegulatory,
  setStateVcprRuleLegalReview,
} from "@/lib/telemedicine/regulatory"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ============================================================================
// /api/admin/telemed/regulatory — Telemedicine §21, regulatory &
// compliance: the per-state rules table (state_vcpr_rules) with its
// legal-review stamps, licensure coverage (veterinarian_licenses,
// the partner's pharmacy_profiles license state), the §6.2
// controlled-substances posture (the DEA gate AND the state flag
// both enforced at transmission), and the payments-compliance record
// state (consultation_payments under the decided agency /
// destination-charge model). See src/lib/telemedicine/regulatory.ts
// for the full §21 census — every section names its source store and
// gaps are stated on the shape (non-resident pharmacy licenses have
// no store). Admin-gated like every /api/admin/telemed route (§11
// idiom).
//
// GET: the regulatory read (writes nothing).
// POST (BL-14, the legal-review desk): action
//   "mark_legal_reviewed" | "clear_legal_review" { stateCode } →
//   stamp or clear the state rule's legal_reviewed /
//   legal_reviewed_at / legal_reviewed_by, audited
//   (vcpr_rule.legal_reviewed / vcpr_rule.legal_review_cleared). The
//   stamp is the acting admin's id.
// ============================================================================

export async function GET(req: NextRequest) {
  const denied = await requireModuleApi("telemed", "read")
  if (denied) return denied
  const tenant = resolveTenantId(req)
  const out = await withPg(async (client) => {
    return getTelemedRegulatory(client, tenant)
  }).catch(() => null)
  if (!out) {
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  }
  return NextResponse.json(out)
}

export async function POST(req: NextRequest) {
  const denied = await requireModuleApi("telemed", "write")
  if (denied) return denied
  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ ok: false, error: "bad_json" }, { status: 400 })
  }
  const action = String(body?.action || "").trim()
  if (action !== "mark_legal_reviewed" && action !== "clear_legal_review") {
    return NextResponse.json(
      { ok: false, error: "bad_action", message: "action must be mark_legal_reviewed | clear_legal_review." },
      { status: 400 },
    )
  }
  const stateCode = String(body?.stateCode || "").trim().toUpperCase()
  if (!/^[A-Z]{2}$/.test(stateCode)) {
    return NextResponse.json(
      { ok: false, error: "bad_state_code", message: "stateCode must be a two-letter state code." },
      { status: 400 },
    )
  }
  const tenant = resolveTenantId(req)
  const actorAuthUserId = await getActorIdFromRequest(req)
  const out = await withPg(async (client) => {
    return setStateVcprRuleLegalReview(client, {
      tenantId: tenant,
      stateCode,
      reviewed: action === "mark_legal_reviewed",
      actorAuthUserId,
      reviewerLabel: actorAuthUserId || "admin desk",
      req,
    })
  }).catch(() => null)
  if (!out) {
    return NextResponse.json({ ok: false, error: "db_unavailable" }, { status: 503 })
  }
  if (!out.ok) {
    return NextResponse.json(
      { ok: false, error: "state_not_found", message: `No VCPR rule row exists for ${stateCode}.` },
      { status: 404 },
    )
  }
  return NextResponse.json({ ok: true, state: out.state })
}
