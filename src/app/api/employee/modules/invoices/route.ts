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
// GET /api/employee/modules/invoices — §7.4 Invoices, the EMPLOYEE scoped
// surface's invoice book (Sunny, 2026-10-14: scoped surfaces in the
// employee portal — never the admin doors; the gate's semantics are
// applied on the employee side via src/lib/employee/module-gate.ts).
//
// WHO IT IS FOR: reception / accounts staff holding the 'invoices'
// assignment — the location's receivables book: what is owed, by whom,
// since when, and what has settled. The store is acct_ar_invoices, the
// platform's single invoice record.
//
// BALANCE is always the canonical derivation — total − amount_paid −
// amount_credited − deposit_paid — computed in SQL from the counters,
// never a stored balance column (none is maintained). "Open" is the
// same status set the Customers surface's balance uses (everything but
// paid / void / cancelled / closed / rejected).
//
// CUSTOMER: resolved through the same identity set the Customers
// surface ties balances with — a crm_customers row whose id or stored
// source key equals the invoice's source_customer_id — falling back to
// the AR customer's legal name. No customer internals ride along.
//
// FIELD SET: number, dates, customer name + email, the money counters,
// the canonical balance, status, past-due flag. Deliberately NOT
// carried: entity / bookkeeping internals, posted journal ids, void
// internals, reminder machinery, and every audit internal.
//
// GATE: a crm_staff row in the resolved tenant + an 'invoices' grant at
// read or above ('owner' staff = full). No grant → 403 and NO book.
// TENANT SCOPING: the resolved tenant is a WHERE predicate in every
// statement.
// ============================================================================

const MODULE_CODE = "invoices";

const ilikeLiteral = (s: string) => `%${s.replace(/[%_\\]/g, "\\$&")}%`;

const notAssigned = () =>
  NextResponse.json(
    {
      error:
        "The Invoices area is not assigned to you. Management sets the areas in each person's role.",
      granted: false,
    },
    { status: 403 },
  );

export const OPEN_SQL = "i.status NOT IN ('paid','void','cancelled','closed','rejected')";

export const CUSTOMER_NAME_SQL = `
  COALESCE(
    (SELECT NULLIF(trim(COALESCE(c.first_name,'') || ' ' || COALESCE(c.last_name,'')), '')
       FROM public.crm_customers c
      WHERE c.tenant_id = i.tenant_id
        AND (c.id::text = i.source_customer_id OR c.source_customer_id::text = i.source_customer_id)
      LIMIT 1),
    (SELECT ac.legal_name FROM public.acct_customers ac
      WHERE ac.id = i.customer_id AND ac.tenant_id = i.tenant_id))`;

export const CUSTOMER_EMAIL_SQL = `
  COALESCE(
    (SELECT c.email FROM public.crm_customers c
      WHERE c.tenant_id = i.tenant_id
        AND (c.id::text = i.source_customer_id OR c.source_customer_id::text = i.source_customer_id)
      LIMIT 1),
    (SELECT ac.email FROM public.acct_customers ac
      WHERE ac.id = i.customer_id AND ac.tenant_id = i.tenant_id))`;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  const q = (searchParams.get("q") || "").trim();
  const scope = (searchParams.get("scope") || "open").trim();

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const gate = await resolveEmployeeModule(client, tenant, userId, MODULE_CODE);
      if (!gate || !levelAtLeast(gate.level, "read")) return notAssigned();

      const params: unknown[] = [tenant];
      let where = "i.tenant_id = $1";
      if (scope === "open") where += ` AND ${OPEN_SQL}`;
      else if (scope === "paid") where += " AND i.status = 'paid'";
      if (q) {
        params.push(ilikeLiteral(q));
        const p = `$${params.length}`;
        where += ` AND (i.invoice_number ILIKE ${p}
                    OR (${CUSTOMER_NAME_SQL}) ILIKE ${p}
                    OR (${CUSTOMER_EMAIL_SQL}) ILIKE ${p})`;
      }

      const summary = await client.query(
        `SELECT COUNT(*) FILTER (WHERE ${OPEN_SQL})::int AS open_count,
                COALESCE(SUM(i.total - i.amount_paid - i.amount_credited - i.deposit_paid)
                  FILTER (WHERE ${OPEN_SQL}), 0)::float8 AS open_balance,
                COUNT(*) FILTER (WHERE ${OPEN_SQL} AND i.due_date < (now() AT TIME ZONE 'America/Chicago')::date)::int AS past_due_count,
                COALESCE(SUM(i.total - i.amount_paid - i.amount_credited - i.deposit_paid)
                  FILTER (WHERE ${OPEN_SQL} AND i.due_date < (now() AT TIME ZONE 'America/Chicago')::date), 0)::float8 AS past_due_balance,
                COUNT(*) FILTER (WHERE i.status = 'paid')::int AS paid_count
           FROM public.acct_ar_invoices i
          WHERE i.tenant_id = $1`,
        [tenant],
      );

      const r = await client.query(
        `SELECT i.id::text AS id, i.invoice_number, i.invoice_date, i.due_date,
                i.status::text AS status, i.currency,
                i.total::float8 AS total, i.amount_paid::float8 AS amount_paid,
                i.amount_credited::float8 AS amount_credited,
                i.deposit_paid::float8 AS deposit_paid,
                (i.total - i.amount_paid - i.amount_credited - i.deposit_paid)::float8 AS balance,
                (${OPEN_SQL} AND i.due_date < (now() AT TIME ZONE 'America/Chicago')::date) AS past_due,
                i.paid_at,
                (${CUSTOMER_NAME_SQL}) AS customer_name,
                (${CUSTOMER_EMAIL_SQL}) AS customer_email
           FROM public.acct_ar_invoices i
          WHERE ${where}
          ORDER BY i.invoice_date DESC, i.created_at DESC
          LIMIT 200`,
        params,
      );

      return NextResponse.json({
        invoices: r.rows,
        total: r.rows.length,
        summary: summary.rows[0],
        accessLevel: gate.level,
      });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/modules/invoices GET]", e.message);
    return NextResponse.json({ error: e.message || "Failed to load invoices" }, { status: 500 });
  }
}
