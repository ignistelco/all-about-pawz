// TikTok adapter — Content Posting API (Direct Post via PULL_FROM_URL).
// Reality encoded here (see config.ts tiktok keysHelp):
//  * Unaudited apps can only post SELF_ONLY, to accounts that are themselves
//    private. We therefore force SELF_ONLY unless account.metadata.audited
//    is exactly true, whatever was requested.
//  * video/init is NOT idempotent-safe to auto-retry: a blind retry can
//    create duplicate posts. httpJson never retries, and neither do we —
//    the caller's job layer decides, using the idempotency key.
//  * Publishing is async: init returns a publish_id, TikTok processes the
//    pull + transcode afterwards.
import {
  httpJson, bearer, firstMedia, PublishError,
  type PlatformAdapter, type PublishInput,
} from "../types";

const API = "https://open.tiktokapis.com/v2";
const str = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 ? v : undefined);

/** Photo post URLs supplied out-of-band (there is no TikTok text post). */
function photoUrls(input: PublishInput): string[] {
  const raw = input.platformSpecific?.photoUrls ?? input.platformSpecific?.images;
  return Array.isArray(raw) ? raw.filter((u): u is string => typeof u === "string" && u.length > 0) : [];
}

export const tiktokAdapter: PlatformAdapter = {
  platform: "tiktok",
  validate(input) {
    const problems: string[] = [];
    if (!firstMedia(input, "video") && photoUrls(input).length === 0)
      problems.push("TikTok requires a video (or photo URLs in platformSpecific.photoUrls) — text-only posts cannot be published.");
    return problems;
  },
  async publish(input, account) {
    const token = account.accessToken;
    const headers = { ...bearer(token), "Content-Type": "application/json" };
    const audited = account.metadata.audited === true;

    // 1) Ask TikTok what this creator may do right now (privacy options,
    //    interaction disables). Endpoint shape per build spec: GET with the
    //    creator's bearer token. (TikTok's public docs also describe a POST
    //    variant of creator_info/query — verify against the live app during
    //    the Content Posting API audit; the response fields used are the same.)
    const info = await httpJson(`${API}/post/publish/creator_info/query/`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({}) });
    const creator = info?.data ?? {};
    const options: string[] = Array.isArray(creator.privacy_level_options) ? creator.privacy_level_options : [];

    // 2) Resolve the privacy level. Unaudited -> SELF_ONLY, always.
    let privacy = str(input.platformSpecific?.privacyLevel) ?? (audited ? "PUBLIC_TO_EVERYONE" : "SELF_ONLY");
    if (!audited) privacy = "SELF_ONLY";
    if (options.length > 0 && !options.includes(privacy))
      privacy = options.includes("SELF_ONLY") ? "SELF_ONLY" : options[0];

    const title = (input.title ?? input.body).slice(0, 2200);
    const video = firstMedia(input, "video");
    const photos = photoUrls(input);

    // 3a) Photo flow (only when explicit photo URLs were supplied).
    if (!video && photos.length > 0) {
      const res = await httpJson(`${API}/post/publish/content/init/`, {
        method: "POST", headers,
        body: JSON.stringify({
          media_type: "PHOTO",
          post_mode: "DIRECT_POST",
          post_info: {
            title,
            description: input.body,
            privacy_level: privacy,
            disable_comment: creator.comment_disabled === true,
          },
          source_info: { source: "PULL_FROM_URL", photo_cover_index: 0, photo_images: photos },
        }),
      });
      const publishId = res?.data?.publish_id;
      if (!publishId) throw new PublishError("tiktok_no_publish_id", "TikTok photo init returned no publish_id.");
      return {
        platformPostId: String(publishId),
        note: `TikTok is processing the photo post asynchronously (publish_id ${publishId}). Privacy: ${privacy}${audited ? "" : " — app is unaudited, so the post is private (SELF_ONLY) until the Content Posting API audit passes"}.`,
      };
    }

    // 3b) Video flow — the normal path.
    if (!video)
      throw new PublishError("tiktok_requires_video", "TikTok requires a video (or photo URLs in platformSpecific.photoUrls); text/photo posts without hosted URLs cannot be published.");

    const res = await httpJson(`${API}/post/publish/video/init/`, {
      method: "POST", headers,
      body: JSON.stringify({
        post_info: {
          title,
          privacy_level: privacy,
          disable_comment: creator.comment_disabled === true,
          disable_duet: creator.duet_disabled === true,
          disable_stitch: creator.stitch_disabled === true,
        },
        source_info: { source: "PULL_FROM_URL", video_url: video.url },
      }),
    });
    const publishId = res?.data?.publish_id;
    if (!publishId) throw new PublishError("tiktok_no_publish_id", "TikTok video init returned no publish_id.");
    return {
      platformPostId: String(publishId),
      note: `TikTok accepted the video and is processing it asynchronously (publish_id ${publishId}); it is not live yet. Privacy: ${privacy}${audited ? "" : " — app is unaudited, so the post is private (SELF_ONLY) until the Content Posting API audit passes"}.`,
    };
  },
};
