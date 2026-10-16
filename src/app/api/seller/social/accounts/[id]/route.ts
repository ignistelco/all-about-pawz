import { NextRequest, NextResponse } from "next/server";
import { sellerActor, createServiceClient, audit } from "@/lib/social/host";
import { deleteTokens, readTokens } from "@/lib/social/platforms/tokens";
import { sellerSectionGuard } from "@/lib/sellers/api-context";

export const dynamic = "force-dynamic";

// /api/seller/social/accounts/[id] — disconnect + per-account defaults.
// Scoped to the signed-in seller's own accounts; anything else is a 404.
async function ownAccount(id: string) {
  const actor = await sellerActor();
  if (!actor) return { error: NextResponse.json({ error: "Not authenticated as a seller" }, { status: 401 }) };
  const admin = createServiceClient();
  const { data: acc } = await admin.from("social_accounts").select("id, platform, metadata")
    .eq("id", id).eq("tenant_id", actor.tenantId).eq("seller_id", actor.sellerId).is("deleted_at", null).maybeSingle();
  if (!acc) return { error: NextResponse.json({ error: "Account not found" }, { status: 404 }) };
  return { actor, admin, acc };
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  const { id } = await params;
  const got = await ownAccount(id);
  if ("error" in got) return got.error;
  const { actor, admin, acc } = got;
  try {
    if (acc.platform === "youtube" || acc.platform === "google_business") {
      const t = await readTokens(admin, id);
      await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: t.accessToken }) });
    }
  } catch { /* best-effort revocation; disconnect must not be blocked */ }
  await deleteTokens(admin, id);
  await admin.from("social_accounts").update({ status: "revoked", deleted_at: new Date().toISOString() }).eq("id", id);
  await audit({ tenantId: actor.tenantId, sellerId: actor.sellerId, actorId: actor.userId, action: "social_account.disconnect", resourceType: "social_account", resourceId: id, after: { platform: acc.platform } });
  return NextResponse.json({ ok: true });
}

const ALLOWED_KEYS = ["defaultSubreddit", "defaultBoardId", "locationName", "defaultChannel", "defaultTemplate", "blogId"];
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  const { id } = await params;
  const got = await ownAccount(id);
  if ("error" in got) return got.error;
  const { admin, acc } = got;
  const body = await req.json().catch(() => null) as { key?: string; value?: string } | null;
  if (!body?.key || !ALLOWED_KEYS.includes(body.key)) return NextResponse.json({ error: "Unknown setting" }, { status: 400 });
  const { error } = await admin.from("social_accounts").update({ metadata: { ...(acc.metadata as object), [body.key]: (body.value ?? "").trim() } }).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
