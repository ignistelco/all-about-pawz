// After OAuth exchange: who did the user just connect? One function per
// platform family returning the account identity + non-secret routing
// metadata that publishing needs (page id, blog id, shop domain, …).
import type { PlatformId } from "./config";
import type { TokenSet } from "./oauth";

export interface Identity {
  platformAccountId: string; displayName: string; handle?: string;
  avatarUrl?: string; metadata: Record<string, unknown>;
  accessTokenOverride?: string;   // e.g. Facebook Page token replaces the user token for publishing
  /** When one OAuth grant yields several publishable accounts (Facebook
   * Pages), every entry is saved as its own account — never just the first. */
  additionalAccounts?: Identity[];
}

const get = async (url: string, token: string, headers: Record<string, string> = {}) => {
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}`, accept: "application/json", ...headers } });
  const json: any = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`identity lookup failed (${res.status}) at ${new URL(url).host}: ${json?.error?.message ?? json?.message ?? "unknown"}`);
  return json;
};

export async function fetchIdentity(platform: PlatformId, tokens: TokenSet, opts: { shop?: string } = {}): Promise<Identity> {
  const t = tokens.accessToken;
  switch (platform) {
    case "facebook": {
      const me = await get("https://graph.facebook.com/v21.0/me?fields=id", t).catch(() => ({}));
      const pages = await get("https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token,picture{url}", t);
      const list = pages.data ?? [];
      if (!list.length) throw new Error("This Facebook account manages no Pages. API publishing works with Pages only — create a Page and reconnect.");
      // One account per managed Page (audit defect #4 — the first Page is
      // not special). fb_user_id is stored on every Page account so Meta's
      // data-deletion callback, which sends the USER id, can match them.
      const toIdentity = (p: any): Identity => ({
        platformAccountId: p.id, displayName: p.name, handle: p.name, avatarUrl: p.picture?.data?.url,
        accessTokenOverride: p.access_token,
        metadata: { fb_user_id: me?.id ?? null, page_category: p.category ?? null },
      });
      const [first, ...rest] = list;
      return { ...toIdentity(first), additionalAccounts: rest.map(toIdentity) };
    }
    case "instagram": {
      const me = await get("https://graph.instagram.com/me?fields=id,username,profile_picture_url", t);
      return { platformAccountId: me.id, displayName: me.username, handle: me.username, avatarUrl: me.profile_picture_url, metadata: { platform_user_id: me.id } };
    }
    case "threads": {
      const me = await get("https://graph.threads.net/v1.0/me?fields=id,username,threads_profile_picture_url", t);
      return { platformAccountId: me.id, displayName: me.username, handle: me.username, avatarUrl: me.threads_profile_picture_url, metadata: { platform_user_id: me.id } };
    }
    case "tiktok": {
      const r = await get("https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,username,avatar_url", t);
      const u = r.data?.user ?? {};
      return { platformAccountId: u.open_id, displayName: u.display_name ?? u.username, handle: u.username, avatarUrl: u.avatar_url, metadata: { audited: false } };
    }
    case "youtube": {
      const r = await get("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", t);
      const ch = r.items?.[0];
      if (!ch) throw new Error("No YouTube channel found for this Google account.");
      return { platformAccountId: ch.id, displayName: ch.snippet?.title, handle: ch.snippet?.customUrl, avatarUrl: ch.snippet?.thumbnails?.default?.url, metadata: {} };
    }
    case "google_business": {
      const r = await get("https://mybusinessaccountmanagement.googleapis.com/v1/accounts", t);
      const acc = r.accounts?.[0];
      if (!acc) throw new Error("No Google Business account found.");
      return { platformAccountId: acc.name, displayName: acc.accountName ?? acc.name, metadata: { needsLocation: true } };
    }
    case "x": {
      const r = await get("https://api.twitter.com/2/users/me?user.fields=profile_image_url", t);
      return { platformAccountId: r.data.id, displayName: r.data.name, handle: r.data.username, avatarUrl: r.data.profile_image_url, metadata: {} };
    }
    case "linkedin": {
      const me = await get("https://api.linkedin.com/v2/userinfo", t);
      return { platformAccountId: me.sub, displayName: me.name, handle: me.email, avatarUrl: me.picture, metadata: { authorUrn: `urn:li:person:${me.sub}` } };
    }
    case "reddit": {
      const me = await get("https://oauth.reddit.com/api/v1/me", t, { "user-agent": "web:allaboutpawz-social:v1.0 (by /u/allaboutpawz)" });
      return { platformAccountId: me.id, displayName: me.name, handle: me.name, metadata: {} };
    }
    case "pinterest": {
      const me = await get("https://api.pinterest.com/v5/user_account", t);
      return { platformAccountId: me.id, displayName: me.username, handle: me.username, avatarUrl: me.profile_image, metadata: {} };
    }
    case "wordpress": {
      const blogId = tokens.raw?.blog_id;
      if (!blogId) throw new Error("WordPress.com did not return a blog for this connection. Reconnect and choose a site.");
      const site = await get(`https://public-api.wordpress.com/rest/v1.1/sites/${blogId}`, t);
      return { platformAccountId: String(blogId), displayName: site.name ?? site.URL, handle: site.URL, metadata: { siteUrl: site.URL } };
    }
    case "slack": {
      const team = tokens.raw?.team ?? {};
      return { platformAccountId: team.id ?? "slack", displayName: team.name ?? "Slack workspace", metadata: { teamId: team.id, botUserId: tokens.raw?.bot_user_id } };
    }
    case "shopify": {
      if (!opts.shop || !/^([a-z0-9][a-z0-9-]{0,60})\.myshopify\.com$/.test(opts.shop.trim().toLowerCase())) throw new Error("Invalid shop domain.");
      const shop = await get(`https://${opts.shop}/admin/api/2024-10/shop.json`, t, { "x-shopify-access-token": t });
      return { platformAccountId: opts.shop, displayName: shop.shop?.name ?? opts.shop, handle: opts.shop, metadata: { shopName: shop.shop?.name } };
    }
    default:
      throw new Error(`${platform} does not use OAuth identity lookup.`);
  }
}
