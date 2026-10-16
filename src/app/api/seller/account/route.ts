import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/account — the seller's account record: their sellers row,
// capability grants, and team members (seller_users). PATCH updates the
// seller's OWN public record — a strict field whitelist (display name,
// legal name, phone, website); identity fields (email, status, commission)
// are platform-controlled and are never writable from the seller side.
const PATCHABLE: Record<string, string> = {
  display_name: "display_name",
  legal_name: "legal_name",
  phone: "phone",
  website: "website",
};

export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId, seller } = sc.ctx;

    const out = await withPg(async (c) => {
      const [capRes, team] = await Promise.all([
        c.query(
          `SELECT is_pro, pro_since, pro_tier, can_advertise, can_bulk_import, status
             FROM public.seller_capabilities
            WHERE tenant_id = $1 AND seller_id = $2::uuid
            LIMIT 1`,
          [tenant, sellerId],
        ),
        scopedRows(c, "seller_users", sellerId),
      ]);
      return { seller, capabilities: capRes.rows[0] || null, team };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load account" },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [key, column] of Object.entries(PATCHABLE)) {
      if (typeof body[key] === "string") {
        params.push((body[key] as string).trim());
        sets.push(`${column} = $${params.length}`);
      }
    }
    if (sets.length === 0) {
      return NextResponse.json({ error: "No updatable fields supplied" }, { status: 400 });
    }

    const out = await withPg(async (c) => {
      params.push(sellerId, tenant);
      const res = await c.query(
        `UPDATE public.sellers
            SET ${sets.join(", ")}, updated_at = now()
          WHERE id = $${params.length - 1}::uuid AND tenant_id = $${params.length}
          RETURNING id, legal_name, display_name, slug, email, phone, website,
                    status, seller_type, commission_rate, tax_id_last4,
                    approved_at, updated_at`,
        params,
      );
      return { seller: res.rows[0] || null };
    });

    if (!out || !out.seller) {
      return NextResponse.json({ error: "Seller not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, seller: out.seller });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to update account" },
      { status: 500 },
    );
  }
}
