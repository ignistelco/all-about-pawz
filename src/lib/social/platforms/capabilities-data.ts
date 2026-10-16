// Canonical capability matrix — the single source of truth for what each
// platform can actually do. Seeded into public.platform_capabilities by
// migration 0013 (a unit test keeps seed and this file in sync) and used as
// the runtime fallback when the DB has not been migrated/seeded yet.
export interface CapabilityRow {
  platform: string; text: boolean; image: boolean; video: boolean; carousel: boolean;
  maxChars: number | null; maxVideoSeconds: number | null;
  requiresPublicMediaUrl: boolean; requiresAppReview: boolean; notes: string;
}
export const CAPABILITY_MATRIX: CapabilityRow[] = [
  { platform: "facebook", text: true, image: true, video: true, carousel: true, maxChars: 63206, maxVideoSeconds: null, requiresPublicMediaUrl: false, requiresAppReview: true, notes: "Pages via the Meta app; per-Page accounts." },
  { platform: "instagram", text: false, image: true, video: true, carousel: true, maxChars: 2200, maxVideoSeconds: null, requiresPublicMediaUrl: true, requiresAppReview: true, notes: "Media required; container flow with public media URLs. Business/Creator only." },
  { platform: "threads", text: true, image: true, video: true, carousel: true, maxChars: 500, maxVideoSeconds: null, requiresPublicMediaUrl: true, requiresAppReview: true, notes: "Container flow via the Meta app." },
  { platform: "whatsapp", text: true, image: true, video: true, carousel: false, maxChars: 4096, maxVideoSeconds: null, requiresPublicMediaUrl: false, requiresAppReview: true, notes: "Messaging only: approved templates or the 24h service window. Never a feed." },
  { platform: "tiktok", text: false, image: false, video: true, carousel: false, maxChars: 2200, maxVideoSeconds: 600, requiresPublicMediaUrl: false, requiresAppReview: true, notes: "Video only; private (SELF_ONLY) until the Content Posting audit passes." },
  { platform: "youtube", text: true, image: false, video: true, carousel: false, maxChars: 5000, maxVideoSeconds: null, requiresPublicMediaUrl: false, requiresAppReview: true, notes: "Video uploads; private until scope verification + compliance audit pass." },
  { platform: "google_business", text: true, image: true, video: false, carousel: false, maxChars: 1500, maxVideoSeconds: null, requiresPublicMediaUrl: false, requiresAppReview: true, notes: "Local posts; requires GBP API access approval for the project." },
  { platform: "x", text: true, image: true, video: false, carousel: false, maxChars: 280, maxVideoSeconds: null, requiresPublicMediaUrl: false, requiresAppReview: false, notes: "Video uses the chunked protocol — not in v1 (validation error, never silent)." },
  { platform: "linkedin", text: true, image: true, video: false, carousel: false, maxChars: 3000, maxVideoSeconds: null, requiresPublicMediaUrl: false, requiresAppReview: true, notes: "Personal posts self-serve; Pages need Community Management approval." },
  { platform: "reddit", text: true, image: true, video: false, carousel: false, maxChars: 40000, maxVideoSeconds: null, requiresPublicMediaUrl: false, requiresAppReview: true, notes: "Subreddit required per target." },
  { platform: "pinterest", text: false, image: true, video: false, carousel: false, maxChars: 500, maxVideoSeconds: null, requiresPublicMediaUrl: false, requiresAppReview: true, notes: "Pins require an image and a board. Trial pins are not public." },
  { platform: "wordpress", text: true, image: true, video: false, carousel: false, maxChars: null, maxVideoSeconds: null, requiresPublicMediaUrl: false, requiresAppReview: false, notes: "WordPress.com OAuth or self-hosted app password (same platform row)." },
  { platform: "bluesky", text: true, image: true, video: false, carousel: false, maxChars: 300, maxVideoSeconds: null, requiresPublicMediaUrl: false, requiresAppReview: false, notes: "AT Protocol; app password or OAuth." },
  { platform: "telegram", text: true, image: true, video: true, carousel: false, maxChars: 4096, maxVideoSeconds: null, requiresPublicMediaUrl: false, requiresAppReview: false, notes: "Bot token + chat ID; not user OAuth." },
  { platform: "discord", text: true, image: true, video: false, carousel: false, maxChars: 2000, maxVideoSeconds: null, requiresPublicMediaUrl: false, requiresAppReview: false, notes: "Bot posts to a chosen channel." },
  { platform: "slack", text: true, image: false, video: false, carousel: false, maxChars: 40000, maxVideoSeconds: null, requiresPublicMediaUrl: false, requiresAppReview: false, notes: "Bot posts to a chosen channel ID — never the team ID." },
  { platform: "shopify", text: true, image: false, video: false, carousel: false, maxChars: null, maxVideoSeconds: null, requiresPublicMediaUrl: false, requiresAppReview: false, notes: "Store content (blog articles) via GraphQL Admin — not a social feed." },
  { platform: "snapchat", text: false, image: false, video: false, carousel: false, maxChars: null, maxVideoSeconds: null, requiresPublicMediaUrl: false, requiresAppReview: false, notes: "No server publishing API exists. Creative Kit user handoff only; never mark published." },
  { platform: "messages", text: false, image: false, video: false, carousel: false, maxChars: null, maxVideoSeconds: null, requiresPublicMediaUrl: false, requiresAppReview: false, notes: "No public API. User handoff only." },
];
export const capabilityFor = (platform: string) => CAPABILITY_MATRIX.find((c) => c.platform === platform) ?? null;
