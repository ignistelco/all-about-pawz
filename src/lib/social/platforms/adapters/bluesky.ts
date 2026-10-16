// Bluesky adapter — AT Protocol via the bsky.social XRPC endpoints.
//
// account.accessToken is a session accessJwt (from createSession with the
// user's handle + App Password, refreshed by the connect/token layer) and
// platformAccountId is the user's DID. Images go through
// com.atproto.repo.uploadBlob first, then are embedded in the post record.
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

async function fetchBytes(url: string): Promise<{ bytes: Uint8Array }> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new PublishError("media_fetch_failed", `Could not download media for Bluesky upload: ${url}`, true);
  }
  if (!res.ok) {
    throw new PublishError("media_fetch_failed", `Media download for Bluesky failed with ${res.status}: ${url}`, res.status >= 500);
  }
  return { bytes: new Uint8Array(await res.arrayBuffer()) };
}

// Bluesky's 300-char limit is in graphemes; Array.from splits by code
// point, which is the closest cheap approximation (no Intl.Segmenter
// dependency assumptions across runtimes).
const graphemeSlice = (s: string, n: number) => Array.from(s).slice(0, n).join("");

export const blueskyAdapter: PlatformAdapter = {
  platform: "bluesky",

  validate(input: PublishInput): string[] {
    const problems: string[] = [];
    if (firstMedia(input, "video")) {
      problems.push("Video upload to Bluesky is not supported in v1 (images only).");
    }
    return problems;
  },

  async publish(input: PublishInput, account: AccountContext): Promise<PublishResult> {
    const did = account.platformAccountId;
    const headers = { ...bearer(account.accessToken), "Content-Type": "application/json" };

    let embed: Record<string, unknown> | undefined;
    const image = firstMedia(input, "image");
    if (image) {
      const { bytes } = await fetchBytes(image.url);
      const uploaded = await httpJson("https://bsky.social/xrpc/com.atproto.repo.uploadBlob", {
        method: "POST",
        headers: { ...bearer(account.accessToken), "Content-Type": image.mimeType },
        body: bytes as unknown as BodyInit,
      });
      if (!uploaded?.blob) {
        throw new PublishError("bluesky_upload_failed", "Bluesky uploadBlob did not return a blob reference.", true);
      }
      embed = {
        $type: "app.bsky.embed.images",
        images: [{ alt: input.title ?? "", image: uploaded.blob }],
      };
    } else if (firstMedia(input, "video")) {
      throw new PublishError("bluesky_video_unsupported", "Video upload to Bluesky is not supported in v1 (images only).");
    }

    const record: Record<string, unknown> = {
      $type: "app.bsky.feed.post",
      text: graphemeSlice(input.body, 300),
      createdAt: new Date().toISOString(),
    };
    if (embed) record.embed = embed;

    const json = await httpJson("https://bsky.social/xrpc/com.atproto.repo.createRecord", {
      method: "POST",
      headers,
      body: JSON.stringify({ repo: did, collection: "app.bsky.feed.post", record }),
    });
    const uri: string | undefined = json?.uri;
    if (!uri) throw new PublishError("bluesky_publish_failed", "Bluesky did not return a record URI.", true);
    const rkey = uri.split("/").pop() ?? "";
    const handle =
      (typeof account.metadata.handle === "string" && account.metadata.handle) ||
      account.handle ||
      did;
    return { platformPostId: uri, url: `https://bsky.app/profile/${handle}/post/${rkey}` };
  },
};
