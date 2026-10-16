// Google adapters: YouTube (Data API v3) and Google Business Profile.
// Both use the user's Google OAuth access token (business.manage /
// youtube.upload scopes — see config.ts). Tokens never logged.
import {
  httpJson, bearer, firstMedia, PublishError,
  type PlatformAdapter,
} from "../types";

const str = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 ? v : undefined);

/** fetch with a timeout that returns the raw Response (headers matter here). */
async function rawFetch(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try { return await fetch(url, { ...init, signal: ctrl.signal }); }
  finally { clearTimeout(t); }
}

async function throwHttp(res: Response, url: string): Promise<never> {
  const text = await res.text().catch(() => "");
  let msg = text.slice(0, 300);
  try {
    const j = JSON.parse(text) as { error?: { message?: string } };
    if (j?.error?.message) msg = j.error.message;
  } catch { /* keep raw text */ }
  throw new PublishError(`http_${res.status}`, `${url.split("?")[0]} -> ${res.status}: ${msg}`, res.status === 429 || res.status >= 500);
}

// ----------------------------------------------------------------- YouTube
// Resumable upload protocol:
//  1. POST a session (metadata JSON) -> 200 + Location: <upload url>
//  2. PUT the media bytes to that URL -> 200/201 + video resource JSON
// httpJson cannot be used for step 1 because it does not expose headers.
// Uploads lock to private until the Google project passes verification,
// so privacy defaults to 'private' unless metadata.verified === true
// (an explicit platformSpecific.privacyStatus always wins).
export const youtubeAdapter: PlatformAdapter = {
  platform: "youtube",
  validate(input) {
    const problems: string[] = [];
    if (!firstMedia(input, "video")) problems.push("YouTube requires a video file — text/image posts cannot be published.");
    if (!input.title?.trim() && !input.body.trim()) problems.push("YouTube requires a title (or body text to derive one from).");
    return problems;
  },
  async publish(input, account) {
    const video = firstMedia(input, "video");
    if (!video) throw new PublishError("youtube_requires_video", "YouTube requires a video file — text/image posts cannot be published.");
    const token = account.accessToken;
    const privacyStatus =
      str(input.platformSpecific?.privacyStatus) ?? (account.metadata.verified === true ? "public" : "private");

    // Fetch the media bytes first: the session request wants the exact
    // upload size, and the PUT needs a body we can send exactly once.
    const mediaRes = await rawFetch(video.url, {}, 120_000);
    if (!mediaRes.ok) await throwHttp(mediaRes, video.url);
    const bytes = await mediaRes.arrayBuffer();

    // Step 1 — initiate the resumable session.
    const initUrl = "https://upload.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status";
    const initRes = await rawFetch(initUrl, {
      method: "POST",
      headers: {
        ...bearer(token),
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": video.mimeType,
        "X-Upload-Content-Length": String(bytes.byteLength),
      },
      body: JSON.stringify({
        snippet: {
          title: input.title?.trim() || input.body.slice(0, 100) || "Untitled",
          description: input.body,
        },
        status: { privacyStatus, selfDeclaredMadeForKids: false },
      }),
    }, 60_000);
    if (!initRes.ok) await throwHttp(initRes, initUrl);
    const uploadUrl = initRes.headers.get("location");
    if (!uploadUrl) throw new PublishError("youtube_no_upload_url", "YouTube resumable initiation returned no Location header.");

    // Step 2 — PUT the bytes. A failure here is ambiguous (the upload may
    // have completed server-side); we surface it and never blindly retry.
    const putRes = await rawFetch(uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": video.mimeType, "Content-Length": String(bytes.byteLength) },
      body: bytes,
    }, 300_000);
    if (!putRes.ok) await throwHttp(putRes, "https://upload.googleapis.com/upload/youtube/v3/videos");
    const resource = (await putRes.json().catch(() => null)) as { id?: string } | null;
    if (!resource?.id) throw new PublishError("youtube_no_video_id", "YouTube upload finished without returning a video id.");
    return {
      platformPostId: resource.id,
      url: `https://www.youtube.com/watch?v=${resource.id}`,
      note: privacyStatus === "private" && account.metadata.verified !== true
        ? "Uploaded as private: uploads stay private until the Google project passes OAuth verification / the YouTube compliance audit (or set platformSpecific.privacyStatus explicitly)."
        : undefined,
    };
  },
};

// --------------------------------------------------------- Google Business
// platformAccountId = full location resource name:
//   accounts/{accountId}/locations/{locationId}
// Local Posts are created per-location via the (v4) My Business API with
// the business.manage token. Quota is 0 until Google grants GBP API access
// to the project — a 429 here usually means "not approved yet", not load.
export const googleBusinessAdapter: PlatformAdapter = {
  platform: "google_business",
  validate(input, account) {
    const problems: string[] = [];
    if (!input.body.trim()) problems.push("Google Business posts require summary text.");
    if (!account.platformAccountId.includes("locations/"))
      problems.push("Google Business account must store the full location name (accounts/{id}/locations/{id}).");
    return problems;
  },
  async publish(input, account) {
    const locationName = account.platformAccountId;
    const image = firstMedia(input, "image");

    const body: Record<string, unknown> = {
      languageCode: "en-US",
      summary: input.body,
      // Required by the v4 LocalPost resource; STANDARD = a plain
      // "what's new" post (EVENT/OFFER posts need extra structured fields).
      topicType: "STANDARD",
    };
    if (input.linkUrl) body.callToAction = { actionType: "LEARN_MORE", url: input.linkUrl };
    if (image) body.media = [{ mediaFormat: "PHOTO", sourceUrl: image.url }];

    const json = await httpJson(`https://mybusiness.googleapis.com/v4/${locationName}/localPosts`, {
      method: "POST",
      headers: { ...bearer(account.accessToken), "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const name = str(json?.name);
    if (!name) throw new PublishError("google_business_no_post_name", "Google Business response contained no localPost name.");
    return { platformPostId: name, ...(str(json?.searchUrl) ? { url: str(json?.searchUrl) } : {}) };
  },
};
