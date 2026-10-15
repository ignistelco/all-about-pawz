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
// GET /api/employee/modules/deposits — §7.5 Deposits, the EMPLOYEE scoped
// surface's deposit registry (Sunny, 2026-10-14: scoped surfaces in the
// employee portal — never the admin doors; gate semantics applied on the
// employee side via src/lib/employee/module-gate.ts).
//
// WHO IT IS FOR: front-desk staff holding the 'deposits' assignment,
// answering the everyday deposit questions — whose deposit are we
// holding, how much, since when, and where did it land. The store is
// commerce_deposits, the escrow registry the admin Deposits face reads.
//
// GATE: a crm_staff row in the resolved tenant + a 'deposits' grant at
// read or above ('owner' staff = full). No grant → 403 and NO registry.
//
// READ-ONLY, BY CENSUS: the platform's deposit resolutions (apply to
// invoice, release, forfeit, refund) live on the admin finance actions,
// and the apply path there flips the deposit + posts GL WITHOUT moving
// the invoice's deposit_paid counter — the canonical balance's input.
// An employee-side apply in any other shape would make the two doors
// disagree about the same invoice, so this surface takes no deposit
// action; the disposition is reported, not silently bounded. Past-due
// held deposits resolve through the platform's own reconcile (the
// admin face runs it on read), never into limbo.
//
// FIELD SET: deposit number, customer name, pet name, amount, method,
// type, status, collected date, the invoice it applied to (number).
// Deliberately NOT carried: the raw notes payload (it carries booking
// internals), transfer internals, created_by, and every audit internal.
// Status vocabulary is the live CHECK (held / applied / released /
// forfeited / refunded); types booking / security / package_prepay /
// no_show_hold / other. Tenant is a WHERE predicate in every statement.
// ============================================================================

const MODULE_CODE = "deposits";

const ilikeLiteral = (s: string) => `%${s.replace(/[%_\\]/g, "\\$&")}%`;

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Deposits area is not assigned to you. Management sets the areas in each person's role.",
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
      let where = "d.tenant_id = $1";
      if (status) {
        params.push(status);
        where += ` AND d.status = $${params.length}`;
      }
      if (q) {
        params.push(ilikeLiteral(q));
        const p = `$${params.length}`;
        where += ` AND (d.deposit_number ILIKE ${p}
                    OR EXISTS (SELECT 1 FROM public.crm_customers c
                                WHERE c.id = d.customer_id AND c.tenant_id = d.tenant_id
                                  AND (c.first_name ILIKE ${p} OR c.last_name ILIKE ${p} OR c.email ILIKE ${p})))`;
      }

      const summary = await client.query(
        `SELECT COUNT(*) FILTER (WHERE d.status = 'held')::int AS held_count,
                COALESCE(SUM(d.amount) FILTER (WHERE d.status = 'held'), 0)::float8 AS held_total,
                COUNT(*) FILTER (WHERE d.status = 'applied')::int AS applied_count,
                COUNT(*)::int AS total_count
           FROM public.commerce_deposits d
          WHERE d.tenant_id = $1`,
        [tenant],
      );

      const r = await client.query(
        `SELECT d.id::text AS id, d.deposit_number, d.amount::float8 AS amount,
                d.currency, d.method, d.status, d.deposit_type, d.collected_at,
                NULLIF(trim(COALESCE(c.first_name,'') || ' ' || COALESCE(c.last_name,'')), '') AS customer_name,
                c.email AS customer_email,
                p.name AS pet_name,
                (SELECT i.invoice_number FROM public.acct_ar_invoices i
                  WHERE i.id = d.applied_invoice_id AND i.tenant_id = d.tenant_id) AS applied_invoice_number
           FROM public.commerce_deposits d
           LEFT JOIN public.crm_customers c
             ON c.id = d.customer_id AND c.tenant_id = d.tenant_id
           LEFT JOIN public.crm_pets p
             ON p.id = d.pet_id AND p.tenant_id = d.tenant_id
          WHERE ${where}
          ORDER BY d.collected_at DESC NULLS LAST
          LIMIT 200`,
        params,
      );

      return NextResponse.json({
        deposits: r.rows,
        total: r.rows.length,
        summary: summary.rows[0],
        accessLevel: gate.level,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/deposits GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load deposits" }, { status: 500 });
  }
}
