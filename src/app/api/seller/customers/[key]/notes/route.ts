import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import {
  sellerContext,
  sellerContextError,
  sellerSectionGuard,
} from "@/lib/sellers/api-context";
import {
  getSellerCustomer,
  normalizeTags,
  type CustomerQueryFn,
} from "@/lib/sellers/customers";

export const dynamic = "force-dynamic";

// POST/PATCH /api/seller/customers/[key]/notes — the seller's PRIVATE
// notes + tags for one of their customers (seller_customer_notes,
// migration 20261142). One row per (tenant, seller, customer_key),
// upserted. The customer key must resolve to a real customer OF THIS
// SELLER first — notes can never be planted on a stranger's key, and
// no other seller (or the platform CRM) ever reads these rows.
async function saveNotes(
  req: NextRequest,
  { params }: { params: Promise<{ key: string }> },
) {
  const denied = await sellerSectionGuard("customers");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const key = decodeURIComponent((await params).key || "").trim();
    if (!key) {
      return NextResponse.json({ error: "Customer key is required" }, { status: 400 });
    }
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const notes = typeof body.notes === "string" ? body.notes.slice(0, 10000) : "";
    const tags = normalizeTags(body.tags);

    const out = await withPg(async (c) => {
      const q: CustomerQueryFn = async (sql, p) =>
        (await c.query(sql, p as unknown[])).rows as Record<string, unknown>[];

      const customer = await getSellerCustomer(q, tenant, sellerId, key);
      if (!customer) return { notFound: true as const };

      // The upsert keys on the canonical key the aggregate resolved,
      // so a customer reached by id or by email writes the same row.
      const rows = await q(
        `INSERT INTO public.seller_customer_notes
           (tenant_id, seller_id, customer_key, notes, tags)
         VALUES ($1, $2::uuid, $3, $4, $5::jsonb)
         ON CONFLICT (tenant_id, seller_id, customer_key)
         DO UPDATE SET notes = EXCLUDED.notes, tags = EXCLUDED.tags
         RETURNING id, customer_key, notes, tags, updated_at`,
        [tenant, sellerId, customer.customer_key, notes, JSON.stringify(tags)],
      );
      return { note: rows[0] };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    if ("notFound" in out) {
      return NextResponse.json({ error: "Customer not found" }, { status: 404 });
    }
    return NextResponse.json({
      ok: true,
      note: { ...out.note, tags: normalizeTags(out.note.tags) },
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to save notes" },
      { status: 500 },
    );
  }
}

export const POST = saveNotes;
export const PATCH = saveNotes;
