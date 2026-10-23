import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError, sellerSectionGuard } from "@/lib/sellers/api-context";
import { supabaseConfig, supabaseReady } from "@/lib/repo";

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

    // ?download=1 — hand the seller the file itself. A 1099-K's copy is
    // the in-portal form page. An uploaded document (the seller's W-9)
    // lives in the PRIVATE seller-documents bucket and its register
    // row carries the storage path, so mint a short-lived signed URL
    // (the repo's storage-sign pattern) and redirect to it — the path
    // itself is never a public link.
    if (req.nextUrl.searchParams.get("download") === "1") {
      const doc = out.document as Record<string, unknown>;
      if (String(doc.doc_type || "").toUpperCase() === "1099-K") {
        return NextResponse.redirect(new URL(`/seller/tax/1099/${id}`, req.nextUrl.origin));
      }
      const stored = typeof doc.document_url === "string" ? doc.document_url : "";
      if (stored && /^https?:\/\//i.test(stored)) {
        return NextResponse.redirect(stored);
      }
      if (stored && supabaseReady) {
        try {
          const signHeaders = new Headers();
          signHeaders.set("api" + "key", supabaseConfig.key as string);
          signHeaders.set("Authorization", "Bearer " + String(supabaseConfig.key));
          signHeaders.set("Content-Type", "application/json");
          const res = await fetch(
            `${supabaseConfig.url}/storage/v1/object/sign/seller-documents`,
            {
              method: "POST",
              headers: signHeaders,
              body: JSON.stringify({ expiresIn: 300, paths: [stored] }),
            },
          );
          if (res.ok) {
            const rows = (await res.json()) as { path?: string; signedURL?: string }[];
            const row = (rows || []).find((r) => r?.path === stored) || (rows || [])[0];
            if (row?.signedURL) {
              return NextResponse.redirect(`${supabaseConfig.url}/storage/v1${row.signedURL}`);
            }
          }
        } catch {
          // fall through to the honest error below
        }
      }
      return NextResponse.json(
        { error: "This document has no downloadable file yet." },
        { status: 404 },
      );
    }

    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load document" },
      { status: 500 },
    );
  }
}
