import { NextRequest, NextResponse } from "next/server";
import { createHash, randomBytes } from "crypto";
import { withPg, TENANT_ID } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";
import { sendEmail } from "@/lib/email";
import { toResendVariables } from "@/lib/email/resend-templates";
import { TEAM_MANAGER_ROLES, TEAM_ROLE_LABELS, isTeamRole } from "@/lib/sellers/team";

export const dynamic = "force-dynamic";

// POST /api/seller/account/users/resend — re-issue an invitation: fresh
// token (the old link dies), fresh 7-day expiry, fresh email. Owner/admin
// only, and only for members still in 'invited' status.
export async function POST(req: NextRequest) {
  const sc = await sellerContext();
  if (!sc.ok) {
    const err = sellerContextError(sc.reason);
    return NextResponse.json({ error: err.error }, { status: err.status });
  }
  const a = sc.ctx.access;
  if (!(a.kind === "owner" || (a.kind === "team" && TEAM_MANAGER_ROLES.includes(a.role)))) {
    return NextResponse.json({ error: "Only the store owner or an admin can manage the team." }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });
  const raw = randomBytes(32).toString("base64url");
  const hash = createHash("sha256").update(raw).digest("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 3600_000).toISOString();
  const out = await withPg(async (c) => {
    const res = await c.query(
      `UPDATE public.seller_users
          SET invite_token_hash = $1, invite_expires_at = $2, last_invite_sent_at = now(), updated_at = now()
        WHERE id = $3::uuid AND seller_id = $4::uuid AND tenant_id = $5 AND status = 'invited'
        RETURNING email, name, role`,
      [hash, expiresAt, id, sc.ctx.sellerId, TENANT_ID()],
    );
    const user = res.rows[0] as { email: string; name: string | null; role: string } | undefined;
    if (!user) return null;
    await writeSellerAudit(c, {
      tenantId: TENANT_ID(), sellerId: sc.ctx.sellerId, actorType: "seller",
      action: "team.invite_resent", entityType: "seller_users", entityId: id,
      afterState: { email: user.email }, ipAddress: requestIp(req),
    });
    return user;
  });
  if (!out) return NextResponse.json({ error: "No pending invitation for that member" }, { status: 404 });
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
  const roleLabel = isTeamRole(out.role) ? TEAM_ROLE_LABELS[out.role] : out.role;
  const storeName = String(sc.ctx.seller.display_name ?? sc.ctx.seller.legal_name ?? "A seller");
  await sendEmail({
    to: out.email, template: "seller-team-invite",
    subject: `Reminder: you've been invited to join ${storeName} on All About Pawz`,
    variables: toResendVariables({
      inviteeName: out.name || undefined,
      inviteeEmail: out.email,
      storeName,
      roleLabel,
      acceptUrl: `${appUrl}/seller/team/accept?token=${raw}`,
    }),
    html: `<p>Hi${out.name ? ` ${out.name}` : ""},</p><p><strong>${storeName}</strong> invited you to join their seller team as <strong>${roleLabel}</strong>.</p><p><a href="${appUrl}/seller/team/accept?token=${raw}">Accept the invitation</a> — sign in with this email address (${out.email}). This link expires in 7 days and replaces the previous one.</p>`,
  }).catch(() => false);
  return NextResponse.json({ ok: true });
}
