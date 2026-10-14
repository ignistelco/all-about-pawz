import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/notifications — platform → seller notifications
// (data-graph K3): fee changes, policy updates, payout events, and
// governance outcomes addressed to this seller. POST marks one (or all)
// of the seller's own notifications read.
export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const notifications = await scopedRows(c, "seller_notifications", sellerId);
      const unread = notifications.filter(
        (n) => (n as Record<string, unknown>).is_read === false,
      ).length;
      return { notifications, unread };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load notifications" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    const all = body.all === true;
    if (!id && !all) {
      return NextResponse.json({ error: "id or all is required" }, { status: 400 });
    }

    const out = await withPg(async (c) => {
      const res = all
        ? await c.query(
            `UPDATE public.seller_notifications
                SET is_read = true
              WHERE tenant_id = $1 AND seller_id = $2::uuid AND is_read = false`,
            [tenant, sellerId],
          )
        : await c.query(
            `UPDATE public.seller_notifications
                SET is_read = true
              WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = $3::uuid`,
            [tenant, sellerId, id],
          );
      return { updated: (res as { rowCount?: number }).rowCount ?? 0 };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json({ ok: true, updated: out.updated });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to update notifications" },
      { status: 500 },
    );
  }
}
