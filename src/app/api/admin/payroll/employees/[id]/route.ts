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

// PATCH /api/admin/payroll/employees/[id] — edit the pay profile on a
// crm_staff record. The profile is the single source of truth for pay:
//   pay_type: hourly | salary | commission | salary_plus_commission |
//             hourly_plus_commission
//   hourly_rate, salary_amount (+ salary_period), commission_rate (percent
//   of service price — drives commission accrual on appointment completion).
// Body: any subset of those fields. A field sent as null/"" clears it.
export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const gate = await requireModuleApi("staff_groomer_management", "write");
  if (gate) return gate;
  const { id } = await ctx.params;
  if (!id) return NextResponse.json({ ok: false, error: "employee id is required" }, { status: 400 });

  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }

  const parseRate = (v: any): { present: boolean; value: number | null; valid: boolean } => {
    if (v === undefined) return { present: false, value: null, valid: true };
    if (v === null || String(v).trim() === "") return { present: true, value: null, valid: true };
    const n = Number(v);
    return Number.isFinite(n) && n >= 0
      ? { present: true, value: n, valid: true }
      : { present: true, value: null, valid: false };
  };

  const sets: string[] = [];
  const params: unknown[] = [];
  const push = (col: string, value: unknown) => {
    params.push(value);
    sets.push(`${col} = $${params.length}`);
  };

  if (body.pay_type !== undefined) {
    const payType = String(body.pay_type || "").trim().toLowerCase();
    if (!(PAY_TYPES as readonly string[]).includes(payType)) {
      return NextResponse.json({ ok: false, error: `pay_type must be one of: ${PAY_TYPES.join(", ")}` }, { status: 400 });
    }
    push("pay_type", payType);
  }
  const hourly = parseRate(body.hourly_rate);
  if (!hourly.valid) return NextResponse.json({ ok: false, error: "hourly_rate must be a non-negative number" }, { status: 400 });
  if (hourly.present) push("hourly_rate", hourly.value);

  const salary = parseRate(body.salary_amount);
  if (!salary.valid) return NextResponse.json({ ok: false, error: "salary_amount must be a non-negative number" }, { status: 400 });
  if (salary.present) push("salary_amount", salary.value);

  if (body.salary_period !== undefined) {
    const period = body.salary_period == null || String(body.salary_period).trim() === ""
      ? null
      : String(body.salary_period).trim().toLowerCase();
    if (period != null && !["annual", "monthly", "biweekly", "weekly"].includes(period)) {
      return NextResponse.json({ ok: false, error: "salary_period must be 'annual', 'monthly', 'biweekly' or 'weekly'" }, { status: 400 });
    }
    push("salary_period", period);
  }

  const commission = parseRate(body.commission_rate);
  if (!commission.valid || (commission.value != null && commission.value > 100)) {
    return NextResponse.json({ ok: false, error: "commission_rate must be a percent between 0 and 100" }, { status: 400 });
  }
  if (commission.present) push("commission_rate", commission.value);

  if (sets.length === 0) {
    return NextResponse.json({ ok: false, error: "No pay fields provided" }, { status: 400 });
  }

  return withPg(async (client) => {
    const tenant = resolveTenantId(req);
    params.push(id, tenant);
    const r = await client.query(
      `UPDATE public.crm_staff
          SET ${sets.join(", ")}, updated_at = now()
        WHERE id = $${params.length - 1}::uuid AND tenant_id = $${params.length}
        RETURNING id::text AS id, display_name, pay_type,
                  hourly_rate::numeric AS hourly_rate,
                  salary_amount::numeric AS salary_amount, salary_period,
                  commission_rate::numeric AS commission_rate`,
      params,
    );
    if (r.rows.length === 0) {
      return NextResponse.json({ ok: false, error: "Employee not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, employee: r.rows[0] });
  }).then((r) => r ?? NextResponse.json({ error: "DB unavailable" }, { status: 503 }))
    .catch((e: any) => NextResponse.json({ error: e?.message }, { status: 500 }));
}
