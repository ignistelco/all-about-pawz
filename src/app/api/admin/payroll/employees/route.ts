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
import { PAY_TYPES } from "@/lib/crm/commissions";

// POST /api/admin/payroll/employees — add an employee to crm_staff
// Body: { first_name, last_name, email, phone, role, is_groomer, hire_date,
//         pay_type ('hourly'|'salary'|'commission'|'salary_plus_commission'|
//         'hourly_plus_commission'), hourly_rate, salary_amount, salary_period
//         ('annual'|'monthly'|'biweekly'|'weekly'), commission_rate (percent),
//         bank_routing_number, bank_account_number, bank_account_type }
export async function POST(req: NextRequest) {
  const gate = await requireModuleApi("staff_groomer_management", "write");
  if (gate) return gate;
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }
  const firstName = String(body.first_name || "").trim();
  const lastName = String(body.last_name || "").trim();
  if (!firstName || !lastName) {
    return NextResponse.json({ ok: false, error: "first_name and last_name are required" }, { status: 400 });
  }
  const email = body.email ? String(body.email).trim() : null;
  const phone = body.phone ? String(body.phone).trim() : null;
  const role = body.role ? String(body.role).trim() : "Staff";
  const isGroomer = !!body.is_groomer;
  const hireDate = body.hire_date ? String(body.hire_date) : null;
  const displayName = `${firstName} ${lastName}`.trim();

  // Wage setup on the staff profile (crm_staff.pay_type / hourly_rate /
  // salary_amount / salary_period / commission_rate)
  const payType = body.pay_type ? String(body.pay_type).trim().toLowerCase() : "hourly";
  if (!(PAY_TYPES as readonly string[]).includes(payType)) {
    return NextResponse.json({ ok: false, error: `pay_type must be one of: ${PAY_TYPES.join(", ")}` }, { status: 400 });
  }
  const parseRate = (v: any): { value: number | null; valid: boolean } => {
    if (v === null || v === undefined || String(v).trim() === "") return { value: null, valid: true };
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? { value: n, valid: true } : { value: null, valid: false };
  };
  const hourly = parseRate(body.hourly_rate);
  const salary = parseRate(body.salary_amount);
  if (!hourly.valid || !salary.valid) {
    return NextResponse.json({ ok: false, error: "hourly_rate and salary_amount must be non-negative numbers" }, { status: 400 });
  }
  const commission = parseRate(body.commission_rate);
  if (!commission.valid || (commission.value != null && commission.value > 100)) {
    return NextResponse.json({ ok: false, error: "commission_rate must be a percent between 0 and 100" }, { status: 400 });
  }
  const salaryPeriod = body.salary_period ? String(body.salary_period).trim().toLowerCase() : null;
  if (salaryPeriod != null && !["annual", "monthly", "biweekly", "weekly"].includes(salaryPeriod)) {
    return NextResponse.json({ ok: false, error: "salary_period must be 'annual', 'monthly', 'biweekly' or 'weekly'" }, { status: 400 });
  }

  return withPg(async (client) => {
    const tenant = resolveTenantId(req);
    // Check if bank columns exist (added via migration)
    const colCheck = await client.query(
      `SELECT column_name FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'crm_staff'
          AND column_name IN ('bank_routing_number', 'bank_account_number', 'bank_account_type')`,
    );
    const hasBankCols = colCheck.rows.length === 3;

    let r;
    if (hasBankCols) {
      r = await client.query(
        `INSERT INTO public.crm_staff
           (id, tenant_id, display_name, first_name, last_name, email, phone, role,
            is_groomer, is_active, hire_date, pay_type, hourly_rate, salary_amount,
            bank_routing_number, bank_account_number, bank_account_type,
            commission_rate, salary_period)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, true, $9::date, $10, $11, $12, $13, $14, $15, $16, $17)
         RETURNING id::text AS id, display_name, pay_type,
                   hourly_rate::numeric AS hourly_rate, salary_amount::numeric AS salary_amount,
                   commission_rate::numeric AS commission_rate, salary_period`,
        [tenant, displayName, firstName, lastName, email, phone, role, isGroomer, hireDate,
         payType, hourly.value, salary.value,
         body.bank_routing_number ? String(body.bank_routing_number) : null,
         body.bank_account_number ? String(body.bank_account_number) : null,
         body.bank_account_type ? String(body.bank_account_type) : "checking",
         commission.value, salaryPeriod],
      );
    } else {
      r = await client.query(
        `INSERT INTO public.crm_staff
           (id, tenant_id, display_name, first_name, last_name, email, phone, role,
            is_groomer, is_active, hire_date, pay_type, hourly_rate, salary_amount,
            commission_rate, salary_period)
         VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, true, $9::date, $10, $11, $12, $13, $14)
         RETURNING id::text AS id, display_name, pay_type,
                   hourly_rate::numeric AS hourly_rate, salary_amount::numeric AS salary_amount,
                   commission_rate::numeric AS commission_rate, salary_period`,
        [tenant, displayName, firstName, lastName, email, phone, role, isGroomer, hireDate,
         payType, hourly.value, salary.value, commission.value, salaryPeriod],
      );
    }
    return NextResponse.json({
      ok: true,
      employee: r.rows[0],
      bankColumnsAvailable: hasBankCols,
      ...(hasBankCols ? {} : { note: "Bank columns not yet added — run the payroll-bank-columns SQL to enable ACH." }),
    });
  }).then((r) => r ?? NextResponse.json({ error: "DB unavailable" }, { status: 503 }))
    .catch((e: any) => NextResponse.json({ error: e?.message }, { status: 500 }));
}
