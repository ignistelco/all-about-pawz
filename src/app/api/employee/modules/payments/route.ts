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
// GET /api/employee/modules/payments — §7.3 Payments, the EMPLOYEE scoped
// surface's payment ledger (Sunny, 2026-10-14: employees get scoped
// surfaces in their own portal — they never enter the admin doors, so this
// route never calls an admin route; it applies the platform gate's
// semantics on the employee side via src/lib/employee/module-gate.ts).
//
// WHO IT IS FOR: reception / accounts staff holding the 'payments'
// assignment, answering the desk's everyday questions — what came in,
// when, how, from whom, against what. The ledger is commerce_payments,
// the same rows the admin faces read.
//
// GATE: identity = a crm_staff row in the resolved tenant; entitlement =
// a 'payments' grant at read or above ('owner' staff = full, as in
// requireModuleApi). No staff row or no grant → 403 and NO ledger data.
// This surface is READ-ONLY: payments are recorded against an invoice on
// the Invoices surface (the B.3 record-payment spine) or at the register
// — never as free-standing rows from here.
//
// FIELD SET (employee-appropriate): payment number, when, customer name,
// method label, amount, status, and the reference it settled (the
// invoice it paid, resolved to its number). Deliberately NOT carried:
// processor transaction ids, authorization codes, sale internals, and
// every audit internal — processor refs are the admin's substance.
//
// TENANT SCOPING: the resolved tenant is a WHERE predicate in every
// statement — the ledger is never listed whole and filtered in memory.
// Status vocabulary is the live CHECK (commerce_payments_status_allowed).
// ============================================================================

const MODULE_CODE = "payments";

// ILIKE pattern for a literal substring search — user input never becomes
// pattern syntax.
const ilikeLiteral = (s: string) => `%${s.replace(/[%_\\]/g, "\\$&")}%`;

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Payments area is not assigned to you. Management sets the areas in each person's role.",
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
  const status = (searchParams.get("status") || "").trim();

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      const params: unknown[] = [tenant];
      let where = "p.tenant_id = $1";
      if (status) {
        params.push(status);
        where += ` AND p.status = $${params.length}`;
      }
      if (q) {
        params.push(ilikeLiteral(q));
        const p = `$${params.length}`;
        where += ` AND (p.payment_number ILIKE ${p}
                    OR EXISTS (SELECT 1 FROM public.crm_customers c
                                WHERE c.id = p.customer_id AND c.tenant_id = p.tenant_id
                                  AND (c.first_name ILIKE ${p} OR c.last_name ILIKE ${p} OR c.email ILIKE ${p}))
                    OR EXISTS (SELECT 1 FROM public.acct_ar_invoices i
                                WHERE i.tenant_id = p.tenant_id AND i.id::text = p.external_reference
                                  AND i.invoice_number ILIKE ${p}))`;
      }

      const summary = await client.query(
        `SELECT COUNT(*)::int AS total_rows,
                COALESCE(SUM(p.amount) FILTER (WHERE p.status IN ('succeeded','captured')), 0)::float8 AS received_total,
                COUNT(*) FILTER (WHERE p.status IN ('succeeded','captured'))::int AS received_count,
                COUNT(*) FILTER (WHERE p.status = 'pending')::int AS pending_count,
                COUNT(*) FILTER (WHERE p.status = 'refunded')::int AS refunded_count
           FROM public.commerce_payments p
          WHERE p.tenant_id = $1`,
        [tenant],
      );

      const r = await client.query(
        `SELECT p.id::text AS id, p.payment_number, p.amount::float8 AS amount,
                p.status, p.created_at,
                m.name AS method_name, m.method_type AS method_type,
                NULLIF(trim(COALESCE(c.first_name,'') || ' ' || COALESCE(c.last_name,'')), '') AS customer_name,
                c.email AS customer_email,
                (SELECT i.invoice_number FROM public.acct_ar_invoices i
                  WHERE i.tenant_id = p.tenant_id AND i.id::text = p.external_reference) AS invoice_number
           FROM public.commerce_payments p
           LEFT JOIN public.commerce_payment_methods m
             ON m.id = p.payment_method_id AND m.tenant_id = p.tenant_id
           LEFT JOIN public.crm_customers c
             ON c.id = p.customer_id AND c.tenant_id = p.tenant_id
          WHERE ${where}
          ORDER BY p.created_at DESC
          LIMIT 200`,
        params,
      );

      return NextResponse.json({
        payments: r.rows,
        total: r.rows.length,
        summary: summary.rows[0],
        accessLevel: gate.level,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/payments GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load payments" }, { status: 500 });
  }
}
