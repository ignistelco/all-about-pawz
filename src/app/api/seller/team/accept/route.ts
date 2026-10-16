import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";
import { cookies } from "next/headers";
import { withPg, TENANT_ID } from "@/lib/crm/enterprise";
import { authedEmail } from "@/app/api/seller/returns/route";
import { SESSION_COOKIE_NAME, verifySessionToken } from "@/lib/pawz-auth";
import { TEAM_ROLE_LABELS, isTeamRole } from "@/lib/sellers/team";

export const dynamic = "force-dynamic";

// POST /api/seller/team/accept { token } — the invitee accepts. Rules:
// the token's hash must match a live 'invited' row, unexpired; the
// signed-in session email must BE the invited email (an invite is not
// transferable). On success the row flips to 'active', links the auth
// user id when the session carries one, and sellerContext starts
// resolving this session to the owner's store with the row's role.
export async function POST(req: NextRequest) {
  const email = await authedEmail();
  if (!email) return NextResponse.json({ error: "Sign in first, then open the invitation link again." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (!token) return NextResponse.json({ error: "Missing invitation token" }, { status: 400 });
  const hash = createHash("sha256").update(token).digest("hex");
  const payload = verifySessionToken((await cookies()).get(SESSION_COOKIE_NAME)?.value);
  const sub = payload?.sub && /^[0-9a-f-]{36}$/i.test(payload.sub) ? payload.sub : null;

  const out = await withPg(async (c) => {
    const res = await c.query(
      `SELECT id, seller_id, email, role, status, invite_expires_at
         FROM public.seller_users
        WHERE tenant_id = $1 AND invite_token_hash = $2
        LIMIT 1`,
      [TENANT_ID(), hash],
    );
    const row = res.rows[0] as { id: string; seller_id: string; email: string; role: string; status: string; invite_expires_at: string | null } | undefined;
    if (!row) return { error: "This invitation link is invalid or has already been used.", status: 404 as const };
    if (row.status !== "invited") return { error: "This invitation has already been accepted or withdrawn.", status: 409 as const };
    if (row.invite_expires_at && new Date(row.invite_expires_at) < new Date()) {
      return { error: "This invitation has expired — ask the store owner to resend it.", status: 410 as const };
    }
    if (row.email.toLowerCase() !== email.toLowerCase()) {
      return { error: `This invitation was sent to ${row.email}. Sign in with that email address to accept it.`, status: 403 as const };
    }
    // Link the auth user id when available; the email is the operative
    // key either way, so an FK mismatch must never block acceptance.
    let linked = false;
    if (sub) {
      try {
        await c.query(
          `UPDATE public.seller_users SET status = 'active', user_id = $1::uuid, accepted_at = now(), invite_token_hash = NULL, invite_expires_at = NULL, updated_at = now() WHERE id = $2::uuid`,
          [sub, row.id],
        );
        linked = true;
      } catch { linked = false; }
    }
    if (!linked) {
      await c.query(
        `UPDATE public.seller_users SET status = 'active', accepted_at = now(), invite_token_hash = NULL, invite_expires_at = NULL, updated_at = now() WHERE id = $1::uuid`,
        [row.id],
      );
    }
    const sellerRes = await c.query(
      `SELECT display_name, legal_name FROM public.sellers WHERE id = $1::uuid LIMIT 1`,
      [row.seller_id],
    );
    return { role: row.role, storeName: (sellerRes.rows[0]?.display_name ?? sellerRes.rows[0]?.legal_name ?? "the store") as string };
  });
  if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
  return NextResponse.json({
    ok: true,
    role: out.role,
    roleLabel: isTeamRole(out.role) ? TEAM_ROLE_LABELS[out.role] : out.role,
    storeName: out.storeName,
  });
}
