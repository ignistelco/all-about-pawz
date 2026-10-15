import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";
import {
  levelAtLeast,
  resolveEmployeeModule,
} from "@/lib/employee/module-gate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// GET /api/employee/modules/refunds-disputes — §7.6 Refunds & Disputes,
// the EMPLOYEE scoped surface (Sunny, 2026-10-14: scoped surfaces in the
// employee portal — never the admin doors; gate semantics applied on the
// employee side via src/lib/employee/module-gate.ts).
//
// WHO IT IS FOR: staff holding the 'refunds_disputes' assignment who
// answer customers about money already in motion — was my refund
// processed, what is the state of that chargeback. The stores are
// commerce_refunds and commerce_disputes, the same rows the admin
// refunds face reads.
//
// GATE: a crm_staff row in the resolved tenant + a 'refunds_disputes'
// grant at read or above ('owner' staff = full). No grant → 403.
//
// READ-ONLY, BY CENSUS: issuing a refund runs the processor path on the
// admin side (Stripe, in /api/admin/refunds) and the refund record
// itself carries an approval flow (requires_approval / approved_by /
// rejected_by on the row; the original tree's Refunds section is
// Issue → Approve → Reject) — money back out is an admin act with an
// approver, not a scoped-surface write. Disputes are processor cases;
// responding to one is likewise admin substance. This surface reports
// state truthfully and takes no money action.
//
// FIELD SET: refund/dispute numbers, amounts, reasons, statuses,
// method, created/processed/opened/responded/resolved dates, the
// customer email the sale carries, whether a refund awaits approval.
// Deliberately NOT carried: processor references, created_by /
// approver identities, RMA internals, and every audit internal.
// Vocabularies are the live CHECKs (refunds: pending / requires_approval
// / approved / rejected / processing / completed / failed / cancelled /
// void; disputes: open / under_review / won / lost / accepted).
// Tenant is a WHERE predicate in every statement.
// ============================================================================

const MODULE_CODE = "refunds_disputes";

const ilikeLiteral = (s: string) => `%${s.replace(/[%_\\]/g, "\\$&")}%`;

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Refunds & Disputes area is not assigned to you. Management sets the areas in each person's role.",
      granted: false,
    },
    { status: 403 },
  );

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const q = (searchParams.get("q") || "").trim();

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      const params: unknown[] = [tenant];
      let refundWhere = "r.tenant_id = $1";
      let disputeWhere = "d.tenant_id = $1";
      if (q) {
        params.push(ilikeLiteral(q));
        const p = `$${params.length}`;
        refundWhere += ` AND (r.refund_number ILIKE ${p} OR r.reason ILIKE ${p}
                          OR s.metadata->>'customer_email' ILIKE ${p})`;
        disputeWhere += ` AND (d.dispute_number ILIKE ${p} OR d.reason ILIKE ${p})`;
      }

      const refunds = await client.query(
        `SELECT r.id::text AS id, r.refund_number, r.amount::float8 AS amount,
                r.reason, r.reason_code, r.status, r.refund_method,
                r.requires_approval, r.created_at, r.processed_at,
                (r.store_credit_id IS NOT NULL) AS as_store_credit,
                s.metadata->>'customer_email' AS customer_email
           FROM public.commerce_refunds r
           LEFT JOIN public.commerce_sales s ON s.id = r.sale_id AND s.tenant_id = r.tenant_id
          WHERE ${refundWhere}
          ORDER BY r.created_at DESC
          LIMIT 200`,
        params,
      );

      const disputes = await client.query(
        `SELECT d.id::text AS id, d.dispute_number, d.reason, d.status,
                d.amount::float8 AS amount, d.opened_at, d.responded_at, d.resolved_at,
                (SELECT p.payment_number FROM public.commerce_payments p
                  WHERE p.id = d.payment_id AND p.tenant_id = d.tenant_id) AS payment_number
           FROM public.commerce_disputes d
          WHERE ${disputeWhere}
          ORDER BY d.opened_at DESC NULLS LAST
          LIMIT 200`,
        params,
      );

      const summary = await client.query(
        `SELECT (SELECT COUNT(*)::int FROM public.commerce_refunds
                  WHERE tenant_id = $1 AND status IN ('pending','requires_approval','processing')) AS refunds_open,
                (SELECT COALESCE(SUM(amount), 0)::float8 FROM public.commerce_refunds
                  WHERE tenant_id = $1 AND status = 'completed') AS refunds_completed_total,
                (SELECT COUNT(*)::int FROM public.commerce_disputes
                  WHERE tenant_id = $1 AND status IN ('open','under_review')) AS disputes_open`,
        [tenant],
      );

      return NextResponse.json({
        refunds: refunds.rows,
        disputes: disputes.rows,
        summary: summary.rows[0],
        accessLevel: gate.level,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/refunds-disputes GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load refunds & disputes" }, { status: 500 });
  }
}
