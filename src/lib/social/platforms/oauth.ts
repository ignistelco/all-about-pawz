// Generic OAuth 2.0 machinery driven by PLATFORM_CONFIG. Per-platform quirks
// live in config (PKCE, basic-vs-body token auth, extra params); identity and
// publishing live in identity.ts / adapters.
import { createHash, randomBytes } from "crypto";
import { callbackUrl, PLATFORM_CONFIG, type PlatformId } from "./config";
import { PublishError } from "./types";

export const newState = () => randomBytes(24).toString("base64url");
export const newPkceVerifier = () => randomBytes(32).toString("base64url");
export const pkceChallenge = (v: string) => createHash("sha256").update(v).digest("base64url");

export function buildAuthorizeUrl(
  platform: PlatformId,
  keys: Record<string, string>,
  state: string,
  opts: { pkceVerifier?: string; shop?: string } = {},
): string {
  const cfg = PLATFORM_CONFIG[platform];
  if (!cfg.oauth) throw new PublishError("no_oauth", `${cfg.label} does not use OAuth connect.`);
  if (platform === "shopify") {
    if (!opts.shop || !isValidShopDomain(opts.shop)) throw new PublishError("shop_invalid", "Enter a valid shop domain (your-shop.myshopify.com).");
    const u = new URL(`https://${opts.shop}/admin/oauth/authorize`);
    u.searchParams.set("client_id", keys.clientId ?? "");
    u.searchParams.set("scope", cfg.oauth.scopes.join(","));
    u.searchParams.set("redirect_uri", callbackUrl(platform));
    u.searchParams.set("state", state);
    return u.toString();
  }
  const u = new URL(cfg.oauth.authorizeUrl);
  u.searchParams.set("client_id", keys.clientId ?? "");
  u.searchParams.set("redirect_uri", callbackUrl(platform));
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", cfg.oauth.scopes.join(platform === "linkedin" || platform === "wordpress" ? " " : " "));
  u.searchParams.set("state", state);
  for (const [k, v] of Object.entries(cfg.oauth.extraAuthorizeParams ?? {})) u.searchParams.set(k, v);
  if (cfg.oauth.pkce && opts.pkceVerifier) {
    u.searchParams.set("code_challenge", pkceChallenge(opts.pkceVerifier));
    u.searchParams.set("code_challenge_method", "S256");
  }
  if (platform === "discord") {
    // Bot install flow: response is a guild selection, bot joins the server.
    u.searchParams.set("permissions", "68608"); // ViewChannel + SendMessages + EmbedLinks + AttachFiles (approx set)
    u.searchParams.set("scope", "bot applications.commands");
  }
  return u.toString();
}

export interface TokenSet { accessToken: string; refreshToken?: string; expiresIn?: number; scope?: string; raw: any }

/** A shop domain is exactly one label under myshopify.com — no hosts,
 * paths, ports, userinfo or lookalikes. */
export function isValidShopDomain(shop: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/.test(shop.trim().toLowerCase());
}

export async function exchangeCode(
  platform: PlatformId,
  keys: Record<string, string>,
  code: string,
  opts: { pkceVerifier?: string; shop?: string } = {},
): Promise<TokenSet> {
  const cfg = PLATFORM_CONFIG[platform];
  if (!cfg.oauth) throw new PublishError("no_oauth", `${cfg.label} does not use OAuth connect.`);
  // C2 (security review): the token URL is built from the shop value and the
  // request carries our client_secret — an unvalidated shop is a secret
  // exfiltration path. Only *.myshopify.com hosts are ever acceptable.
  if (platform === "shopify" && !isValidShopDomain(opts.shop ?? "")) {
    throw new PublishError("shop_invalid", "Invalid shop domain — refusing token exchange.");
  }
  const tokenUrl = platform === "shopify" ? `https://${opts.shop}/admin/oauth/access_token` : cfg.oauth.tokenUrl;
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: callbackUrl(platform),
  });
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded", accept: "application/json" };
  if (cfg.oauth.tokenAuth === "basic") {
    headers.authorization = "Basic " + Buffer.from(`${keys.clientId}:${keys.clientSecret}`).toString("base64");
  } else {
    body.set("client_id", keys.clientId ?? "");
    if (keys.clientSecret) body.set("client_secret", keys.clientSecret);
  }
  if (cfg.oauth.pkce && opts.pkceVerifier) body.set("code_verifier", opts.pkceVerifier);
  if (platform === "instagram" || platform === "threads") {
    // Meta's Instagram/Threads token endpoints expect form fields incl. grant_type=authorization_code (already set)
  }
  if (platform === "reddit") headers["user-agent"] = "web:allaboutpawz-social:v1.0 (by /u/allaboutpawz)";
  const res = await fetch(tokenUrl, { method: "POST", headers, body });
  const json: any = await res.json().catch(() => null);
  if (!res.ok || !json?.access_token) {
    throw new PublishError("oauth_exchange_failed", `${cfg.label} token exchange failed (${res.status}): ${json?.error_description ?? json?.error?.message ?? json?.error ?? "unknown"}`);
  }
  if (platform === "slack") {
    // Slack returns bot token nested: {ok, access_token (bot), team, authed_user}
    return { accessToken: json.access_token, raw: json, scope: json.scope };
  }
  return { accessToken: json.access_token, refreshToken: json.refresh_token, expiresIn: json.expires_in, scope: json.scope, raw: json };
}

export async function refreshAccessToken(platform: PlatformId, keys: Record<string, string>, refreshToken: string): Promise<TokenSet> {
  const cfg = PLATFORM_CONFIG[platform];
  if (!cfg.oauth) throw new PublishError("no_oauth", `${cfg.label} has no OAuth refresh.`);
  const body = new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken });
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded", accept: "application/json" };
  if (cfg.oauth.tokenAuth === "basic") headers.authorization = "Basic " + Buffer.from(`${keys.clientId}:${keys.clientSecret}`).toString("base64");
  else { body.set("client_id", keys.clientId ?? ""); if (keys.clientSecret) body.set("client_secret", keys.clientSecret); }
  // Meta long-lived exchange is a different grant; handled by the caller when platform is Meta-family.
  const res = await fetch(cfg.oauth.tokenUrl, { method: "POST", headers, body });
  const json: any = await res.json().catch(() => null);
  if (!res.ok || !json?.access_token) throw new PublishError("oauth_refresh_failed", `${cfg.label} token refresh failed (${res.status}).`);
  return { accessToken: json.access_token, refreshToken: json.refresh_token ?? refreshToken, expiresIn: json.expires_in, scope: json.scope, raw: json };
}

/** Meta-family: swap a short-lived token for a 60-day long-lived token. */
export async function metaLongLived(platform: PlatformId, keys: Record<string, string>, shortToken: string): Promise<TokenSet> {
  const hosts: Partial<Record<PlatformId, string>> = {
    facebook: "https://graph.facebook.com/v21.0/oauth/access_token",
    instagram: "https://graph.instagram.com/access_token",
    threads: "https://graph.threads.net/access_token",
  };
  const url = hosts[platform];
  if (!url) return { accessToken: shortToken, raw: null };
  const u = new URL(url);
  u.searchParams.set("grant_type", platform === "facebook" ? "fb_exchange_token" : "ig_exchange_token");
  if (platform === "threads") u.searchParams.set("grant_type", "th_exchange_token");
  u.searchParams.set("client_id", keys.clientId ?? "");
  u.searchParams.set("client_secret", keys.clientSecret ?? "");
  if (platform === "facebook") u.searchParams.set("fb_exchange_token", shortToken); else u.searchParams.set("access_token", shortToken);
  const res = await fetch(u);
  const json: any = await res.json().catch(() => null);
  if (!res.ok || !json?.access_token) return { accessToken: shortToken, raw: json }; // fall back to short token rather than failing the connect
  return { accessToken: json.access_token, expiresIn: json.expires_in, raw: json };
}
