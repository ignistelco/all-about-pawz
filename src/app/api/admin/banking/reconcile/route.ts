import { NextRequest, NextResponse } from "next/server";
import { resolveTenantId } from "@/lib/admin-api";
import { requireModuleApi } from "@/lib/admin/modules";
import { withPg } from "@/lib/crm/enterprise";

export const dynamic = "force-dynamic";

// ============================================================================
// /api/admin/banking/reconcile — match a bank transaction to a journal entry.
// POST { transaction_id, journal_entry_id? } → marks reconciled.
// POST { transaction_id, unreconcile: true } → back to unmatched.
// ============================================================================

export async function POST(req: NextRequest) {
  const gate = await requireModuleApi("accounting", "write");
  if (gate) return gate;
  const tenant = resolveTenantId(req);
  const body = await req.json().catch(() => ({}));
  const txnId = body.transaction_id;
  if (!txnId) return NextResponse.json({ error: "transaction_id required" }, { status: 400 });

  const row = await withPg(async (c) => {
    if (body.unreconcile) {
      const { rows } = await c.query(
        `UPDATE public.acct_bank_transactions
            SET match_status = 'unmatched', matched_journal_line_id = NULL
          WHERE id = $1 AND tenant_id = $2 RETURNING id, match_status`,
        [txnId, tenant]
      );
      return rows[0] || null;
    }
    // If a journal entry is given, verify it exists under this tenant.
    let matchedLine: string | null = null;
    if (body.journal_entry_id) {
      const je = await c.query(
        `SELECT id FROM public.acct_journal_entries WHERE id = $1 AND tenant_id = $2`,
        [body.journal_entry_id, tenant]
      );
      if (je.rows.length === 0) return { error: "journal entry not found" };
      matchedLine = body.journal_entry_id;
    }
    const { rows } = await c.query(
      `UPDATE public.acct_bank_transactions
          SET match_status = 'reconciled', matched_journal_line_id = COALESCE($3, matched_journal_line_id)
        WHERE id = $1 AND tenant_id = $2 RETURNING id, match_status, matched_journal_line_id`,
      [txnId, tenant, matchedLine]
    );
    return rows[0] || null;
  });
  if (!row) return NextResponse.json({ error: "Transaction not found" }, { status: 404 });
  if ((row as any).error) return NextResponse.json({ error: (row as any).error }, { status: 400 });
  return NextResponse.json({ transaction: row });
}
