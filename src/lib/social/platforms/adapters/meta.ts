// Meta family adapters: Facebook Pages, Instagram, Threads, WhatsApp.
// All use Graph-style APIs with the account's access token as a Bearer header.
// Tokens are decrypted in-memory by the caller and never logged here.
import {
  httpJson, bearer, firstMedia, PublishError,
  type PlatformAdapter, type PublishInput, type AccountContext,
} from "../types";

const GRAPH_FB = "https://graph.facebook.com/v21.0";
const GRAPH_IG = "https://graph.instagram.com/v21.0";
const GRAPH_TH = "https://graph.threads.net/v1.0";

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const str = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 ? v : undefined);
const post = (url: string, token: string, body: Record<string, unknown>) =>
  httpJson(url, { method: "POST", headers: { ...bearer(token), "Content-Type": "application/json" }, body: JSON.stringify(body) });

// ---------------------------------------------------------------- Facebook
// platformAccountId = Page ID, accessToken = Page access token.
export const facebookAdapter: PlatformAdapter = {
  platform: "facebook",
  validate(input) {
    const problems: string[] = [];
    if (!input.body.trim() && input.media.length === 0 && !input.linkUrl)
      problems.push("Facebook post needs text, a link, or media.");
    return problems;
  },
  async publish(input, account) {
    const pageId = account.platformAccountId;
    const token = account.accessToken;
    const video = firstMedia(input, "video");
    const image = firstMedia(input, "image");
    let json: { id?: string; post_id?: string };
    if (video) {
      json = await post(`${GRAPH_FB}/${pageId}/videos`, token, {
        file_url: video.url, description: input.body,
      });
    } else if (image) {
      json = await post(`${GRAPH_FB}/${pageId}/photos`, token, {
        url: image.url, caption: input.body,
      });
    } else {
      json = await post(`${GRAPH_FB}/${pageId}/feed`, token, {
        message: input.body, ...(input.linkUrl ? { link: input.linkUrl } : {}),
      });
    }
    // /photos returns both `id` (the photo) and `post_id` (the feed post);
    // prefer post_id so the URL points at the post users actually see.
    const id = json.post_id ?? json.id;
    if (!id) throw new PublishError("facebook_no_post_id", "Facebook response contained no post id.");
    return { platformPostId: String(id), url: `https://facebook.com/${id}` };
  },
};

// --------------------------------------------------------------- Instagram
// platformAccountId = IG user id. Publish flow is container-based:
// create container -> (video: poll until FINISHED) -> media_publish.
// Media must already sit at a public URL; text-only posts do not exist on IG.
async function pollIgContainer(creationId: string, token: string): Promise<void> {
  for (let i = 0; i < 10; i++) {
    if (i > 0) await sleep(3_000);
    const s = await httpJson(`${GRAPH_IG}/${creationId}?fields=status_code`, { headers: bearer(token) });
    if (s?.status_code === "FINISHED") return;
    if (s?.status_code === "ERROR")
      throw new PublishError("instagram_container_error", `Instagram rejected the media container (${creationId}).`);
  }
  // Not retryable: retrying publish would create a second container for the
  // same post. The container may still finish server-side.
  throw new PublishError("instagram_container_timeout", "Instagram media container was not FINISHED after ~30s of polling.");
}

export const instagramAdapter: PlatformAdapter = {
  platform: "instagram",
  validate(input) {
    const problems: string[] = [];
    if (input.media.length === 0)
      problems.push("Instagram requires an image or video — text-only posts cannot be published.");
    return problems;
  },
  async publish(input, account) {
    const igId = account.platformAccountId;
    const token = account.accessToken;
    const video = firstMedia(input, "video");
    const image = firstMedia(input, "image");
    if (!video && !image)
      throw new PublishError("instagram_requires_media", "Instagram requires an image or video — text-only posts cannot be published.");

    const container = await post(`${GRAPH_IG}/${igId}/media`, token, video
      ? { media_type: "REELS", video_url: video.url, caption: input.body }
      : { image_url: image!.url, caption: input.body });
    const creationId = container?.id;
    if (!creationId) throw new PublishError("instagram_no_container", "Instagram media creation returned no container id.");

    if (video) await pollIgContainer(String(creationId), token);

    const published = await post(`${GRAPH_IG}/${igId}/media_publish`, token, { creation_id: String(creationId) });
    const id = published?.id;
    if (!id) throw new PublishError("instagram_no_post_id", "Instagram media_publish returned no post id.");

    // media_publish returns only the id; fetch the permalink best-effort.
    let url: string | undefined;
    try {
      const meta = await httpJson(`${GRAPH_IG}/${id}?fields=permalink`, { headers: bearer(token) });
      url = str(meta?.permalink);
    } catch { /* permalink is nice-to-have; the id is the contract */ }
    return { platformPostId: String(id), ...(url ? { url } : {}) };
  },
};

// ----------------------------------------------------------------- Threads
// Same container pattern as Instagram, on graph.threads.net.
export const threadsAdapter: PlatformAdapter = {
  platform: "threads",
  validate(input) {
    const problems: string[] = [];
    if (!input.body.trim() && input.media.length === 0)
      problems.push("Threads post needs text or media.");
    return problems;
  },
  async publish(input, account) {
    const userId = account.platformAccountId;
    const token = account.accessToken;
    const video = firstMedia(input, "video");
    const image = firstMedia(input, "image");

    const container = await post(`${GRAPH_TH}/${userId}/threads`, token, video
      ? { media_type: "VIDEO", video_url: video.url, text: input.body }
      : image
        ? { media_type: "IMAGE", image_url: image.url, text: input.body }
        : { media_type: "TEXT", text: input.body });
    const creationId = container?.id;
    if (!creationId) throw new PublishError("threads_no_container", "Threads returned no container id.");

    if (video) {
      // Video containers transcode server-side; poll until FINISHED.
      let finished = false;
      for (let i = 0; i < 10 && !finished; i++) {
        if (i > 0) await sleep(3_000);
        const s = await httpJson(`${GRAPH_TH}/${creationId}?fields=status`, { headers: bearer(token) });
        if (s?.status === "ERROR")
          throw new PublishError("threads_container_error", `Threads rejected the media container (${creationId}).`);
        finished = s?.status === "FINISHED";
      }
      if (!finished)
        throw new PublishError("threads_container_timeout", "Threads media container was not FINISHED after ~30s of polling.");
    }

    const published = await post(`${GRAPH_TH}/${userId}/threads_publish`, token, { creation_id: String(creationId) });
    const id = published?.id;
    if (!id) throw new PublishError("threads_no_post_id", "Threads threads_publish returned no post id.");

    let url: string | undefined;
    try {
      const meta = await httpJson(`${GRAPH_TH}/${id}?fields=permalink`, { headers: bearer(token) });
      url = str(meta?.permalink);
    } catch { /* best-effort */ }
    return { platformPostId: String(id), ...(url ? { url } : {}) };
  },
};

// ---------------------------------------------------------------- WhatsApp
// Messaging, NOT a feed. The operator's permanent System User token sends
// from the operator's phone number; end users never OAuth (config authType
// "operator_only"). In this codebase that token is stored in the operator
// record's clientSecret field (see config.ts whatsapp adminKeys/keysHelp);
// accessToken is honoured as an alternate key name.
// platformAccountId is unused for routing — the phone number id is.
function whatsappToken(account: AccountContext): string {
  return account.operator["accessToken"] ?? account.operator["clientSecret"] ?? account.accessToken;
}
function whatsappPhoneNumberId(account: AccountContext): string | undefined {
  return str(account.metadata.phoneNumberId) ?? str(account.operator["phoneNumberId"]);
}

export const whatsappAdapter: PlatformAdapter = {
  platform: "whatsapp",
  validate(input, account) {
    const problems: string[] = [];
    const ps = input.platformSpecific ?? {};
    if (!str(ps.to)) problems.push("WhatsApp requires a recipient: set platformSpecific.to (phone number in international format).");
    if (!whatsappPhoneNumberId(account)) problems.push("WhatsApp is not configured: no phone number ID on the account or operator keys.");
    if (!str(ps.templateName) && !input.body.trim()) problems.push("WhatsApp message needs a template (platformSpecific.templateName) or text body.");
    return problems;
  },
  async publish(input, account) {
    const ps = input.platformSpecific ?? {};
    const to = str(ps.to);
    if (!to) throw new PublishError("whatsapp_recipient_required", "WhatsApp requires platformSpecific.to (recipient phone number).");
    const phoneNumberId = whatsappPhoneNumberId(account);
    if (!phoneNumberId) throw new PublishError("whatsapp_not_configured", "No WhatsApp phone number ID configured for this account/operator.");
    const token = whatsappToken(account);

    const templateName = str(ps.templateName);
    const json = await post(`${GRAPH_FB}/${phoneNumberId}/messages`, token, templateName
      ? {
          messaging_product: "whatsapp", to, type: "template",
          template: { name: templateName, language: { code: str(ps.languageCode) ?? "en_US" } },
        }
      : { messaging_product: "whatsapp", to, type: "text", text: { body: input.body } });

    const messageId = json?.messages?.[0]?.id;
    if (!messageId) throw new PublishError("whatsapp_no_message_id", "WhatsApp response contained no message id.");
    return {
      platformPostId: String(messageId),
      note: templateName
        ? `Template message '${templateName}' accepted by WhatsApp.`
        : "Free-form text accepted. Note: WhatsApp only delivers free-form text inside the 24h customer-service window opened by the recipient's last message; outside it, use an approved template.",
    };
  },
};
