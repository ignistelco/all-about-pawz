import { NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/payments — the seller's money surfaces (data graph E):
// wallet balances, payouts the platform scheduled/paid (E1), statements,
// tax documents issued to the seller (E3), their payout methods, and the
// tenant's published fee schedules (E2 — seller_fee_schedules are keyed by
// tenant + category, not by seller; the seller reads the schedule that
// applies to them), and the seller_wallet_transactions ledger behind the
// wallet (§8.2 — written by the accrual engine as 'earnings' and by the
// admin A5 hold/release actions as 'hold' / 'hold_release').
// Money columns on seller_* tables are dollars.
export async function GET() {
  const denied = await sellerSectionGuard("payments");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const [wallet, walletTransactions, payouts, statements, taxDocuments, methods, fees] = await Promise.all([
        scopedRows(c, "seller_wallets", sellerId),
        // sellerScopedRows passes orderBy through verbatim (its default is
        // already "created_at DESC"), so the ledger reads newest first.
        scopedRows(c, "seller_wallet_transactions", sellerId, "created_at DESC"),
        scopedRows(c, "seller_payouts", sellerId),
        scopedRows(c, "seller_statements", sellerId),
        scopedRows(c, "seller_tax_documents", sellerId),
        scopedRows(c, "seller_payment_methods", sellerId),
        c.query(
          `SELECT f.id, f.category_id, f.fee_type, f.rate, f.flat_amount,
                  f.effective_from, f.effective_to, cat.name AS category_name
             FROM public.seller_fee_schedules f
             LEFT JOIN public.seller_catalog_categories cat ON cat.id = f.category_id
            WHERE f.tenant_id = $1
              AND (f.effective_to IS NULL OR f.effective_to >= CURRENT_DATE)
            ORDER BY f.fee_type ASC, cat.name ASC NULLS FIRST`,
          [tenant],
        ).then((r) => r.rows),
      ]);
      return {
        wallet: wallet[0] || null,
        walletTransactions,
        payouts,
        statements,
        taxDocuments,
        methods,
        fees,
      };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load payments" },
      { status: 500 },
    );
  }
}
