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
// Gross per employee, from wage fields on crm_staff:
//   hourly — (regular + PTO hours) × hourly_rate + overtime hours × hourly_rate × 1.5
//   salary — salary_amount prorated for the period: salary_amount × period days / 365
// Staff with no rate on file keep gross $0 and are named in `missingRates`.
// No withholding engine exists yet, so tax_withheld stays 0 and net = gross.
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
  const startMs = Date.parse(`${payPeriodStart}T00:00:00Z`);
  const endMs = Date.parse(`${payPeriodEnd}T00:00:00Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs < startMs) {
    return NextResponse.json({ ok: false, error: "pay_period_start and pay_period_end must be valid dates (YYYY-MM-DD), end on or after start" }, { status: 400 });
  }
  const periodDays = Math.round((endMs - startMs) / 86400000) + 1; // inclusive
  const round2 = (n: number) => Math.round(n * 100) / 100;
  return withPg(async (client) => {
    const tenant = resolveTenantId(req);
    await client.query("BEGIN");
    try {
      // Sum approved timesheets in the period, with each employee's wage setup
      const ts = await client.query(
        `SELECT t.employee_id::text AS employee_id, s.display_name AS employee_name,
                s.pay_type AS pay_type, s.hourly_rate AS hourly_rate,
                s.salary_amount AS salary_amount,
                SUM(COALESCE(t.hours_regular, 0))::numeric AS reg_hours,
                SUM(COALESCE(t.hours_overtime, 0))::numeric AS ot_hours,
                SUM(COALESCE(t.hours_pto, 0))::numeric AS pto_hours,
                COUNT(*)::int AS timesheet_count
           FROM public.payroll_timesheets t
           LEFT JOIN public.crm_staff s ON s.id = t.employee_id
          WHERE t.tenant_id = $1 AND t.status = 'approved'
            AND t.week_start >= $2::date AND t.week_start <= $3::date
          GROUP BY t.employee_id, s.display_name, s.pay_type, s.hourly_rate, s.salary_amount`,
        [tenant, payPeriodStart, payPeriodEnd],
      );

      type RunLine = {
        employee_id: string; employee_name: string | null; pay_type: string;
        hourly_rate: number | null; salary_amount: number | null;
        reg_hours: number; ot_hours: number; pto_hours: number; timesheet_count: number;
        gross_wages: number; tax_withheld: number; net_paid: number; rate_missing: boolean;
      };
      const lines: RunLine[] = [];
      const missingRates: { employee_id: string; employee_name: string | null; pay_type: string }[] = [];
      for (const r of ts.rows) {
        const reg = Number(r.reg_hours || 0);
        const ot = Number(r.ot_hours || 0);
        const pto = Number(r.pto_hours || 0);
        const payType = String(r.pay_type || "hourly").toLowerCase();
        const hourlyRate = r.hourly_rate == null ? null : Number(r.hourly_rate);
        const salaryAmount = r.salary_amount == null ? null : Number(r.salary_amount);
        let gross = 0;
        let rateMissing = false;
        if (payType === "salary") {
          if (salaryAmount && salaryAmount > 0) gross = round2((salaryAmount * periodDays) / 365);
          else rateMissing = true;
        } else if (payType === "hourly") {
          if (hourlyRate && hourlyRate > 0) gross = round2((reg + pto) * hourlyRate + ot * hourlyRate * 1.5);
          else rateMissing = true;
        } else {
          rateMissing = true; // unknown pay_type — no rate basis to compute from
        }
        if (rateMissing) {
          missingRates.push({ employee_id: r.employee_id, employee_name: r.employee_name ?? null, pay_type: payType });
        }
        lines.push({
          employee_id: r.employee_id,
          employee_name: r.employee_name ?? null,
          pay_type: payType,
          hourly_rate: hourlyRate,
          salary_amount: salaryAmount,
          reg_hours: reg, ot_hours: ot, pto_hours: pto,
          timesheet_count: Number(r.timesheet_count || 0),
          gross_wages: gross, tax_withheld: 0, net_paid: gross,
          rate_missing: rateMissing,
        });
      }

      const runNumber = `PR-${Date.now().toString(36).toUpperCase()}`;
      const totalRegHours = lines.reduce((s, l) => s + l.reg_hours, 0);
      const totalOtHours = lines.reduce((s, l) => s + l.ot_hours, 0);
      const totalGross = round2(lines.reduce((s, l) => s + l.gross_wages, 0));
      const ins = await client.query(
        `INSERT INTO public.payroll_runs
           (id, tenant_id, number, pay_period_start, pay_period_end, pay_date, status,
            gross_wages, tax_withheld, net_paid, employer_taxes)
         VALUES (gen_random_uuid(), $1, $2, $3::date, $4::date, $5::date, 'draft', $6, 0, $7, 0)
         RETURNING id::text AS id, number`,
        [tenant, runNumber, payPeriodStart, payPeriodEnd, payDate, totalGross, totalGross],
      );
      const runId = ins.rows[0].id;
      // Per-employee run items (hours + computed gross/net) — ACH reads these.
      for (const l of lines) {
        await client.query(
          `INSERT INTO public.payroll_run_items
             (id, payroll_run_id, employee_id, timesheet_id,
              hours_regular, hours_overtime, gross_wages, tax_withheld, net_paid)
           VALUES (gen_random_uuid(), $1, $2, NULL, $3, $4, $5, 0, $6)`,
          [runId, l.employee_id, l.reg_hours, l.ot_hours, l.gross_wages, l.net_paid],
        );
      }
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
          employees: lines.length,
          timesheets: lines.reduce((s, l) => s + l.timesheet_count, 0),
          totalRegHours: round2(totalRegHours),
          totalOtHours: round2(totalOtHours),
          totalGrossWages: totalGross,
          totalNetPaid: totalGross,
          periodDays,
          missingRateCount: missingRates.length,
          ...(missingRates.length > 0
            ? { note: `${missingRates.length} employee(s) have no wage rate on file (see missingRates) — their gross is $0 in this run. Set pay_type / hourly_rate / salary_amount on their staff record.` }
            : {}),
        },
        missingRates,
        lines,
      });
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    }
  }).then((r) => r ?? NextResponse.json({ error: "DB unavailable" }, { status: 503 }))
    .catch((e: any) => NextResponse.json({ error: e?.message }, { status: 500 }));
}
