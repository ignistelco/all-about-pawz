import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/messages — the seller's buyer-message threads
// (seller_message_threads / seller_messages). With ?thread=<id>, also
// returns that thread's messages. POST replies on one of the seller's OWN
// threads — thread ownership is verified server-side before the insert.
export async function GET(req: NextRequest) {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const threadId = req.nextUrl.searchParams.get("thread") || "";

    const out = await withPg(async (c) => {
      const threads = await scopedRows(
        c,
        "seller_message_threads",
        sellerId,
        "last_message_at DESC NULLS LAST, created_at DESC",
      );
      let messages: unknown[] = [];
      if (threadId) {
        const own = await c.query(
          `SELECT id FROM public.seller_message_threads
            WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid
            LIMIT 1`,
          [threadId, tenant, sellerId],
        );
        if (own.rows[0]) {
          const res = await c.query(
            `SELECT id, thread_id, sender_type, sender_id, body, created_at
               FROM public.seller_messages
              WHERE tenant_id = $1 AND thread_id = $2::uuid
              ORDER BY created_at ASC
              LIMIT 200`,
            [tenant, threadId],
          );
          messages = res.rows;
        }
      }
      return { threads, messages };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load messages" },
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
    const threadId = typeof body.thread_id === "string" ? body.thread_id : "";
    const text = typeof body.body === "string" ? body.body.trim() : "";
    if (!threadId || !text) {
      return NextResponse.json({ error: "thread_id and body are required" }, { status: 400 });
    }

    const out = await withPg(async (c) => {
      const own = await c.query(
        `SELECT id FROM public.seller_message_threads
          WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid
          LIMIT 1`,
        [threadId, tenant, sellerId],
      );
      if (!own.rows[0]) return { notFound: true as const };
      const ins = await c.query(
        `INSERT INTO public.seller_messages (tenant_id, thread_id, sender_type, body)
         VALUES ($1, $2::uuid, 'seller', $3)
         RETURNING id, thread_id, sender_type, body, created_at`,
        [tenant, threadId, text],
      );
      await c.query(
        `UPDATE public.seller_message_threads
            SET last_message_at = now(), updated_at = now()
          WHERE id = $1::uuid`,
        [threadId],
      );
      return { message: ins.rows[0] as Record<string, unknown> };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    if ("notFound" in out) {
      return NextResponse.json({ error: "Thread not found" }, { status: 404 });
    }
    return NextResponse.json({ ok: true, message: out.message }, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to send message" },
      { status: 500 },
    );
  }
}
