import { NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/tax — the seller's tax position from the real
// stores: their tax identity tail (sellers.tax_id_last4), their tax
// documents (seller_tax_documents — 1099s and filings the platform
// issues), and the tenant's active tax rules (acct_tax_rules) that
// are applied to their sales. There is no seller_tax_classifications
// table in the live schema — classifications are the platform tax
// configuration carried on the rules themselves (classification +
// tax_code), which is what this returns.
export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId, seller } = sc.ctx;

    const out = await withPg(async (c) => {
      const [documents, rulesRes] = await Promise.all([
        scopedRows(c, "seller_tax_documents", sellerId),
        c.query(
          `SELECT id, jurisdiction, tax_type, state_code, rate, tax_code,
                  classification, auto_calc, is_active
             FROM public.acct_tax_rules
            WHERE tenant_id = $1
            ORDER BY jurisdiction, tax_type`,
          [tenant],
        ),
      ]);
      return {
        taxIdLast4: (seller as Record<string, unknown>).tax_id_last4 ?? null,
        documents,
        rules: rulesRes.rows as Record<string, unknown>[],
      };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load tax data" },
      { status: 500 },
    );
  }
}
