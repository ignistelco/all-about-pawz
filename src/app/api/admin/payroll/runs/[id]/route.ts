import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { getPgWithRetry } from "@/lib/pg";

// Pool-backed runner with the exact withPg contract (fn(client) → result,
// null on failure). withPg's session-pooler Client cannot establish SSL
// from this runtime (the EMAXCONNSESSION/SSL failure class lib/pg was
// built to fix); the transaction pooler in lib/pg works everywhere and a
// checked-out PoolClient has the same .query() surface as a Client, so no
// call site below changes.
async function withPg<T>(fn: (client: any) => Promise<T>): Promise<T | null> {
  let client: any;
  try { client = await getPgWithRetry(); } catch { return null; }
  try { return await fn(client); }
  catch (e) { console.error("[withPg->pool] Query execution failed:", e instanceof Error ? e.message : String(e)); return null; }
  finally { client.release(); }
}

export const dynamic = "force-dynamic";

// GET /api/admin/payroll/runs/[id] — one payroll run with its per-employee
// items (payroll_run_items joined to crm_staff for names). This is the
// data behind the PayrollView pay-stub inspector: a run's stubs ARE its
// items. Runs created before the unified engine recorded no items — the
// items list is then honestly empty, never synthesized.
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireModuleApi("staff_groomer_management", "read");
  if (gate) return gate;
  const { id } = await ctx.params;
  return withPg(async (client) => {
    const tenant = resolveTenantId(req);
    const r = await client.query(
      `SELECT id::text AS id, number, pay_period_start::text AS pay_period_start,
              pay_period_end::text AS pay_period_end, pay_date::text AS pay_date,
              status, COALESCE(gross_wages, 0)::numeric AS gross_wages,
              COALESCE(tax_withheld, 0)::numeric AS tax_withheld,
              COALESCE(net_paid, 0)::numeric AS net_paid,
              COALESCE(employer_taxes, 0)::numeric AS employer_taxes,
              created_at::text AS created_at
         FROM public.payroll_runs
        WHERE id = $1::uuid AND tenant_id = $2`,
      [id, tenant],
    );
    if (r.rows.length === 0) {
      return NextResponse.json({ ok: false, error: "Payroll run not found" }, { status: 404 });
    }
    const items = await client.query(
      `SELECT i.id::text AS id, i.employee_id::text AS employee_id,
              s.display_name AS employee_name,
              COALESCE(i.hours_regular, 0)::numeric AS hours_regular,
              COALESCE(i.hours_overtime, 0)::numeric AS hours_overtime,
              COALESCE(i.gross_wages, 0)::numeric AS gross_wages,
              COALESCE(i.tax_withheld, 0)::numeric AS tax_withheld,
              COALESCE(i.net_paid, 0)::numeric AS net_paid,
              COALESCE(i.commission_amount, 0)::numeric AS commission_amount
         FROM public.payroll_run_items i
         LEFT JOIN public.crm_staff s ON s.id = i.employee_id
        WHERE i.payroll_run_id = $1::uuid
        ORDER BY s.display_name NULLS LAST`,
      [id],
    );
    return NextResponse.json({ ok: true, run: r.rows[0], items: items.rows });
  }).then((r) => r ?? NextResponse.json({ error: "DB unavailable" }, { status: 503 }))
    .catch((e: any) => NextResponse.json({ error: e?.message }, { status: 500 }));
}
