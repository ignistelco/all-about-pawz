import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";
import { createHash, randomBytes } from "crypto";
import { sendEmail } from "@/lib/email";
import { toResendVariables } from "@/lib/email/resend-templates";
import {
  TEAM_ROLES,
  TEAM_MANAGER_ROLES,
  TEAM_ROLE_LABELS,
  isTeamRole,
} from "@/lib/sellers/team";

export const dynamic = "force-dynamic";

// Seller-side team writer (§12.4) — POST/PATCH/DELETE for seller_users,
// scoped to the signed-in seller's OWN rows (seller resolved from the
// session, never from the client).
//
// seller_users real columns (live information_schema, 2026-10-16):
//   id, tenant_id, seller_id, user_id (nullable FK auth.users),
//   email, name, role (default 'owner'), status (default 'active'),
//   created_at, updated_at. No CHECK on role/status, no unique index.
//
// An invite is a REAL pending row: status 'invited', user_id NULL until
// the person's platform sign-in is linked to it. It does NOT file a
// support ticket (that path remains available for other support uses)
// and it does NOT create an auth credential — seller sign-ins are
// platform-provisioned; this row is the team record the portal lists
// and the provisioning step links against.

// Role set = the shared team contract (src/lib/sellers/team.ts): the
// store roles (logistics, sales, marketing, go-live talent, AP,
// receivables) plus the legacy fulfillment/support/catalog and the two
// full-access roles. One list for API, nav, and guards.
const ROLES = TEAM_ROLES;
const PATCH_STATUSES = ["invited", "active", "suspended"] as const;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function ctxError(reason: "unauthenticated" | "no-seller") {
  const err = sellerContextError(reason);
  return NextResponse.json({ error: err.error }, { status: err.status });
}

/** Team management (invite / re-role / suspend / remove / resend) is
 * owner + admin only — a team member in any other role gets a 403. */
function managerDenied(sc: { ctx: { access: { kind: string; role?: string } } }) {
  const a = sc.ctx.access;
  if (a.kind === "owner") return null;
  if (a.kind === "team" && a.role && TEAM_MANAGER_ROLES.includes(a.role)) return null;
  return NextResponse.json(
    { error: "Only the store owner or an admin can manage the team." },
    { status: 403 },
  );
}

/** Mint an invite token: the raw value goes ONLY into the emailed link;
 * the database keeps its SHA-256 hash + a 7-day expiry. */
function mintInviteToken() {
  const raw = randomBytes(32).toString("base64url");
  return {
    raw,
    hash: createHash("sha256").update(raw).digest("hex"),
    expiresAt: new Date(Date.now() + 7 * 24 * 3600_000).toISOString(),
  };
}

async function sendInviteEmail(args: {
  to: string; name: string | null; role: string; storeName: string; rawToken: string;
}) {
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "");
  const link = `${appUrl}/seller/team/accept?token=${args.rawToken}`;
  const roleLabel = isTeamRole(args.role) ? TEAM_ROLE_LABELS[args.role] : args.role;
  await sendEmail({
    to: args.to,
    template: "seller-team-invite",
    subject: `You've been invited to join ${args.storeName} on All About Pawz`,
    variables: toResendVariables({
      inviteeName: args.name || undefined,
      inviteeEmail: args.to,
      storeName: args.storeName,
      roleLabel,
      acceptUrl: link,
    }),
    html: `<p>Hi${args.name ? ` ${args.name}` : ""},</p>
<p><strong>${args.storeName}</strong> has invited you to join their seller team as <strong>${roleLabel}</strong>.</p>
<p><a href="${link}">Accept the invitation</a> — sign in with this email address (${args.to}) and your team access activates. The link expires in 7 days.</p>
<p>If you weren't expecting this invitation, you can ignore this email.</p>`,
  }).catch(() => false);
}

export async function POST(req: NextRequest) {
  try {
    const sc = await sellerContext();
    if (!sc.ok) return ctxError(sc.reason);
    const denied = managerDenied(sc);
    if (denied) return denied;
    const { tenant, sellerId } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const name = typeof body.name === "string" ? body.name.trim() : null;
    const role = typeof body.role === "string" ? body.role.trim() : "fulfillment";
    if (!EMAIL_RE.test(email)) {
      return NextResponse.json({ error: "A valid invite email is required" }, { status: 400 });
    }
    if (!(ROLES as readonly string[]).includes(role)) {
      return NextResponse.json(
        { error: `role must be one of: ${ROLES.join(", ")}` },
        { status: 400 },
      );
    }

    const out = await withPg(async (c) => {
      const dup = await c.query(
        `SELECT id FROM public.seller_users
          WHERE tenant_id = $1 AND seller_id = $2::uuid AND LOWER(email) = LOWER($3)
            AND COALESCE(status, '') <> 'removed'
          LIMIT 1`,
        [tenant, sellerId, email],
      );
      if (dup.rows[0]) return { conflict: true as const };
      const invite = mintInviteToken();
      const invitedBy =
        sc.ctx.access.kind === "team" ? sc.ctx.access.sellerUserId : null;
      const res = await c.query(
        `INSERT INTO public.seller_users (tenant_id, seller_id, user_id, email, name, role, status, invite_token_hash, invite_expires_at, invited_by, last_invite_sent_at)
         VALUES ($1, $2::uuid, NULL, $3, $4, $5, 'invited', $6, $7, $8::uuid, now())
         RETURNING id, email, name, role, status, user_id, created_at, updated_at`,
        [tenant, sellerId, email, name, role, invite.hash, invite.expiresAt, invitedBy],
      );
      const user = res.rows[0];
      await sendInviteEmail({
        to: email,
        name,
        role,
        storeName: String(sc.ctx.seller.display_name ?? sc.ctx.seller.legal_name ?? "A seller"),
        rawToken: invite.raw,
      });
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "team.user_invited",
        entityType: "seller_users",
        entityId: String(user.id),
        afterState: { email, role, status: "invited" },
        ipAddress: requestIp(req),
      });
      return { user };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("conflict" in out) {
      return NextResponse.json(
        { error: "That email is already on this seller team" },
        { status: 409 },
      );
    }
    return NextResponse.json({ ok: true, user: out.user }, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to invite user" },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const sc = await sellerContext();
    if (!sc.ok) return ctxError(sc.reason);
    const denied = managerDenied(sc);
    if (denied) return denied;
    const { tenant, sellerId } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id.trim() : "";
    if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

    const sets: string[] = [];
    const params: unknown[] = [];
    if (typeof body.role === "string") {
      if (!(ROLES as readonly string[]).includes(body.role)) {
        return NextResponse.json(
          { error: `role must be one of: ${ROLES.join(", ")}` },
          { status: 400 },
        );
      }
      params.push(body.role);
      sets.push(`role = $${params.length}`);
    }
    if (typeof body.status === "string") {
      if (!(PATCH_STATUSES as readonly string[]).includes(body.status)) {
        return NextResponse.json(
          { error: `status must be one of: ${PATCH_STATUSES.join(", ")}` },
          { status: 400 },
        );
      }
      params.push(body.status);
      sets.push(`status = $${params.length}`);
    }
    if (typeof body.name === "string") {
      params.push(body.name.trim() || null);
      sets.push(`name = $${params.length}`);
    }
    if (sets.length === 0) {
      return NextResponse.json({ error: "No updatable fields supplied" }, { status: 400 });
    }

    const out = await withPg(async (c) => {
      params.push(id, sellerId, tenant);
      const res = await c.query(
        `UPDATE public.seller_users
            SET ${sets.join(", ")}, updated_at = now()
          WHERE id = $${params.length - 2}::uuid AND seller_id = $${params.length - 1}::uuid
            AND tenant_id = $${params.length}
          RETURNING id, email, name, role, status, user_id, created_at, updated_at`,
        params,
      );
      const user = res.rows[0] || null;
      if (user) {
        await writeSellerAudit(c, {
          tenantId: tenant,
          sellerId,
          actorType: "seller",
          action: "team.user_updated",
          entityType: "seller_users",
          entityId: String(user.id),
          afterState: { role: user.role, status: user.status },
          ipAddress: requestIp(req),
        });
      }
      return { user };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if (!out.user) return NextResponse.json({ error: "Team member not found" }, { status: 404 });
    return NextResponse.json({ ok: true, user: out.user });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to update user" },
      { status: 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const sc = await sellerContext();
    if (!sc.ok) return ctxError(sc.reason);
    const denied = managerDenied(sc);
    if (denied) return denied;
    const { tenant, sellerId } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const id =
      (typeof body.id === "string" && body.id.trim()) ||
      req.nextUrl.searchParams.get("id") ||
      "";
    if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });

    const out = await withPg(async (c) => {
      // Soft removal: the row (and its audit trail) stays, status flips
      // to 'removed' and the team list no longer treats it as a member.
      const res = await c.query(
        `UPDATE public.seller_users
            SET status = 'removed', updated_at = now()
          WHERE id = $1::uuid AND seller_id = $2::uuid AND tenant_id = $3
            AND COALESCE(status, '') <> 'removed'
          RETURNING id, email, role, status`,
        [id, sellerId, tenant],
      );
      const user = res.rows[0] || null;
      if (user) {
        await writeSellerAudit(c, {
          tenantId: tenant,
          sellerId,
          actorType: "seller",
          action: "team.user_removed",
          entityType: "seller_users",
          entityId: String(user.id),
          afterState: { status: "removed" },
          ipAddress: requestIp(req),
        });
      }
      return { user };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if (!out.user) return NextResponse.json({ error: "Team member not found" }, { status: 404 });
    return NextResponse.json({ ok: true, removed: out.user });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to remove user" },
      { status: 500 },
    );
  }
}
