// X (Twitter) adapter — user OAuth 2.0 token (tweet.write + media.write).
//
// Text posts: POST https://api.twitter.com/2/tweets { text }.
// Images: X v2 media upload. The full chunked protocol (INIT / APPEND /
// FINALIZE against upload.twitter.com) is required for video and large
// files; for images the simple path works: fetch the image bytes, base64
// them as `media_data` and POST to /2/media/upload, then reference the
// returned media id in the tweet. Video is rejected in validate() for v1.
import {
  bearer,
  firstMedia,
  httpJson,
  PublishError,
  type AccountContext,
  type PlatformAdapter,
  type PublishInput,
  type PublishResult,
} from "../types";

async function fetchAsBase64(url: string): Promise<{ base64: string }> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new PublishError("media_fetch_failed", `Could not download media for X upload: ${url}`, true);
  }
  if (!res.ok) {
    throw new PublishError("media_fetch_failed", `Media download for X failed with ${res.status}: ${url}`, res.status >= 500);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  return { base64: buf.toString("base64") };
}

export const xAdapter: PlatformAdapter = {
  platform: "x",

  validate(input: PublishInput): string[] {
    const problems: string[] = [];
    if (!input.body.trim() && input.media.length === 0) problems.push("X posts need text or media.");
    if (firstMedia(input, "video")) {
      problems.push("Video upload to X is not supported in v1 (requires the chunked media upload protocol).");
    }
    return problems;
  },

  async publish(input: PublishInput, account: AccountContext): Promise<PublishResult> {
    const headers = { ...bearer(account.accessToken), "Content-Type": "application/json" };
    const payload: Record<string, unknown> = { text: input.body };

    const image = firstMedia(input, "image");
    if (image) {
      const { base64 } = await fetchAsBase64(image.url);
      const upload = await httpJson("https://api.twitter.com/2/media/upload", {
        method: "POST",
        headers,
        body: JSON.stringify({
          media_data: base64,
          media_category: "tweet_image",
          media_type: image.mimeType,
        }),
      });
      // v2 returns { data: { id, id_string } }; the classic shape is
      // { media_id, media_id_string } — accept both.
      const mediaId =
        upload?.data?.id_string ?? upload?.data?.id ?? upload?.media_id_string ?? upload?.media_id;
      if (!mediaId) {
        throw new PublishError("x_media_upload_failed", "X media upload returned no media id.", true);
      }
      payload.media = { media_ids: [String(mediaId)] };
    } else if (firstMedia(input, "video")) {
      throw new PublishError(
        "x_video_unsupported",
        "Video upload to X is not supported in v1 (requires the chunked media upload protocol).",
      );
    }

    const json = await httpJson("https://api.twitter.com/2/tweets", {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    const id = json?.data?.id;
    if (!id) throw new PublishError("x_publish_failed", "X did not return a tweet id.", true);
    return { platformPostId: String(id), url: `https://x.com/i/web/status/${id}` };
  },
};
