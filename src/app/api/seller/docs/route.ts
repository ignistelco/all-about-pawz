import { NextResponse } from "next/server";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { fetchSellerDocs } from "@/lib/sellers/docs";

export const dynamic = "force-dynamic";

// GET /api/seller/docs — the seller help library (§14). The merge of
// the two published stores (Document Center doc_articles, authored in
// /admin/docs and winning slug collisions, + the seeded
// seller_doc_articles across the 18 §14 domains filling the rest)
// lives in src/lib/sellers/docs.ts, shared with the /seller/docs
// pages so the API and the pages can never drift apart.
export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const articles = await fetchSellerDocs(sc.ctx.tenant);
    if (!articles) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json({ articles });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load docs" },
      { status: 500 },
    );
  }
}
