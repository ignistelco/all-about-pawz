// LinkedIn adapter — Posts API (/rest/posts).
//
// The post id is NOT in the response body: LinkedIn returns 201 with the
// created post URN in the `x-restli-id` response header. httpJson() hides
// headers, so this adapter uses fetch directly (same error-mapping shape,
// and — like everywhere — the access token is never logged).
//
// Author: metadata.authorUrn when present (e.g. urn:li:organization:{id}
// for Company Pages, which requires Community Management approval), else
// the member's own urn:li:person:{platformAccountId} (w_member_social).
import {
  bearer,
  firstMedia,
  PublishError,
  type AccountContext,
  type PlatformAdapter,
  type PublishInput,
  type PublishResult,
} from "../types";

const RESTLI_HEADERS = {
  "X-Restli-Protocol-Version": "2.0.0",
  "LinkedIn-Version": "202409",
} as const;

// fetch wrapper that also surfaces response headers.
async function fetchJson(
  url: string,
  init: RequestInit,
): Promise<{ json: any; headers: Headers }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 30_000);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    const text = await res.text();
    let json: any = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
    if (!res.ok) {
      const msg = json?.message ?? json?.error_description ?? text.slice(0, 300) ?? res.statusText;
      throw new PublishError(`http_${res.status}`, `${url.split("?")[0]} -> ${res.status}: ${msg}`, res.status === 429 || res.status >= 500);
    }
    return { json, headers: res.headers };
  } finally { clearTimeout(t); }
}

async function fetchBytes(url: string): Promise<{ bytes: Uint8Array }> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new PublishError("media_fetch_failed", `Could not download media for LinkedIn upload: ${url}`, true);
  }
  if (!res.ok) {
    throw new PublishError("media_fetch_failed", `Media download for LinkedIn failed with ${res.status}: ${url}`, res.status >= 500);
  }
  return { bytes: new Uint8Array(await res.arrayBuffer()) };
}

export const linkedinAdapter: PlatformAdapter = {
  platform: "linkedin",

  validate(input: PublishInput): string[] {
    const problems: string[] = [];
    if (firstMedia(input, "video")) {
      problems.push("Video upload to LinkedIn is not supported in v1 (images only).");
    }
    return problems;
  },

  async publish(input: PublishInput, account: AccountContext): Promise<PublishResult> {
    const authorUrn =
      (typeof account.metadata.authorUrn === "string" && account.metadata.authorUrn) ||
      `urn:li:person:${account.platformAccountId}`;
    const authHeaders = {
      ...bearer(account.accessToken),
      ...RESTLI_HEADERS,
      "Content-Type": "application/json",
    };

    let content: Record<string, unknown> | undefined;

    const image = firstMedia(input, "image");
    if (image) {
      // 1. Register the upload -> upload URL + image URN.
      const init = await fetchJson("https://api.linkedin.com/rest/images?action=initializeUpload", {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({ initializeUploadRequest: { owner: authorUrn } }),
      });
      const uploadUrl: string | undefined = init.json?.value?.uploadUrl;
      const imageUrn: string | undefined = init.json?.value?.image;
      if (!uploadUrl || !imageUrn) {
        throw new PublishError("linkedin_upload_init_failed", "LinkedIn did not return an upload URL for the image.", true);
      }
      // 2. PUT the raw image bytes to the returned URL.
      const { bytes } = await fetchBytes(image.url);
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 30_000);
      try {
        const put = await fetch(uploadUrl, {
          method: "PUT",
          headers: { ...bearer(account.accessToken), "Content-Type": image.mimeType },
          body: bytes as unknown as BodyInit,
          signal: ctrl.signal,
        });
        if (!put.ok) {
          throw new PublishError("linkedin_upload_failed", `LinkedIn image upload failed with ${put.status}.`, put.status >= 500);
        }
      } finally { clearTimeout(t); }
      content = { media: { id: imageUrn, altText: input.title ?? "" } };
    } else if (firstMedia(input, "video")) {
      throw new PublishError("linkedin_video_unsupported", "Video upload to LinkedIn is not supported in v1 (images only).");
    }

    // 3. Create the post. Id comes back in the x-restli-id header.
    const postBody: Record<string, unknown> = {
      author: authorUrn,
      commentary: input.body,
      visibility: "PUBLIC",
      distribution: {
        feedDistribution: "MAIN_FEED",
        targetEntities: [],
        thirdPartyDistributionChannels: [],
      },
      lifecycleState: "PUBLISHED",
      isReshareDisabledByAuthor: false,
    };
    if (content) postBody.content = content;

    const created = await fetchJson("https://api.linkedin.com/rest/posts", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify(postBody),
    });
    const id = created.headers.get("x-restli-id") ?? created.json?.id;
    if (!id) throw new PublishError("linkedin_publish_failed", "LinkedIn did not return a post id (x-restli-id header missing).", true);
    return { platformPostId: String(id), url: `https://www.linkedin.com/feed/update/${id}` };
  },
};
