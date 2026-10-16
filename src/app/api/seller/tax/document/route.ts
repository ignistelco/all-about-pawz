import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError, sellerSectionGuard } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/seller/tax/document?id=<seller_tax_documents uuid> — the
// seller's own copy of one issued tax document (H.7). For a 1099-K the
// register row's document_url points at the ADMIN form view
// (/admin/sellers/tax/1099k/<generation id>) — a portal the seller
// cannot open — so retrieval for the seller is served here instead:
// the document row (scoped to the signed-in seller) joined to its
// generation record (seller_1099k_generations, linked by
// tax_document_id), whose figures are the form: reportable gross and
// transaction count computed by the platform's generation run from
// the seller's recorded orders. Filing stays honest: the platform
// generates the form from recorded data; it does not transmit to the
// IRS, and filing_status says so until a filing integration records
// otherwise.
export async function GET(req: NextRequest) {
  const denied = await sellerSectionGuard("tax");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId, seller } = sc.ctx;
    const id = req.nextUrl.searchParams.get("id") || "";
    if (!UUID_RE.test(id)) {
      return NextResponse.json({ error: "A document id is required" }, { status: 400 });
    }

    const out = await withPg(async (c) => {
      const docRes = await c.query(
        `SELECT id, doc_type, tax_year, document_url, status, created_at
           FROM public.seller_tax_documents
          WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = $3::uuid
          LIMIT 1`,
        [tenant, sellerId, id],
      );
      const doc = docRes.rows[0] as Record<string, unknown> | undefined;
      if (!doc) return null;
      let generation: Record<string, unknown> | null = null;
      if (String(doc.doc_type || "").toUpperCase() === "1099-K") {
        const genRes = await c.query(
          `SELECT id, tax_year, gross_amount::float AS gross_amount,
                  transaction_count, basis, filing_status, generated_at, updated_at
             FROM public.seller_1099k_generations
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND tax_document_id = $3::uuid
            ORDER BY generated_at DESC LIMIT 1`,
          [tenant, sellerId, id],
        );
        generation = (genRes.rows[0] as Record<string, unknown>) ?? null;
      }
      return {
        document: doc,
        generation,
        seller: {
          display_name: seller.display_name ?? null,
          legal_name: (seller as Record<string, unknown>).legal_name ?? null,
          tax_id_last4: (seller as Record<string, unknown>).tax_id_last4 ?? null,
        },
      };
    });

    if (!out) {
      return NextResponse.json({ error: "That document isn't on your account." }, { status: 404 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load document" },
      { status: 500 },
    );
  }
}
