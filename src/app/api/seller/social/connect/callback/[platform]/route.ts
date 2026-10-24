import { NextRequest, NextResponse } from "next/server";
import { sellerActor, createServiceClient } from "@/lib/social/host";
import { PLATFORM_CONFIG, type PlatformId } from "@/lib/social/platforms/config";
import { getOperatorKeys } from "@/lib/social/platforms/operator-keys";
import { exchangeCode, metaLongLived } from "@/lib/social/platforms/oauth";
import { fetchIdentity } from "@/lib/social/platforms/identity";
import { saveConnectedAccount } from "@/lib/social/platforms/connect";

export const dynamic = "force-dynamic";

// GET /api/seller/social/connect/callback/[platform] — completes OAuth:
// single-use state check, code exchange, identity resolution, tokens into
// the vault, account saved for THIS seller only.
export async function GET(req: NextRequest, { params }: { params: Promise<{ platform: string }> }) {
  const { platform } = await params;
  const fail = (msg: string) => NextResponse.redirect(new URL(`/seller/social?error=${encodeURIComponent(msg)}`, req.url));
  const cfg = PLATFORM_CONFIG[platform as PlatformId];
  if (!cfg?.oauth) return fail("This platform does not use OAuth.");
  const sp = req.nextUrl.searchParams;
  if (sp.get("error")) return fail(`${cfg.label} connection was declined: ${sp.get("error_description") ?? sp.get("error")}`);
  const code = sp.get("code");
  const state = sp.get("state");
  if (!code || !state) return fail("Missing code or state from the platform. Please try connecting again.");
  // Affiliate connect shares this callback URL — the platform apps
  // whitelist exactly this path (lib/social/platforms/config
  // callbackUrl), so an affiliate-scoped callback could never be
  // registered. The state row decides the owner: if it lives in
  // affiliate_social_oauth_states, this completion belongs to the
  // affiliate surface and finishes there.
  {
    const { data: affState } = await createServiceClient()
      .from("affiliate_social_oauth_states")
      .select("affiliate_id")
      .eq("state", state)
      .maybeSingle();
    if (affState?.affiliate_id) {
      const backAff = (qs: string) =>
        NextResponse.redirect(new URL(`/affiliate/dashboard?view=social&${qs}`, req.url));
      try {
        const { completeAffiliateSocialConnect } = await import("@/lib/affiliate-social");
        await completeAffiliateSocialConnect(affState.affiliate_id, platform, { code, state });
        return backAff(`connected=${platform}`);
      } catch (e) {
        return backAff("error=" + encodeURIComponent(e instanceof Error ? e.message : "Connection failed."));
      }
    }
  }
  const actor = await sellerActor();
  if (!actor) return fail("Your seller session expired during connect. Sign in and try again.");
  const admin = createServiceClient();
  const { data: stateRow } = await admin.from("social_oauth_states").select("*").eq("state", state).maybeSingle();
  if (!stateRow || stateRow.seller_id !== actor.sellerId || stateRow.tenant_id !== actor.tenantId) return fail("Connection session expired or mismatched. Please try again.");
  await admin.from("social_oauth_states").delete().eq("state", state); // single-use
  if (new Date(stateRow.expires_at) < new Date()) return fail("Connection session expired. Please try again.");
  try {
    const keys = await getOperatorKeys(cfg.id);
    const shop = stateRow.shop ?? req.cookies.get("connect_shop")?.value;
    if (cfg.id === "discord") {
      const guildId = sp.get("guild_id");
      if (!guildId) return fail("Discord did not return a server. Install the bot, then add the channel from the connect form.");
      return NextResponse.redirect(new URL(`/seller/social?discord_guild=${guildId}`, req.url));
    }
    let tokens = await exchangeCode(cfg.id, keys, code, { pkceVerifier: stateRow.pkce_verifier ?? undefined, shop });
    if (cfg.id === "facebook" || cfg.id === "instagram" || cfg.id === "threads") {
      tokens = { ...tokens, ...(await metaLongLived(cfg.id, keys, tokens.accessToken)) };
    }
    const identity = await fetchIdentity(cfg.id, tokens, { shop });
    const accessStatus = cfg.id === "tiktok" || cfg.id === "youtube" ? "private_only_until_approved" : "approved";
    for (const ident of [identity, ...(identity.additionalAccounts ?? [])]) {
      await saveConnectedAccount(admin, actor, {
        platform: cfg.id, identity: ident, accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken ?? null, expiresIn: tokens.expiresIn,
        scopes: cfg.oauth.scopes, accessStatus,
      });
    }
    const res = NextResponse.redirect(new URL(`/seller/social?connected=${cfg.id}`, req.url));
    res.cookies.delete("connect_shop");
    return res;
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Connection failed.");
  }
}
