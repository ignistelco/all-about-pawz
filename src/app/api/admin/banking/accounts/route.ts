import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";

export const dynamic = "force-dynamic";

// ============================================================================
// /api/admin/banking/accounts — manual bank account tracking (3.10 Banking).
// No Plaid/bank-feed integration — accounts are entered and balanced by hand.
// ============================================================================

export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("accounting", "read");
  if (gate) return gate;
  const tenant = resolveTenantId(req);
  const rows = await withPg(async (c) => {
    const { rows } = await c.query(
      `SELECT a.id, a.name, a.institution_name, a.account_type,
              a.masked_account_number, a.currency, a.is_active,
              a.last_sync_at, a.provider, a.updated_at AS created_at,
              COALESCE(SUM(t.amount), 0) AS ledger_balance,
              COUNT(t.id)::int AS txn_count
         FROM public.acct_bank_accounts a
         LEFT JOIN public.acct_bank_transactions t
           ON t.bank_account_id = a.id AND t.tenant_id = a.tenant_id
        WHERE a.tenant_id = $1
        GROUP BY a.id
        ORDER BY a.is_active DESC, a.name`,
      [tenant]
    );
    return rows;
  });
  return NextResponse.json({ accounts: rows ?? [] });
}

export async function POST(req: NextRequest) {
  const gate = await requireModuleApi("accounting", "write");
  if (gate) return gate;
  const tenant = resolveTenantId(req);
  const body = await req.json().catch(() => ({}));
  const name = String(body.name || "").trim();
  if (!name) return NextResponse.json({ error: "name required" }, { status: 400 });
  const row = await withPg(async (c) => {
    const { rows } = await c.query(
      `INSERT INTO public.acct_bank_accounts
         (tenant_id, name, institution_name, account_type, masked_account_number, currency, is_active, metadata)
       VALUES ($1,$2,$3,$4,$5,$6,true,$7)
       RETURNING id, name, institution_name, account_type, masked_account_number, currency, is_active`,
      [
        tenant, name,
        body.institution_name || body.institution || null,
        body.account_type || "checking",
        body.masked_account_number || body.last_four || null,
        body.currency || "USD",
        JSON.stringify({ notes: body.notes || null }),
      ]
    );
    return rows[0];
  });
  return NextResponse.json({ account: row }, { status: 201 });
}
