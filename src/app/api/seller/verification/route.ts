import { NextRequest, NextResponse } from "next/server"
import { sellerContext, sellerContextError, sellerSectionGuard } from "@/lib/sellers/api-context"
import { withPg } from "@/lib/crm/enterprise"

export const dynamic = "force-dynamic"

// ---------------------------------------------------------------------------
// POST /api/seller/verification — seller-filed verification checks that the
// fixed onboarding steps do not cover. Today: the A2 BACKGROUND CHECK and
// the A2 INSURANCE CERTIFICATE. The seller names the individual the check
// covers and consents to it; the filing lands in verification_tasks
// (status 'pending') where the admin verification desk
// (/admin/sellers/verification) decides it, and the seller reads the
// decision back on Health & Compliance — the same store and the same
// bidirectional contract as the Step 4 / Step 9 filings. The external
// bureau run itself is the platform's step after approval of the
// authorization; this route is the filing + consent of record.
// ---------------------------------------------------------------------------

export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("account");
  if (denied) return denied;
  const sc = await sellerContext()
  if (!sc.ok) {
    const err = sellerContextError(sc.reason)
    return NextResponse.json({ error: err.error }, { status: err.status })
  }
  const { tenant, sellerId } = sc.ctx
  const b = await req.json().catch(() => ({}))

  // ---- A2 · Insurance certificate (post-onboarding filing) --------------
  // The certificate also files during onboarding (Step 4 document kind
  // 'insurance-certificate' → task_type 'insurance_verification'); this
  // action is the same filing for a seller already past onboarding —
  // renewals and first filings alike land in the same task store the
  // admin verification desk decides, and read back on Health &
  // Compliance in the seller's verification record.
  if (b.action === "file_insurance_certificate") {
    const insurer =
      typeof b.insurer === "string" ? b.insurer.trim().slice(0, 200) : ""
    const policyNumber =
      typeof b.policy_number === "string" ? b.policy_number.trim().slice(0, 120) : ""
    const expiresOn =
      typeof b.expires_on === "string" ? b.expires_on.trim().slice(0, 40) : ""
    const evidenceUrl =
      typeof b.evidence_url === "string" ? b.evidence_url.trim().slice(0, 1000) : ""
    if (!insurer || !policyNumber) {
      return NextResponse.json(
        { error: "Name the insurer and the policy number on the certificate" },
        { status: 400 },
      )
    }
    const result = await withPg(async (c) => {
      const { rows: existing } = await c.query(
        `SELECT id, status FROM public.verification_tasks
          WHERE tenant_id = $1 AND seller_id = $2::uuid
            AND task_type = 'insurance_verification' AND status IN ('pending', 'approved')
          ORDER BY created_at DESC LIMIT 1`,
        [tenant, sellerId],
      )
      if (existing[0]) {
        return {
          error:
            existing[0].status === "approved"
              ? "An insurance certificate is already on file and approved for this seller. File a renewal after it lapses or ask the desk to reopen the check."
              : "An insurance certificate is already filed and awaiting review.",
          status: 409,
        }
      }
      const notes = [
        "Insurance certificate filed by the seller.",
        `Insurer: ${insurer}`,
        `Policy: ${policyNumber}`,
        expiresOn ? `Expires: ${expiresOn}` : null,
      ]
        .filter(Boolean)
        .join("\n")
      const { rows } = await c.query(
        `INSERT INTO public.verification_tasks
           (tenant_id, seller_id, task_type, status, evidence_url, notes)
         VALUES ($1, $2::uuid, 'insurance_verification', 'pending', $3, $4)
         RETURNING id, status, created_at`,
        [tenant, sellerId, evidenceUrl || null, notes],
      )
      return { ok: true, task: rows[0] }
    })
    if (!result) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
    return NextResponse.json(result, {
      status: "error" in result ? result.status || 400 : 200,
    })
  }

  if (b.action !== "file_background_check") {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 })
  }
  const subjectName =
    typeof b.subject_name === "string" ? b.subject_name.trim().slice(0, 200) : ""
  const evidenceUrl =
    typeof b.evidence_url === "string" ? b.evidence_url.trim().slice(0, 1000) : ""
  if (!subjectName) {
    return NextResponse.json(
      { error: "Name the individual the background check covers" },
      { status: 400 },
    )
  }
  if (b.consent !== true) {
    return NextResponse.json(
      { error: "Consent is required to file a background check" },
      { status: 400 },
    )
  }

  const result = await withPg(async (c) => {
    const { rows: existing } = await c.query(
      `SELECT id, status FROM public.verification_tasks
        WHERE tenant_id = $1 AND seller_id = $2::uuid
          AND task_type = 'background_check' AND status IN ('pending', 'approved')
        ORDER BY created_at DESC LIMIT 1`,
      [tenant, sellerId],
    )
    if (existing[0]) {
      return {
        error:
          existing[0].status === "approved"
            ? "A background check is already on file and approved for this seller."
            : "A background check is already filed and awaiting review.",
        status: 409,
      }
    }
    const notes = [
      "Background check authorization filed by the seller.",
      `Subject: ${subjectName}`,
      "Consent: the named individual has authorized this check.",
    ].join("\n")
    const { rows } = await c.query(
      `INSERT INTO public.verification_tasks
         (tenant_id, seller_id, task_type, status, evidence_url, notes)
       VALUES ($1, $2::uuid, 'background_check', 'pending', $3, $4)
       RETURNING id, status, created_at`,
      [tenant, sellerId, evidenceUrl || null, notes],
    )
    return { ok: true, task: rows[0] }
  })
  if (!result) return NextResponse.json({ error: "Database unavailable" }, { status: 503 })
  return NextResponse.json(result, {
    status: "error" in result ? result.status || 400 : 200,
  })
}
