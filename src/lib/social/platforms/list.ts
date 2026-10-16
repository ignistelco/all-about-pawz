export const PLATFORMS = [
  "YouTube","Telegram","WordPress","TikTok","Reddit","WhatsApp","Facebook","LinkedIn",
  "Threads","Bluesky","Instagram","Messages","Google Business","Snapchat","Slack","X",
  "Shopify","Pinterest","Discord",
] as const;
export type PlatformName = (typeof PLATFORMS)[number];
