import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { resolveTenantId } from "@/lib/admin-api";
import { employeeUserId } from "@/lib/employee/staff";

// /api/employee/bank — the signed-in employee's OWN direct-deposit details
// (Employee §6.3 financial connection; the employee leg of BL-3).
//
// The details live on the employee's crm_staff record
// (bank_routing_number / bank_account_number / bank_account_type) — the
// same columns the admin Add Employee form writes and the payroll NACHA
// generator reads. Until this route existed no employee surface could
// view or edit them at all, so a payee's missing bank details could only
// be fixed by an admin re-typing them.
//
// Identity is the portal session (employeeUserId); an employee only ever
// reads or writes their OWN staff row. Reads return masked values —
// the full numbers are never sent back to the browser.

async function resolveStaffId(client: any, tenant: string, userId: string): Promise<string | null> {
  const s = await client.query(
    `SELECT id::text AS id FROM public.crm_staff WHERE tenant_id = $1 AND user_id = $2::uuid LIMIT 1`,
    [tenant, userId],
  );
  return s.rows[0]?.id || null;
}

function maskedBank(row: any) {
  const routing = String(row?.bank_routing_number || "").replace(/\D/g, "");
  const account = String(row?.bank_account_number || "");
  return {
    configured: routing.length === 9 && account.length > 0,
    bank_account_type: row?.bank_account_type || "checking",
    routing_last4: routing ? routing.slice(-4) : null,
    account_last4: account ? account.slice(-4) : null,
  };
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const staffId = await resolveStaffId(client, tenant, userId);
      if (!staffId) return NextResponse.json({ ok: true, bank: null });
      const r = await client.query(
        `SELECT bank_routing_number, bank_account_number, bank_account_type
           FROM public.crm_staff WHERE tenant_id = $1 AND id = $2::uuid`,
        [tenant, staffId],
      );
      return NextResponse.json({ ok: true, bank: maskedBank(r.rows[0]) });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/bank]", e.message);
    return NextResponse.json({ error: e.message || "Failed to fetch bank details" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = await employeeUserId(searchParams.get("user_id"));
  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }
  let body: any = {};
  try { body = await req.json(); } catch { /* empty */ }

  const clear = body.clear === true;
  const routing = String(body.bank_routing_number || "").replace(/\D/g, "");
  const account = String(body.bank_account_number || "").trim();
  const accountType = String(body.bank_account_type || "checking").toLowerCase();
  if (!clear) {
    if (routing.length !== 9) {
      return NextResponse.json({ ok: false, error: "Routing number must be 9 digits" }, { status: 400 });
    }
    if (!/^[0-9]{4,17}$/.test(account)) {
      return NextResponse.json({ ok: false, error: "Account number must be 4–17 digits" }, { status: 400 });
    }
    if (!["checking", "savings"].includes(accountType)) {
      return NextResponse.json({ ok: false, error: "Account type must be 'checking' or 'savings'" }, { status: 400 });
    }
  }

  try {
    const out = await withPg(async (client) => {
      const tenant = resolveTenantId(req);
      const staffId = await resolveStaffId(client, tenant, userId);
      if (!staffId) {
        return NextResponse.json({ ok: false, error: "No staff profile is linked to your login" }, { status: 404 });
      }
      const r = await client.query(
        `UPDATE public.crm_staff
            SET bank_routing_number = $3, bank_account_number = $4,
                bank_account_type = $5, updated_at = now()
          WHERE tenant_id = $1 AND id = $2::uuid
          RETURNING bank_routing_number, bank_account_number, bank_account_type`,
        [tenant, staffId, clear ? null : routing, clear ? null : account, clear ? null : accountType],
      );
      if (r.rows.length === 0) {
        return NextResponse.json({ ok: false, error: "Staff record not found" }, { status: 404 });
      }
      return NextResponse.json({ ok: true, bank: maskedBank(r.rows[0]) });
    });
    return out ?? NextResponse.json({ error: "Database unavailable" }, { status: 500 });
  } catch (e: any) {
    console.error("[employee/bank]", e.message);
    return NextResponse.json({ error: e.message || "Failed to save bank details" }, { status: 500 });
  }
}
