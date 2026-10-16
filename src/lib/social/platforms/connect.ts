// Shared "save a connected account" logic for every connect path
// (OAuth callback + credential forms). One row in social_accounts, tokens in
// the vault, one audit event. Reconnecting the same platform account updates
// the existing row (unique org+platform+platform_account_id).
import type { SupabaseClient } from "@supabase/supabase-js";
import { storeTokens } from "./tokens";
import { audit, type SocialActor } from "../host";
import { PLATFORM_CONFIG, type PlatformId } from "./config";
import type { Identity } from "./identity";

export async function saveConnectedAccount(admin: SupabaseClient, actor: SocialActor, args: {
  platform: PlatformId; identity: Identity; accessToken: string; refreshToken?: string | null;
  expiresIn?: number; scopes?: string[]; accessStatus?: string;
}) {
  const cfg = PLATFORM_CONFIG[args.platform];
  const accessToken = args.identity.accessTokenOverride ?? args.accessToken;
  const { data: existing } = await admin.from("social_accounts")
    .select("id").eq("tenant_id", actor.tenantId).eq("seller_id", actor.sellerId).eq("platform", cfg.db).eq("platform_account_id", args.identity.platformAccountId).maybeSingle();
  const row = {
    tenant_id: actor.tenantId, seller_id: actor.sellerId, platform: cfg.db,
    platform_account_id: args.identity.platformAccountId,
    display_name: args.identity.displayName, handle: args.identity.handle ?? null,
    avatar_url: args.identity.avatarUrl ?? null,
    scopes: args.scopes ?? [], status: "connected" as const,
    connected_by: actor.userId, metadata: args.identity.metadata ?? {},
    auth_type: cfg.authType === "oauth2_pkce" ? "oauth2_user" : cfg.authType === "app_password" ? "app_password" : cfg.authType === "site_password" ? "app_password" : cfg.authType === "bot_channel" ? "bot_token" : "oauth2_user",
    access_status: args.accessStatus ?? "approved",
    capability: cfg.capability, expires_at: args.expiresIn ? new Date(Date.now() + args.expiresIn * 1000).toISOString() : null,
    deleted_at: null,
  };
  let accountId: string;
  if (existing?.id) {
    const { error } = await admin.from("social_accounts").update(row).eq("id", existing.id);
    if (error) throw new Error(`account update failed: ${error.message}`);
    accountId = existing.id;
  } else {
    const { data, error } = await admin.from("social_accounts").insert(row).select("id").single();
    if (error) throw new Error(`account insert failed: ${error.message}`);
    accountId = data.id;
  }
  if (accessToken) {
    await storeTokens(admin, {
      socialAccountId: accountId, tenantId: actor.tenantId, accessToken,
      refreshToken: args.refreshToken ?? null,
      expiresAt: row.expires_at,
    });
  }
  await audit({ tenantId: actor.tenantId, sellerId: actor.sellerId, actorId: actor.userId, action: "social_account.connect", resourceType: "social_account", resourceId: accountId, after: { platform: cfg.db } });
  return accountId;
}
