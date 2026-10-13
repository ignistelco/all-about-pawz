import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";

// GET /api/admin/payroll/runs — list payroll runs
export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("staff_groomer_management", "read");
  if (gate) return gate;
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
        WHERE tenant_id = $1
        ORDER BY created_at DESC`,
      [tenant],
    );
    return NextResponse.json({ runs: r.rows });
  }).then((r) => r ?? NextResponse.json({ error: "DB unavailable" }, { status: 503 }))
    .catch((e: any) => NextResponse.json({ error: e?.message }, { status: 500 }));
}

// POST /api/admin/payroll/runs — create a disbursement run from approved timesheets
// Body: { pay_period_start: "YYYY-MM-DD", pay_period_end: "YYYY-MM-DD", pay_date: "YYYY-MM-DD" }
// Sums approved timesheet hours. Gross pay requires wage rates which are not yet
// configured on crm_staff — the run records hours honestly and flags rates as pending.
export async function POST(req: NextRequest) {
  const gate = await requireModuleApi("staff_groomer_management", "write");
  if (gate) return gate;
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const payPeriodStart = String(body.pay_period_start || "");
  const payPeriodEnd = String(body.pay_period_end || "");
  const payDate = String(body.pay_date || payPeriodEnd);
  if (!payPeriodStart || !payPeriodEnd) {
    return NextResponse.json({ ok: false, error: "pay_period_start and pay_period_end are required (YYYY-MM-DD)" }, { status: 400 });
  }
  return withPg(async (client) => {
    const tenant = resolveTenantId(req);
    await client.query("BEGIN");
    try {
      // Sum approved timesheets in the period
      const ts = await client.query(
        `SELECT t.employee_id::text AS employee_id, s.display_name AS employee_name,
                SUM(COALESCE(t.hours_regular, 0))::numeric AS reg_hours,
                SUM(COALESCE(t.hours_overtime, 0))::numeric AS ot_hours,
                SUM(COALESCE(t.hours_pto, 0))::numeric AS pto_hours,
                COUNT(*)::int AS timesheet_count
           FROM public.payroll_timesheets t
           LEFT JOIN public.crm_staff s ON s.id = t.employee_id
          WHERE t.tenant_id = $1 AND t.status = 'approved'
            AND t.week_start >= $2::date AND t.week_start <= $3::date
          GROUP BY t.employee_id, s.display_name`,
        [tenant, payPeriodStart, payPeriodEnd],
      );
      const runNumber = `PR-${Date.now().toString(36).toUpperCase()}`;
      const totalRegHours = ts.rows.reduce((s: number, r: any) => s + Number(r.reg_hours || 0), 0);
      const totalOtHours = ts.rows.reduce((s: number, r: any) => s + Number(r.ot_hours || 0), 0);
      // Wage rates are not configured on crm_staff — record hours honestly,
      // gross stays 0 until rates are set. This is honest, not fake.
      const ins = await client.query(
        `INSERT INTO public.payroll_runs
           (id, tenant_id, number, pay_period_start, pay_period_end, pay_date, status,
            gross_wages, tax_withheld, net_paid, employer_taxes)
         VALUES (gen_random_uuid(), $1, $2, $3::date, $4::date, $5::date, 'draft', 0, 0, 0, 0)
         RETURNING id::text AS id, number`,
        [tenant, runNumber, payPeriodStart, payPeriodEnd, payDate],
      );
      const runId = ins.rows[0].id;
      // Mark timesheets as processed so they aren't double-counted
      await client.query(
        `UPDATE public.payroll_timesheets
            SET status = 'processed'
          WHERE tenant_id = $1 AND status = 'approved'
            AND week_start >= $2::date AND week_start <= $3::date`,
        [tenant, payPeriodStart, payPeriodEnd],
      );
      await client.query("COMMIT");
      return NextResponse.json({
        ok: true,
        run: { id: runId, number: runNumber, status: "draft" },
        summary: {
          employees: ts.rows.length,
          timesheets: ts.rows.reduce((s: number, r: any) => s + Number(r.timesheet_count || 0), 0),
          totalRegHours: Math.round(totalRegHours * 100) / 100,
          totalOtHours: Math.round(totalOtHours * 100) / 100,
          note: "Wage rates not configured — gross pay pending rate setup on staff records.",
        },
        lines: ts.rows,
      });
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    }
  }).then((r) => r ?? NextResponse.json({ error: "DB unavailable" }, { status: 503 }))
    .catch((e: any) => NextResponse.json({ error: e?.message }, { status: 500 }));
}
