// Adapter registry: (db platform + account metadata) -> adapter instance.
// WordPress has two adapters sharing one db enum; self-hosted accounts are
// recognised by their composite platform_account_id ({siteUrl}#{wpUserId}).
import type { PlatformId } from "./config";
import type { PlatformAdapter } from "./types";
import { facebookAdapter, instagramAdapter, threadsAdapter, whatsappAdapter } from "./adapters/meta";
import { tiktokAdapter } from "./adapters/tiktok";
import { googleBusinessAdapter, youtubeAdapter } from "./adapters/google";
import { xAdapter } from "./adapters/x";
import { linkedinAdapter } from "./adapters/linkedin";
import { redditAdapter } from "./adapters/reddit";
import { pinterestAdapter } from "./adapters/pinterest";
import { wordpressAdapter, wordpressSelfAdapter } from "./adapters/wordpress";
import { blueskyAdapter } from "./adapters/bluesky";
import { discordAdapter, slackAdapter, telegramAdapter } from "./adapters/messaging";
import { shopifyAdapter } from "./adapters/commerce";
import { messagesAdapter, snapchatAdapter } from "./adapters/handoff";

const BY_UI: Record<PlatformId, PlatformAdapter> = {
  facebook: facebookAdapter, instagram: instagramAdapter, threads: threadsAdapter, whatsapp: whatsappAdapter,
  tiktok: tiktokAdapter, youtube: youtubeAdapter, google_business: googleBusinessAdapter,
  x: xAdapter, linkedin: linkedinAdapter, reddit: redditAdapter, pinterest: pinterestAdapter,
  wordpress: wordpressAdapter, wordpress_self: wordpressSelfAdapter, bluesky: blueskyAdapter,
  telegram: telegramAdapter, discord: discordAdapter, slack: slackAdapter,
  shopify: shopifyAdapter, snapchat: snapchatAdapter, messages: messagesAdapter,
};

export function uiPlatformForAccount(account: { platform: string; platform_account_id: string }): PlatformId {
  if (account.platform === "wordpress" && account.platform_account_id.includes("#")) return "wordpress_self";
  return account.platform as PlatformId;
}
export const adapterForUi = (ui: PlatformId) => BY_UI[ui];
export const adapterForAccount = (account: { platform: string; platform_account_id: string }) => BY_UI[uiPlatformForAccount(account)];
