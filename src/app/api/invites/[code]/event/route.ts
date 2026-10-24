import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";

export const dynamic = "force-dynamic";

/**
 * POST /api/invites/:code/event { kind: 'view' | 'click' } — public
 * engagement beacon for invite landing pages (§06.08 invite
 * performance). Views are also recorded server-side by the landing
 * page itself; product clicks arrive here from the landing's buttons.
 * Only live invites (active, unexpired) record events.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ code: string }> },
) {
  const { code } = await params;
  let kind = "click";
  try {
    const body = (await req.json()) as { kind?: string };
    if (body.kind === "view" || body.kind === "click") kind = body.kind;
  } catch {
    /* default kind stands */
  }
  try {
    const rows = await pgQueryStrict<{ id: string }>(
      `SELECT id FROM public.affiliate_invites
        WHERE code = $1 AND status = 'active'
          AND (expires_at IS NULL OR expires_at > now())
        LIMIT 1`,
      [code],
    );
    if (!rows.length) return NextResponse.json({ ok: false }, { status: 404 });
    await pgQueryStrict(
      `INSERT INTO public.affiliate_invite_events (invite_id, kind) VALUES ($1, $2)`,
      [rows[0].id, kind],
    );
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
