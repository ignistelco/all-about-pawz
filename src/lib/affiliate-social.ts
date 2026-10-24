// ---------------------------------------------------------------------------
// Affiliate social publishing — an affiliate connects THEIR OWN social
// accounts and publishes from the portal (Social Promotion), with the
// accounts listed under Channels and every post recorded.
//
// This reuses the social module's platform layer whole — operator keys
// (social_platform_apps via getOperatorKeys), OAuth helpers, identity
// resolution, the AES-GCM token vault (social_oauth_tokens), and the
// production adapters — against affiliate-scoped tables (migration
// 20261171), because the module's own tables key to public.sellers and
// an affiliate is not a seller. Access runs through the service client
// with explicit affiliate_id scoping on every query (the pg house rule:
// sellers/affiliates are resolved server-side, ids are never trusted
// from the client).
//
// Publishing is immediate and synchronous through the adapter — the
// honest v1: the post row records 'publishing' before the call and its
// outcome after (published / failed / unknown for ambiguous platform
// failures, which are never auto-retried — a blind retry can
// double-post, the same rule the seller engine follows).
// ---------------------------------------------------------------------------

import { pgQueryStrict } from "@/lib/pg";
import { TENANT_ID } from "@/lib/crm/enterprise";
import { createServiceClient } from "@/lib/social/host";
import { PLATFORM_CONFIG, type PlatformId } from "@/lib/social/platforms/config";
import {
  getOperatorKeys,
  platformConfigured,
} from "@/lib/social/platforms/operator-keys";
import {
  buildAuthorizeUrl,
  exchangeCode,
  metaLongLived,
  newPkceVerifier,
  newState,
} from "@/lib/social/platforms/oauth";
import { fetchIdentity, type Identity } from "@/lib/social/platforms/identity";
import { readTokens, storeTokens } from "@/lib/social/platforms/tokens";
import { adapterForUi } from "@/lib/social/platforms/registry";
import { PublishError, type PublishInput } from "@/lib/social/platforms/types";

export class AffiliateSocialError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface AffiliateSocialPlatform {
  id: string;
  label: string;
  configured: boolean;
  connectable: boolean;
}

export interface AffiliateSocialAccount {
  id: string;
  platform: string;
  label: string;
  platform_account_id: string;
  display_name: string | null;
  handle: string | null;
  avatar_url: string | null;
  status: string;
  access_status: string;
  created_at: string;
}

export interface AffiliateSocialPost {
  id: string;
  account_id: string;
  platform: string;
  body: string;
  link_url: string | null;
  media_url: string | null;
  status: string;
  platform_post_id: string | null;
  platform_url: string | null;
  error: string | null;
  created_at: string;
  published_at: string | null;
}

const ACTIVE_PROFILE_STATUSES = ["active", "approved"];

async function requireActiveAffiliate(affiliateId: string): Promise<{ tenant_id: string }> {
  const rows = await pgQueryStrict<{ tenant_id: string; status: string }>(
    `SELECT tenant_id, status FROM public.affiliate_profiles WHERE id = $1 LIMIT 1`,
    [affiliateId],
  );
  const profile = rows[0];
  if (!profile) throw new AffiliateSocialError("NOT_FOUND", "Affiliate not found");
  if (!ACTIVE_PROFILE_STATUSES.includes(profile.status)) {
    throw new AffiliateSocialError(
      "NOT_ACTIVE",
      "Social publishing unlocks when your application is approved",
    );
  }
  return { tenant_id: profile.tenant_id };
}

function labelFor(dbPlatform: string): string {
  const cfg = Object.values(PLATFORM_CONFIG).find((c) => c.db === dbPlatform);
  return cfg?.label ?? dbPlatform;
}

/** Platforms an affiliate may connect: OAuth-capable configs, each
 *  flagged with whether the operator has configured its keys. */
export async function listAffiliateSocialPlatforms(): Promise<AffiliateSocialPlatform[]> {
  const out: AffiliateSocialPlatform[] = [];
  for (const cfg of Object.values(PLATFORM_CONFIG)) {
    if (!cfg.oauth) continue;
    const keys = await getOperatorKeys(cfg.id).catch(() => ({}) as Record<string, string>);
    out.push({
      id: cfg.id,
      label: cfg.label,
      configured: platformConfigured(cfg.id, keys),
      connectable: cfg.capability === "server_publish" || cfg.capability === "messaging",
    });
  }
  return out;
}

export async function listAffiliateSocialAccounts(
  affiliateId: string,
): Promise<AffiliateSocialAccount[]> {
  const rows = await pgQueryStrict<Omit<AffiliateSocialAccount, "label">>(
    `SELECT id, platform, platform_account_id, display_name, handle, avatar_url,
            status, access_status, created_at
       FROM public.affiliate_social_accounts
      WHERE affiliate_id = $1
      ORDER BY created_at DESC`,
    [affiliateId],
  );
  return rows.map((r) => ({ ...r, label: labelFor(r.platform) }));
}

export async function listAffiliateSocialPosts(
  affiliateId: string,
  limit = 25,
): Promise<AffiliateSocialPost[]> {
  return pgQueryStrict<AffiliateSocialPost>(
    `SELECT p.id, p.account_id, a.platform, p.body, p.link_url, p.media_url,
            p.status, p.platform_post_id, p.platform_url, p.error,
            p.created_at, p.published_at
       FROM public.affiliate_social_posts p
       JOIN public.affiliate_social_accounts a ON a.id = p.account_id
      WHERE p.affiliate_id = $1
      ORDER BY p.created_at DESC
      LIMIT $2`,
    [affiliateId, limit],
  );
}

/** Begin OAuth: mint a single-use affiliate state and return the
 *  platform authorize URL (the caller redirects the browser to it). */
export async function startAffiliateSocialConnect(
  affiliateId: string,
  platformId: string,
  opts: { shop?: string; origin: string },
): Promise<string> {
  const cfg = PLATFORM_CONFIG[platformId as PlatformId];
  if (!cfg) throw new AffiliateSocialError("UNKNOWN_PLATFORM", "Unknown platform.");
  if (!cfg.oauth) {
    throw new AffiliateSocialError(
      "NOT_OAUTH",
      `${cfg.label} does not connect with OAuth.`,
    );
  }
  await requireActiveAffiliate(affiliateId);
  const keys = await getOperatorKeys(cfg.id);
  if (!platformConfigured(cfg.id, keys)) {
    throw new AffiliateSocialError(
      "NOT_CONFIGURED",
      `${cfg.label} is not configured yet — the platform keys have not been added.`,
    );
  }
  const state = newState();
  const verifier = cfg.oauth.pkce ? newPkceVerifier() : null;
  const admin = createServiceClient();
  const { error } = await admin.from("affiliate_social_oauth_states").insert({
    state,
    tenant_id: TENANT_ID(),
    affiliate_id: affiliateId,
    platform: cfg.db,
    pkce_verifier: verifier,
    shop: opts.shop ?? null,
    expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
  });
  if (error) {
    throw new AffiliateSocialError(
      "START_FAILED",
      "Could not start the connection. Try again.",
    );
  }
  return buildAuthorizeUrl(cfg.id, keys, state, {
    pkceVerifier: verifier ?? undefined,
    shop: opts.shop ?? undefined,
  });
}

/** Complete OAuth: verify + consume the state, exchange the code,
 *  resolve the identity, vault the tokens, save the account(s). */
export async function completeAffiliateSocialConnect(
  affiliateId: string,
  platformId: string,
  args: { code: string; state: string },
): Promise<{ accounts: number }> {
  const cfg = PLATFORM_CONFIG[platformId as PlatformId];
  if (!cfg?.oauth) {
    throw new AffiliateSocialError("NOT_OAUTH", "This platform does not use OAuth.");
  }
  const admin = createServiceClient();
  const { data: stateRow } = await admin
    .from("affiliate_social_oauth_states")
    .select("*")
    .eq("state", args.state)
    .maybeSingle();
  if (
    !stateRow ||
    stateRow.affiliate_id !== affiliateId ||
    stateRow.platform !== cfg.db
  ) {
    throw new AffiliateSocialError(
      "STATE_MISMATCH",
      "Connection session expired or mismatched. Please try again.",
    );
  }
  await admin.from("affiliate_social_oauth_states").delete().eq("state", args.state);
  if (new Date(stateRow.expires_at) < new Date()) {
    throw new AffiliateSocialError(
      "STATE_EXPIRED",
      "Connection session expired. Please try again.",
    );
  }
  const keys = await getOperatorKeys(cfg.id);
  let tokens = await exchangeCode(cfg.id, keys, args.code, {
    pkceVerifier: stateRow.pkce_verifier ?? undefined,
    shop: stateRow.shop ?? undefined,
  });
  if (cfg.id === "facebook" || cfg.id === "instagram" || cfg.id === "threads") {
    tokens = { ...tokens, ...(await metaLongLived(cfg.id, keys, tokens.accessToken)) };
  }
  const identity = await fetchIdentity(cfg.id, tokens, { shop: stateRow.shop ?? undefined });
  const accessStatus =
    cfg.id === "tiktok" || cfg.id === "youtube"
      ? "private_only_until_approved"
      : "approved";
  let saved = 0;
  for (const ident of [identity, ...(identity.additionalAccounts ?? [])]) {
    await saveAffiliateSocialAccount(admin, affiliateId, {
      platform: cfg.id,
      identity: ident,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken ?? null,
      expiresIn: tokens.expiresIn,
      scopes: cfg.oauth.scopes,
      accessStatus,
    });
    saved += 1;
  }
  return { accounts: saved };
}

async function saveAffiliateSocialAccount(
  admin: ReturnType<typeof createServiceClient>,
  affiliateId: string,
  args: {
    platform: PlatformId;
    identity: Identity;
    accessToken: string;
    refreshToken?: string | null;
    expiresIn?: number;
    scopes?: string[];
    accessStatus?: string;
  },
): Promise<string> {
  const cfg = PLATFORM_CONFIG[args.platform];
  const tenantId = TENANT_ID();
  const accessToken = args.identity.accessTokenOverride ?? args.accessToken;
  const expiresAt = args.expiresIn
    ? new Date(Date.now() + args.expiresIn * 1000).toISOString()
    : null;
  const { data: existing } = await admin
    .from("affiliate_social_accounts")
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("affiliate_id", affiliateId)
    .eq("platform", cfg.db)
    .eq("platform_account_id", args.identity.platformAccountId)
    .maybeSingle();
  const row = {
    tenant_id: tenantId,
    affiliate_id: affiliateId,
    platform: cfg.db,
    platform_account_id: args.identity.platformAccountId,
    display_name: args.identity.displayName,
    handle: args.identity.handle ?? null,
    avatar_url: args.identity.avatarUrl ?? null,
    status: "connected",
    access_status: args.accessStatus ?? "approved",
    scopes: args.scopes ?? [],
    metadata: args.identity.metadata ?? {},
    expires_at: expiresAt,
    updated_at: new Date().toISOString(),
  };
  let accountId: string;
  if (existing?.id) {
    const { error } = await admin
      .from("affiliate_social_accounts")
      .update(row)
      .eq("id", existing.id);
    if (error) throw new Error(`account update failed: ${error.message}`);
    accountId = existing.id;
  } else {
    const { data, error } = await admin
      .from("affiliate_social_accounts")
      .insert(row)
      .select("id")
      .single();
    if (error) throw new Error(`account insert failed: ${error.message}`);
    accountId = data.id;
  }
  if (accessToken) {
    await storeTokens(admin, {
      socialAccountId: accountId,
      tenantId,
      accessToken,
      refreshToken: args.refreshToken ?? null,
      expiresAt,
    });
  }
  return accountId;
}

export async function disconnectAffiliateSocialAccount(
  affiliateId: string,
  accountId: string,
): Promise<void> {
  const rows = await pgQueryStrict<{ id: string }>(
    `SELECT id FROM public.affiliate_social_accounts WHERE id = $1 AND affiliate_id = $2 LIMIT 1`,
    [accountId, affiliateId],
  );
  if (!rows.length) throw new AffiliateSocialError("NOT_FOUND", "Account not found");
  const admin = createServiceClient();
  await admin.from("affiliate_social_accounts").delete().eq("id", accountId);
  const { deleteTokens } = await import("@/lib/social/platforms/tokens");
  await deleteTokens(admin, accountId).catch(() => {});
}

/** Publish now, synchronously through the platform adapter. The post
 *  row is written first ('publishing') and updated with the outcome —
 *  an ambiguous platform failure lands 'unknown', never auto-retried. */
export async function publishAffiliateSocialPost(
  affiliateId: string,
  args: {
    accountId: string;
    body: string;
    linkUrl?: string | null;
    mediaUrl?: string | null;
    mediaMime?: string | null;
  },
): Promise<AffiliateSocialPost> {
  await requireActiveAffiliate(affiliateId);
  const body = String(args.body || "").trim();
  if (!body) throw new AffiliateSocialError("EMPTY_BODY", "Write something to post first.");
  const accounts = await pgQueryStrict<{
    id: string;
    tenant_id: string;
    platform: string;
    platform_account_id: string;
    handle: string | null;
    metadata: Record<string, unknown>;
    access_status: string;
  }>(
    `SELECT id, tenant_id, platform, platform_account_id, handle, metadata, access_status
       FROM public.affiliate_social_accounts
      WHERE id = $1 AND affiliate_id = $2 AND status = 'connected'
      LIMIT 1`,
    [args.accountId, affiliateId],
  );
  const account = accounts[0];
  if (!account) {
    throw new AffiliateSocialError("NOT_FOUND", "Connected account not found");
  }
  const cfg = Object.values(PLATFORM_CONFIG).find((c) => c.db === account.platform);
  if (cfg && body.length > cfg.maxChars) {
    throw new AffiliateSocialError(
      "TOO_LONG",
      `${cfg.label} allows ${cfg.maxChars} characters — this post is ${body.length}.`,
    );
  }
  const idempotencyKey = `aff-${affiliateId}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const inserted = await pgQueryStrict<{ id: string }>(
    `INSERT INTO public.affiliate_social_posts
       (tenant_id, affiliate_id, account_id, body, link_url, media_url, media_mime, status, idempotency_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'publishing', $8)
     RETURNING id`,
    [
      account.tenant_id,
      affiliateId,
      account.id,
      body,
      args.linkUrl ?? null,
      args.mediaUrl ?? null,
      args.mediaMime ?? null,
      idempotencyKey,
    ],
  );
  const postId = inserted[0].id;
  const finish = async (
    status: string,
    patch: { platformPostId?: string; url?: string; error?: string },
  ): Promise<AffiliateSocialPost> => {
    await pgQueryStrict(
      `UPDATE public.affiliate_social_posts
          SET status = $1, platform_post_id = $2, platform_url = $3, error = $4,
              published_at = CASE WHEN $1 = 'published' THEN now() ELSE published_at END
        WHERE id = $5`,
      [status, patch.platformPostId ?? null, patch.url ?? null, patch.error ?? null, postId],
    );
    const rows = await listAffiliateSocialPosts(affiliateId, 1);
    return rows[0];
  };

  const admin = createServiceClient();
  let tokens: { accessToken: string; refreshToken: string | null };
  try {
    tokens = await readTokens(admin, account.id);
  } catch (e) {
    return finish("failed", {
      error: e instanceof Error ? e.message : "Credentials unavailable — reconnect the account.",
    });
  }
  const keys = await getOperatorKeys(
    (cfg?.id ?? account.platform) as PlatformId,
  ).catch(() => ({}) as Record<string, string>);
  const adapter = adapterForUi((cfg?.id ?? account.platform) as PlatformId);
  const input: PublishInput = {
    body,
    linkUrl: args.linkUrl ?? null,
    media: args.mediaUrl
      ? [{ url: args.mediaUrl, mimeType: args.mediaMime ?? "image/jpeg" }]
      : [],
    idempotencyKey,
  };
  try {
    const result = await adapter.publish(input, {
      platformAccountId: account.platform_account_id,
      handle: account.handle,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      metadata: account.metadata ?? {},
      operator: keys,
    });
    return finish("published", { platformPostId: result.platformPostId, url: result.url });
  } catch (e) {
    if (e instanceof PublishError) {
      return finish(e.ambiguous ? "unknown" : "failed", { error: e.message });
    }
    return finish("failed", {
      error: e instanceof Error ? e.message : "Publishing failed.",
    });
  }
}
