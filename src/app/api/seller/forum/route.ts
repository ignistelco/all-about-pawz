import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// GET /api/seller/forum — the tenant's seller-community forum
// (seller_forum_threads / seller_forum_replies): threads are shared across
// the tenant's sellers by design, so reads are tenant-scoped while writes
// are stamped with the signed-in seller. POST creates a thread
// ({ title, body }) or a reply ({ thread_id, body }).
export async function GET() {
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const threadsRes = await c.query(
        `SELECT t.id, t.seller_id, t.title, t.body, t.status, t.created_at, t.updated_at,
                (t.seller_id = $2::uuid) AS mine,
                COUNT(r.id)::int AS reply_count
           FROM public.seller_forum_threads t
           LEFT JOIN public.seller_forum_replies r
             ON r.thread_id = t.id AND r.tenant_id = $1
          WHERE t.tenant_id = $1
          GROUP BY t.id
          ORDER BY t.updated_at DESC
          LIMIT 100`,
        [tenant, sellerId],
      );
      const threadIds = threadsRes.rows.map((t) => (t as { id: string }).id);
      let replies: unknown[] = [];
      if (threadIds.length) {
        const repRes = await c.query(
          `SELECT id, thread_id, seller_id, body, created_at
             FROM public.seller_forum_replies
            WHERE tenant_id = $1 AND thread_id = ANY($2::uuid[])
            ORDER BY created_at ASC
            LIMIT 500`,
          [tenant, threadIds],
        );
        replies = repRes.rows;
      }
      return { threads: threadsRes.rows, replies };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load forum" },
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
    const text = typeof body.body === "string" ? body.body.trim() : "";
    const threadId = typeof body.thread_id === "string" ? body.thread_id : "";
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!text) {
      return NextResponse.json({ error: "body is required" }, { status: 400 });
    }

    const out = await withPg(async (c) => {
      if (threadId) {
        const own = await c.query(
          `SELECT id FROM public.seller_forum_threads
            WHERE id = $1::uuid AND tenant_id = $2 LIMIT 1`,
          [threadId, tenant],
        );
        if (!own.rows[0]) return { notFound: true as const };
        const ins = await c.query(
          `INSERT INTO public.seller_forum_replies (tenant_id, thread_id, seller_id, body)
           VALUES ($1, $2::uuid, $3::uuid, $4)
           RETURNING id, thread_id, seller_id, body, created_at`,
          [tenant, threadId, sellerId, text],
        );
        await c.query(
          `UPDATE public.seller_forum_threads SET updated_at = now() WHERE id = $1::uuid`,
          [threadId],
        );
        return { reply: ins.rows[0] as Record<string, unknown> };
      }
      if (!title) return { badTitle: true as const };
      const ins = await c.query(
        `INSERT INTO public.seller_forum_threads (tenant_id, seller_id, title, body, status)
         VALUES ($1, $2::uuid, $3, $4, 'open')
         RETURNING id, seller_id, title, body, status, created_at`,
        [tenant, sellerId, title, text],
      );
      return { thread: ins.rows[0] as Record<string, unknown> };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    if ("notFound" in out) {
      return NextResponse.json({ error: "Thread not found" }, { status: 404 });
    }
    if ("badTitle" in out) {
      return NextResponse.json({ error: "title is required" }, { status: 400 });
    }
    return NextResponse.json({ ok: true, ...out }, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to post to forum" },
      { status: 500 },
    );
  }
}
