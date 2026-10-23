import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";

export const dynamic = "force-dynamic";

// GET /api/seller/performance — the seller's KPI record (data graph I2):
// the tenant's KPI definitions (name, target, threshold, unit) and this
// seller's snapshots over time. Standing is NOT stored here — the
// performance surfaces derive it from these snapshots plus the seller's
// real violation record (see /api/seller/governance), never from a
// hardcoded label. The seller's remediation plans
// (seller_remediation_plans — the A4 store the admin desk works) ride
// along so the Performance surfaces can show them and take the
// seller's own submission (POST below).
export async function GET() {
  const denied = await sellerSectionGuard("performance");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const [definitionsRes, snapshots, remediationPlans, performanceAlerts] = await Promise.all([
        c.query(
          `SELECT key, name, description, target, threshold, unit
             FROM public.seller_kpi_definitions
            WHERE tenant_id = $1
            ORDER BY key ASC`,
          [tenant],
        ),
        scopedRows(c, "seller_kpi_snapshots", sellerId, "snapshot_date DESC"),
        scopedRows(c, "seller_remediation_plans", sellerId, "created_at DESC"),
        // A4: the seller's own performance alerts (late shipment, return
        // rate, negative feedback) — written by the admin-side evaluator
        // (lib/sellers/performance-alerts.ts). Until this leg existed the
        // alerts were written and admin-visible but never landed in the
        // seller portal the tree names as their destination.
        scopedRows(c, "seller_performance_alerts", sellerId, "created_at DESC"),
      ]);
      return { definitions: definitionsRes.rows, snapshots, remediationPlans, performanceAlerts };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load performance" },
      { status: 500 },
    );
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// POST /api/seller/performance — { action: "submit_plan" } (K.5):
// the seller submits their remediation plan into
// seller_remediation_plans — the same store the admin A4 desk reads
// and closes out, so a submission is a real record the platform team
// works from, not a note into the void. The plan states what the
// seller will fix (requirements = their corrective actions) and the
// date they commit to (deadline). It may name the KPI it answers
// (kpi_key, validated against the tenant's definitions) or the
// violation it answers (violation_id, verified to belong to THIS
// seller — client-supplied ids are never trusted). The desk's rule
// binds here too: ONE active plan per seller — a second submission
// while one is active 409s and names it. The plan is born 'active'
// (the store's working status); the audit row records it as a seller
// submission (actorType 'seller', action remediation_plan.submitted),
// distinct from an admin-created plan.
export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("performance");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    if (body.action !== "submit_plan") {
      return NextResponse.json({ error: "Unknown action" }, { status: 400 });
    }
    const requirements = String(body.requirements || "").trim().slice(0, 8000);
    if (!requirements) {
      return NextResponse.json(
        { error: "Describe the corrective actions you will take — a plan without them is not a plan." },
        { status: 400 },
      );
    }
    const title = body.title ? String(body.title).trim().slice(0, 300) : null;
    const deadlineRaw = String(body.deadline || "").trim();
    if (!DATE_RE.test(deadlineRaw) || Number.isNaN(Date.parse(deadlineRaw))) {
      return NextResponse.json({ error: "deadline must be a YYYY-MM-DD date" }, { status: 400 });
    }
    if (deadlineRaw < new Date().toISOString().slice(0, 10)) {
      return NextResponse.json({ error: "deadline must be today or later" }, { status: 400 });
    }
    const kpiKey = body.kpi_key ? String(body.kpi_key).trim().slice(0, 120) : null;
    const violationId = body.violation_id ? String(body.violation_id).trim() : null;
    if (violationId && !UUID_RE.test(violationId)) {
      return NextResponse.json({ error: "violation_id must be a violation id" }, { status: 400 });
    }
    if (kpiKey && violationId) {
      return NextResponse.json(
        { error: "A plan answers one trigger — pick the KPI or the violation, not both." },
        { status: 400 },
      );
    }
    const triggerType = violationId ? "violation" : kpiKey ? "kpi" : "manual";

    const out = await withPg(async (c) => {
      if (kpiKey) {
        const def = await c.query(
          `SELECT key FROM public.seller_kpi_definitions WHERE tenant_id = $1 AND key = $2 LIMIT 1`,
          [tenant, kpiKey],
        );
        if (!def.rows[0]) return { error: "That KPI isn't one of this marketplace's tracked KPIs.", status: 400 } as const;
      }
      if (violationId) {
        const v = await c.query(
          `SELECT id FROM public.seller_violations
            WHERE tenant_id = $1 AND id = $2::uuid AND seller_id = $3::uuid LIMIT 1`,
          [tenant, violationId, sellerId],
        );
        if (!v.rows[0]) return { error: "That violation isn't on your record.", status: 400 } as const;
      }
      const open = await c.query(
        `SELECT id::text AS id FROM public.seller_remediation_plans
          WHERE tenant_id = $1 AND seller_id = $2::uuid AND status = 'active'
          ORDER BY created_at DESC LIMIT 1`,
        [tenant, sellerId],
      );
      if (open.rows[0]) {
        return {
          error: `You already have an active remediation plan (${String(open.rows[0].id)}) — the platform team works one plan at a time; it must be completed or closed before a new one is submitted.`,
          status: 409,
        } as const;
      }
      const ins = await c.query(
        `INSERT INTO public.seller_remediation_plans
           (tenant_id, seller_id, status, trigger_type, trigger_ref, kpi_key,
            violation_id, title, requirements, deadline, notes, created_by)
         VALUES ($1, $2::uuid, 'active', $3, NULL, $4, $5::uuid, $6, $7, $8::timestamptz, NULL, NULL)
         RETURNING id, status, trigger_type, kpi_key, violation_id, title,
                   requirements, deadline, created_at`,
        [tenant, sellerId, triggerType, kpiKey, violationId, title, requirements, deadlineRaw],
      );
      const plan = ins.rows[0] as Record<string, unknown>;
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorId: null,
        actorType: "seller",
        action: "remediation_plan.submitted",
        entityType: "seller_remediation_plan",
        entityId: String(plan.id),
        afterState: { trigger_type: triggerType, kpi_key: kpiKey, violation_id: violationId, deadline: deadlineRaw },
        ipAddress: requestIp(req),
      });
      return { plan };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
    return NextResponse.json({ ok: true, ...out }, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to submit plan" },
      { status: 500 },
    );
  }
}
