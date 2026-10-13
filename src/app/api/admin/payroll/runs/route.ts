import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";
import { annualizeSalary } from "@/lib/crm/commissions";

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
// Gross per employee, from the pay profile on crm_staff:
//   hourly — (regular + PTO hours) × hourly_rate + overtime hours × hourly_rate × 1.5
//   salary — salary_amount (annualized per salary_period) × period days / 365
//   commission / *_plus_commission — plus the employee's accrued commission
//     ledger rows (crm_commission_entries, 'earned'/'pending', earned_on in
//     the period). Paying them here flips them to 'paid' + payroll_run_id,
//     and the total rides on the run item as commission_amount (inside
//     gross_wages). Commission-only staff get a run line even with no
//     timesheet.
// Staff with no usable rate on file keep gross $0 and are named in `missingRates`.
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
                s.salary_amount AS salary_amount, s.salary_period AS salary_period,
                s.commission_rate AS commission_rate,
                SUM(COALESCE(t.hours_regular, 0))::numeric AS reg_hours,
                SUM(COALESCE(t.hours_overtime, 0))::numeric AS ot_hours,
                SUM(COALESCE(t.hours_pto, 0))::numeric AS pto_hours,
                COUNT(*)::int AS timesheet_count
           FROM public.payroll_timesheets t
           LEFT JOIN public.crm_staff s ON s.id = t.employee_id
          WHERE t.tenant_id = $1 AND t.status = 'approved'
            AND t.week_start >= $2::date AND t.week_start <= $3::date
          GROUP BY t.employee_id, s.display_name, s.pay_type, s.hourly_rate, s.salary_amount, s.salary_period, s.commission_rate`,
        [tenant, payPeriodStart, payPeriodEnd],
      );

      // Accrued commissions earned in the period (ledger rows still
      // 'pending'). Merged with the timesheet lines by employee below.
      const comm = await client.query(
        `SELECT e.staff_id::text AS employee_id, s.display_name AS employee_name,
                s.pay_type AS pay_type, s.hourly_rate AS hourly_rate,
                s.salary_amount AS salary_amount, s.salary_period AS salary_period,
                s.commission_rate AS commission_rate,
                COALESCE(SUM(e.commission_amount), 0)::numeric AS commission_total,
                COUNT(*)::int AS entry_count
           FROM public.crm_commission_entries e
           JOIN public.crm_staff s ON s.id = e.staff_id AND s.tenant_id = e.tenant_id
          WHERE e.tenant_id = $1 AND e.entry_type = 'earned' AND e.status = 'pending'
            AND e.earned_on >= $2::date AND e.earned_on <= $3::date
          GROUP BY e.staff_id, s.display_name, s.pay_type, s.hourly_rate, s.salary_amount, s.salary_period, s.commission_rate`,
        [tenant, payPeriodStart, payPeriodEnd],
      );

      type EmpSeed = {
        employee_id: string; employee_name: string | null; pay_type: string;
        hourly_rate: number | null; salary_amount: number | null;
        salary_period: string | null; commission_rate: number | null;
        reg: number; ot: number; pto: number; timesheet_count: number;
        commission_total: number; commission_entries: number;
      };
      const seedFrom = (r: any): EmpSeed => ({
        employee_id: r.employee_id,
        employee_name: r.employee_name ?? null,
        pay_type: String(r.pay_type || "hourly").toLowerCase(),
        hourly_rate: r.hourly_rate == null ? null : Number(r.hourly_rate),
        salary_amount: r.salary_amount == null ? null : Number(r.salary_amount),
        salary_period: r.salary_period ?? null,
        commission_rate: r.commission_rate == null ? null : Number(r.commission_rate),
        reg: 0, ot: 0, pto: 0, timesheet_count: 0,
        commission_total: 0, commission_entries: 0,
      });
      const byEmp = new Map<string, EmpSeed>();
      for (const r of ts.rows) {
        const s = seedFrom(r);
        s.reg = Number(r.reg_hours || 0);
        s.ot = Number(r.ot_hours || 0);
        s.pto = Number(r.pto_hours || 0);
        s.timesheet_count = Number(r.timesheet_count || 0);
        byEmp.set(s.employee_id, s);
      }
      for (const r of comm.rows) {
        const s = byEmp.get(r.employee_id) ?? seedFrom(r);
        s.commission_total = round2(Number(r.commission_total || 0));
        s.commission_entries = Number(r.entry_count || 0);
        byEmp.set(s.employee_id, s);
      }

      type RunLine = {
        employee_id: string; employee_name: string | null; pay_type: string;
        hourly_rate: number | null; salary_amount: number | null;
        reg_hours: number; ot_hours: number; pto_hours: number; timesheet_count: number;
        commission_amount: number; commission_entries: number;
        gross_wages: number; tax_withheld: number; net_paid: number; rate_missing: boolean;
      };
      const lines: RunLine[] = [];
      const missingRates: { employee_id: string; employee_name: string | null; pay_type: string }[] = [];
      for (const s of byEmp.values()) {
        const payType = s.pay_type;
        const commissionTotal = round2(s.commission_total);
        const hasCommissionRate = s.commission_rate != null && s.commission_rate > 0;
        let wage = 0;
        let wageMissing = false;
        if (payType === "salary" || payType === "salary_plus_commission") {
          if (s.salary_amount && s.salary_amount > 0) {
            wage = round2((annualizeSalary(s.salary_amount, s.salary_period) * periodDays) / 365);
          } else wageMissing = true;
        } else if (payType === "hourly" || payType === "hourly_plus_commission") {
          if (s.hourly_rate && s.hourly_rate > 0) {
            wage = round2((s.reg + s.pto) * s.hourly_rate + s.ot * s.hourly_rate * 1.5);
          } else wageMissing = true;
        }
        let rateMissing: boolean;
        if (payType === "hourly" || payType === "salary") {
          rateMissing = wageMissing;
        } else if (payType === "commission") {
          // Payable from accrued entries alone; "missing" only when there
          // is neither a profile rate nor anything accrued.
          rateMissing = !hasCommissionRate && commissionTotal <= 0;
        } else if (payType === "salary_plus_commission" || payType === "hourly_plus_commission") {
          rateMissing = wageMissing && !hasCommissionRate && commissionTotal <= 0;
        } else {
          rateMissing = true; // unknown pay_type — no rate basis to compute from
        }
        const gross = round2(wage + commissionTotal);
        if (rateMissing) {
          missingRates.push({ employee_id: s.employee_id, employee_name: s.employee_name, pay_type: payType });
        }
        lines.push({
          employee_id: s.employee_id,
          employee_name: s.employee_name,
          pay_type: payType,
          hourly_rate: s.hourly_rate,
          salary_amount: s.salary_amount,
          reg_hours: s.reg, ot_hours: s.ot, pto_hours: s.pto,
          timesheet_count: s.timesheet_count,
          commission_amount: commissionTotal, commission_entries: s.commission_entries,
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
      // Per-employee run items (hours + computed gross/net, with the
      // commission portion carried as its own figure) — ACH reads these.
      for (const l of lines) {
        await client.query(
          `INSERT INTO public.payroll_run_items
             (id, payroll_run_id, employee_id, timesheet_id,
              hours_regular, hours_overtime, gross_wages, tax_withheld, net_paid,
              commission_amount)
           VALUES (gen_random_uuid(), $1, $2, NULL, $3, $4, $5, 0, $6, $7)`,
          [runId, l.employee_id, l.reg_hours, l.ot_hours, l.gross_wages, l.net_paid, l.commission_amount],
        );
      }
      // Flip the commission entries this run just paid: pending → paid,
      // stamped with the run so they can never be paid twice.
      const commissionStaffIds = lines.filter((l) => l.commission_amount > 0).map((l) => l.employee_id);
      if (commissionStaffIds.length > 0) {
        await client.query(
          `UPDATE public.crm_commission_entries
              SET status = 'paid', payroll_run_id = $1, updated_at = now()
            WHERE tenant_id = $2 AND entry_type = 'earned' AND status = 'pending'
              AND earned_on >= $3::date AND earned_on <= $4::date
              AND staff_id = ANY($5::uuid[])`,
          [runId, tenant, payPeriodStart, payPeriodEnd, commissionStaffIds],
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
          totalCommission: round2(lines.reduce((s, l) => s + l.commission_amount, 0)),
          commissionEntriesPaid: lines.reduce((s, l) => s + l.commission_entries, 0),
          periodDays,
          missingRateCount: missingRates.length,
          ...(missingRates.length > 0
            ? { note: `${missingRates.length} employee(s) have no wage rate on file (see missingRates) — their gross is $0 in this run. Set pay_type / hourly_rate / salary_amount / commission_rate on their staff record.` }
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
