// Reddit adapter — POST https://oauth.reddit.com/api/submit.
//
// Reddit's Data API requires a descriptive, unique User-Agent; generic
// agents get throttled or banned. The target subreddit comes from the
// per-post override (platformSpecific.subreddit) or the account default
// (metadata.defaultSubreddit) — there is no sensible fallback, so its
// absence is a validation error. Posting also follows each subreddit's own
// rules/karma requirements, which surface as API errors, not validation.
import {
  bearer,
  httpJson,
  PublishError,
  type AccountContext,
  type PlatformAdapter,
  type PublishInput,
  type PublishResult,
} from "../types";

const USER_AGENT = "web:allaboutpawz-social:v1.0";

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

function subreddit(input: PublishInput, account: AccountContext): string | undefined {
  return str(input.platformSpecific?.subreddit) ?? str(account.metadata.defaultSubreddit);
}

export const redditAdapter: PlatformAdapter = {
  platform: "reddit",

  validate(input: PublishInput, account: AccountContext): string[] {
    const problems: string[] = [];
    if (!subreddit(input, account)) {
      problems.push("No subreddit set: choose one for this post or set a default subreddit on the Reddit account.");
    }
    return problems;
  },

  async publish(input: PublishInput, account: AccountContext): Promise<PublishResult> {
    const sr = subreddit(input, account);
    if (!sr) {
      throw new PublishError(
        "reddit_no_subreddit",
        "No subreddit set: choose one for this post or set a default subreddit on the Reddit account.",
      );
    }

    const isLink = Boolean(input.linkUrl);
    const form = new URLSearchParams({
      api_type: "json",
      sr,
      kind: isLink ? "link" : "self",
      title: input.title ?? input.body.slice(0, 300),
      resubmit: "true",
    });
    if (isLink) form.set("url", input.linkUrl as string);
    else form.set("text", input.body);

    const json = await httpJson("https://oauth.reddit.com/api/submit", {
      method: "POST",
      headers: {
        ...bearer(account.accessToken),
        "User-Agent": USER_AGENT,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
    });

    // api_type=json wraps the result: { json: { errors: [], data: {...} } }
    const errors: unknown[] = json?.json?.errors ?? [];
    if (Array.isArray(errors) && errors.length > 0) {
      const first = errors[0];
      const detail = Array.isArray(first) ? first.join(": ") : String(first);
      throw new PublishError("reddit_submit_rejected", `Reddit rejected the submission: ${detail}`);
    }
    const data = json?.json?.data ?? json?.data ?? {};
    const id: string | undefined = data.name ?? data.id;
    if (!id) throw new PublishError("reddit_publish_failed", "Reddit did not return a post id.", true);
    // data.url is a full permalink for api_type=json; older shapes return a
    // path — normalise either into an absolute reddit.com URL.
    const rawUrl: string | undefined = data.url;
    const url = rawUrl
      ? rawUrl.startsWith("http")
        ? rawUrl
        : `https://reddit.com${rawUrl.startsWith("/") ? "" : "/"}${rawUrl}`
      : undefined;
    return { platformPostId: String(id), url };
  },
};
