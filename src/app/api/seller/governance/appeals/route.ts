import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";
import { SELLER_APPEAL_TYPES } from "@/lib/trust-safety";

export const dynamic = "force-dynamic";

// POST /api/seller/governance/appeals — file an appeal. This is the
// write half of data-graph contract F2: the appeal lands in
// seller_appeals with status 'pending', which is exactly what the
// admin Trust & Safety appeals queue counts and decides; the decision
// (stamped back onto this row by the admin) is what the seller reads
// on their governance surface.
// Two shapes, both real (seller_appeals.violation_id is nullable in
// the live schema):
//   · violation appeal — violation_id names one of the seller's OWN
//     violations (verified server-side, never trusted from the client);
//   · account-level appeal — no violation_id: suspension, reinstatement,
//     de-escalation, and dispute-decision appeals are about the ACCOUNT
//     (or a dispute), not a violation row, and a suspended seller may
//     have no violation to point at. These file with violation_id NULL
//     and are distinguished in the admin queue by appeal_type.
export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("governance");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const violationId = typeof body.violation_id === "string" ? body.violation_id : "";
    // §F F2 typed queues: every filing is born with one of the tree's
    // seller appeal types (seller_appeals.appeal_type, DDL 20261072) —
    // the admin desk's per-type queues are views over this stamp.
    // 'privacy' is not a seller type: it is the customer portal's leaf.
    const appealType = typeof body.appeal_type === "string" ? body.appeal_type : "";
    const appealText = typeof body.appeal_text === "string" ? body.appeal_text.trim() : "";
    const evidenceUrls = Array.isArray(body.evidence_urls)
      ? body.evidence_urls.filter((u): u is string => typeof u === "string" && u.trim().length > 0)
      : [];

    if (!(SELLER_APPEAL_TYPES as readonly string[]).includes(appealType)) {
      return NextResponse.json(
        { error: "appeal_type must be one of: " + SELLER_APPEAL_TYPES.join(", ") },
        { status: 400 },
      );
    }
    if (!appealText) {
      return NextResponse.json({ error: "appeal_text is required" }, { status: 400 });
    }

    const out = await withPg(async (c) => {
      let violationType: unknown = null;
      if (violationId) {
        const vRes = await c.query(
          `SELECT id, violation_type, status
             FROM public.seller_violations
            WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid
            LIMIT 1`,
          [violationId, tenant, sellerId],
        );
        const violation = vRes.rows[0] as Record<string, unknown> | undefined;
        if (!violation) return { notFound: true as const };
        violationType = violation.violation_type;
      }

      // One open appeal per subject: per violation when one is named,
      // per appeal type for account-level filings — a second filing
      // while one is pending would fork the admin queue's decision.
      const openRes = violationId
        ? await c.query(
            `SELECT id FROM public.seller_appeals
              WHERE tenant_id = $1 AND seller_id = $2::uuid AND violation_id = $3::uuid
                AND status IN ('pending', 'under_review')
              LIMIT 1`,
            [tenant, sellerId, violationId],
          )
        : await c.query(
            `SELECT id FROM public.seller_appeals
              WHERE tenant_id = $1 AND seller_id = $2::uuid AND violation_id IS NULL
                AND appeal_type = $3
                AND status IN ('pending', 'under_review')
              LIMIT 1`,
            [tenant, sellerId, appealType],
          );
      if (openRes.rows[0]) return { conflict: true as const };

      const ins = await c.query(
        `INSERT INTO public.seller_appeals
           (tenant_id, violation_id, seller_id, status, appeal_type, appeal_text, evidence_urls)
         VALUES ($1, $2::uuid, $3::uuid, 'pending', $4, $5, $6::jsonb)
         RETURNING id, status, appeal_type, violation_id, created_at`,
        [tenant, violationId || null, sellerId, appealType, appealText, JSON.stringify(evidenceUrls)],
      );
      const appeal = ins.rows[0] as Record<string, unknown>;

      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "appeal.filed",
        entityType: "seller_appeal",
        entityId: String(appeal.id),
        afterState: { violation_id: violationId || null, violation_type: violationType, appeal_type: appealType },
        ipAddress: requestIp(req),
      });

      return { appeal };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    if ("notFound" in out) {
      return NextResponse.json({ error: "Violation not found" }, { status: 404 });
    }
    if ("conflict" in out) {
      return NextResponse.json(
        {
          error: violationId
            ? "An appeal for this violation is already pending."
            : "An account-level appeal of this type is already pending.",
        },
        { status: 409 },
      );
    }
    return NextResponse.json({ ok: true, appeal: out.appeal }, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to file appeal" },
      { status: 500 },
    );
  }
}
