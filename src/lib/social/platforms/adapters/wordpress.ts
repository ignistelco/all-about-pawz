// WordPress adapters — two very different connectors share this file.
//
// 1) wordpressAdapter (WordPress.com): OAuth 2.0 bearer token, publish via
//    the WP.com REST API. platformAccountId is the site/blog id (or domain).
//    Images are handed over as media_urls — WP.com sideloads them itself.
//
// 2) wordpressSelfAdapter (self-hosted WordPress.org): there is no central
//    OAuth app. Each site connects with an Application Password, so
//    account.accessToken carries the credentials in one of two forms:
//      - base64("user:appPassword")  (as stored by our connect flow), or
//      - the raw "user:appPassword" string.
//    Both are handled. metadata.siteUrl (the site's base URL) is required.
//    Auth is HTTP Basic against the site's own WP REST API.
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

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

export const wordpressAdapter: PlatformAdapter = {
  platform: "wordpress",

  async publish(input: PublishInput, account: AccountContext): Promise<PublishResult> {
    const site = account.platformAccountId;
    const images = input.media.filter((m) => m.mimeType.startsWith("image/"));
    const json = await httpJson(
      `https://public-api.wordpress.com/rest/v1.1/sites/${encodeURIComponent(site)}/posts/new`,
      {
        method: "POST",
        headers: { ...bearer(account.accessToken), "Content-Type": "application/json" },
        body: JSON.stringify({
          title: input.title ?? "",
          content: input.body,
          status: "publish",
          ...(images.length ? { media_urls: images.map((m) => m.url) } : {}),
        }),
      },
    );
    const id = json?.ID;
    if (!id) throw new PublishError("wordpress_publish_failed", "WordPress.com did not return a post ID.", true);
    return { platformPostId: String(id), url: typeof json.URL === "string" ? json.URL : undefined };
  },
};

// Resolve the "user:password" pair from either stored form of the token.
function resolveUserPass(accessToken: string): string {
  const raw = accessToken.trim();
  if (raw.includes(":")) return raw; // already "user:appPassword"
  try {
    const decoded = Buffer.from(raw, "base64").toString("utf8");
    if (decoded.includes(":")) return decoded; // base64("user:appPassword")
  } catch { /* fall through */ }
  return raw;
}

async function fetchBytes(url: string): Promise<{ bytes: Uint8Array }> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new PublishError("media_fetch_failed", `Could not download media for WordPress upload: ${url}`, true);
  }
  if (!res.ok) {
    throw new PublishError("media_fetch_failed", `Media download for WordPress failed with ${res.status}: ${url}`, res.status >= 500);
  }
  return { bytes: new Uint8Array(await res.arrayBuffer()) };
}

function fileNameFor(url: string): string {
  try {
    const base = new URL(url).pathname.split("/").filter(Boolean).pop();
    if (base && base.includes(".")) return base;
  } catch { /* fall through */ }
  return "media.jpg";
}

export const wordpressSelfAdapter: PlatformAdapter = {
  platform: "wordpress_self",

  validate(_input: PublishInput, account: AccountContext): string[] {
    const problems: string[] = [];
    if (!str(account.metadata.siteUrl)) {
      problems.push("This WordPress account has no site URL — reconnect the site with its base URL.");
    }
    return problems;
  },

  async publish(input: PublishInput, account: AccountContext): Promise<PublishResult> {
    const siteUrl = str(account.metadata.siteUrl)?.replace(/\/$/, "");
    if (!siteUrl) {
      throw new PublishError("wordpress_self_no_site", "WordPress account metadata.siteUrl is required for self-hosted sites.");
    }
    const basic = Buffer.from(resolveUserPass(account.accessToken), "utf8").toString("base64");
    const authHeaders = { Authorization: `Basic ${basic}` };

    // Upload the first image to the media library so it can be featured.
    let featuredMedia: number | undefined;
    const image = firstMedia(input, "image");
    if (image) {
      const { bytes } = await fetchBytes(image.url);
      const media = await httpJson(`${siteUrl}/wp-json/wp/v2/media`, {
        method: "POST",
        headers: {
          ...authHeaders,
          "Content-Type": image.mimeType,
          "Content-Disposition": `attachment; filename="${fileNameFor(image.url)}"`,
        },
        body: bytes as unknown as BodyInit,
      });
      if (typeof media?.id === "number") featuredMedia = media.id;
    }

    const json = await httpJson(`${siteUrl}/wp-json/wp/v2/posts`, {
      method: "POST",
      headers: { ...authHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({
        title: input.title ?? "",
        content: input.body,
        status: "publish",
        ...(featuredMedia ? { featured_media: featuredMedia } : {}),
      }),
    });
    const id = json?.id;
    if (!id) throw new PublishError("wordpress_self_publish_failed", "The WordPress site did not return a post id.", true);
    return { platformPostId: String(id), url: typeof json.link === "string" ? json.link : undefined };
  },
};
