import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";
import { generateNachaFile, AchEmployee, AchCompany } from "@/lib/payroll/nacha";

// GET /api/admin/payroll/runs/[id]/ach — generate NACHA file for a payroll run
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const gate = await requireModuleApi("staff_groomer_management", "read");
  if (gate) return gate;
  const { id: runId } = await params;
  return withPg(async (client) => {
    const tenant = resolveTenantId(req);

    // Get the run
    const runRes = await client.query(
      `SELECT id::text AS id, number, pay_period_start::text AS pay_period_start,
              pay_period_end::text AS pay_period_end, pay_date::text AS pay_date, status
         FROM public.payroll_runs WHERE id = $1::uuid AND tenant_id = $2`,
      [runId, tenant],
    );
    if (runRes.rows.length === 0) {
      return NextResponse.json({ error: "Payroll run not found" }, { status: 404 });
    }
    const run = runRes.rows[0];

    // Check for bank columns
    const colCheck = await client.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'crm_staff'
          AND column_name IN ('bank_routing_number', 'bank_account_number', 'bank_account_type')`,
    );
    const hasBankCols = colCheck.rows.length === 3;

    // Get processed timesheets for the run period with employee info
    // Note: gross pay requires wage rates which are not configured — amounts
    // will be 0 until rates are set. The file structure is valid NACHA.
    const tsRes = await client.query(
      `SELECT t.employee_id::text AS employee_id, s.display_name AS employee_name,
              SUM(COALESCE(t.hours_regular, 0) + COALESCE(t.hours_overtime, 0) * 1.5)::numeric AS total_hours
         ${hasBankCols ? `, s.bank_routing_number, s.bank_account_number, s.bank_account_type` : ""}
         FROM public.payroll_timesheets t
         LEFT JOIN public.crm_staff s ON s.id = t.employee_id
        WHERE t.tenant_id = $1 AND t.status IN ('processed', 'approved')
          AND t.week_start >= $2::date AND t.week_start <= $3::date
        GROUP BY t.employee_id, s.display_name
        ${hasBankCols ? `, s.bank_routing_number, s.bank_account_number, s.bank_account_type` : ""}`,
      [tenant, run.pay_period_start, run.pay_period_end],
    );

    const employees: AchEmployee[] = [];
    const skipped: string[] = [];
    for (const row of tsRes.rows) {
      const routing = hasBankCols ? String(row.bank_routing_number || "").replace(/\D/g, "") : "";
      const account = hasBankCols ? String(row.bank_account_number || "") : "";
      if (routing.length !== 9 || !account) {
        skipped.push(String(row.employee_name || row.employee_id));
        continue;
      }
      employees.push({
        name: String(row.employee_name || "Employee"),
        routingNumber: routing,
        accountNumber: account,
        accountType: String(row.bank_account_type || "checking") === "savings" ? "savings" : "checking",
        amountCents: 0, // wage rates not configured — honest zero
        employeeId: String(row.employee_id).slice(0, 15),
      });
    }

    const company: AchCompany = {
      name: "ALL ABOUT PAWZ",
      companyId: "0000000000", // placeholder — replace with real EIN
      originRouting: "000000000", // placeholder — replace with ODFI routing
      originName: "ALL ABOUT PAWZ",
      destinationName: "BANK",
    };

    const nacha = generateNachaFile(company, employees, new Date(run.pay_date || run.pay_period_end));

    return new NextResponse(nacha, {
      headers: {
        "Content-Type": "text/plain",
        "Content-Disposition": `attachment; filename="ach-${run.number}.txt"`,
      },
    });
  }).then((r) => r ?? NextResponse.json({ error: "DB unavailable" }, { status: 503 }))
    .catch((e: any) => NextResponse.json({ error: e?.message }, { status: 500 }));
}
