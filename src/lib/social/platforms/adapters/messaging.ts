// Messaging adapters — Telegram, Discord, Slack.
//
// These are bot_channel / workspace channels, not personal feeds: the
// operator's bot posts into a chat / channel / workspace the user chose.
// platformAccountId is the destination: Telegram chat id (or @channel),
// Discord channel id, Slack channel id.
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

// ---------------------------------------------------------------- Telegram
// Bot API: https://api.telegram.org/bot<token>/<method>. The token sits in
// the URL path, and httpJson includes the URL in error messages — so every
// error is scrubbed of the token before it can reach a log or the DB.
function scrubToken(err: unknown, token: string): never {
  if (err instanceof PublishError) {
    throw new PublishError(err.code, err.message.split(token).join("***"), err.retryable);
  }
  throw err;
}

export const telegramAdapter: PlatformAdapter = {
  platform: "telegram",

  async publish(input: PublishInput, account: AccountContext): Promise<PublishResult> {
    const token = account.operator.botToken ?? account.accessToken;
    const chatId = account.platformAccountId;
    const base = `https://api.telegram.org/bot${token}`;

    const image = firstMedia(input, "image");
    const video = firstMedia(input, "video");
    let method = "sendMessage";
    let payload: Record<string, unknown> = { chat_id: chatId, text: input.body };
    if (image) {
      method = "sendPhoto";
      payload = { chat_id: chatId, photo: image.url, caption: input.body.slice(0, 1024) };
    } else if (video) {
      method = "sendVideo";
      payload = { chat_id: chatId, video: video.url, caption: input.body.slice(0, 1024) };
    }

    let json: any = null;
    try {
      json = await httpJson(`${base}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      scrubToken(err, token);
    }
    // Telegram reports many errors as HTTP 200-less commonly, but ok:false
    // can still appear in a 200 body on some methods — check explicitly.
    if (json?.ok === false) {
      throw new PublishError("telegram_error", `Telegram rejected the message: ${json.description ?? "unknown error"}`);
    }
    const messageId = json?.result?.message_id;
    if (!messageId) throw new PublishError("telegram_publish_failed", "Telegram did not return a message_id.", true);
    return { platformPostId: String(messageId) };
  },
};

// ----------------------------------------------------------------- Discord
// Bot token auth is `Bot <token>` (not Bearer). v1 is JSON-only: images are
// attached via an embed image URL rather than a multipart file upload, so
// Discord fetches and renders them inline.
export const discordAdapter: PlatformAdapter = {
  platform: "discord",

  validate(input: PublishInput): string[] {
    const problems: string[] = [];
    if (input.body.length > 2000) problems.push("Discord messages are limited to 2000 characters.");
    return problems;
  },

  async publish(input: PublishInput, account: AccountContext): Promise<PublishResult> {
    const token = account.operator.botToken ?? account.accessToken;
    const channelId = account.platformAccountId;

    const embeds: Record<string, unknown>[] = [];
    if (input.linkUrl) embeds.push({ url: input.linkUrl });
    const image = firstMedia(input, "image");
    if (image) embeds.push({ image: { url: image.url } });

    const json = await httpJson(`https://discord.com/api/v10/channels/${channelId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        content: input.body.slice(0, 2000),
        ...(embeds.length ? { embeds } : {}),
      }),
    });
    const id = json?.id;
    if (!id) throw new PublishError("discord_publish_failed", "Discord did not return a message id.", true);
    const guildId = typeof account.metadata.guildId === "string" ? account.metadata.guildId : undefined;
    return {
      platformPostId: String(id),
      url: guildId ? `https://discord.com/channels/${guildId}/${channelId}/${id}` : undefined,
    };
  },
};

// ------------------------------------------------------------------- Slack
// Bot token (xoxb-…) from the workspace OAuth install lives in
// account.accessToken. Slack returns HTTP 200 with { ok: false, error }
// for API errors, so ok must be checked explicitly — httpJson alone
// would treat a failed post as success.
export const slackAdapter: PlatformAdapter = {
  platform: "slack",

  validate(input: PublishInput, account: AccountContext): string[] {
    // account.platformAccountId is the TEAM id — it is never a channel.
    // Channel comes from the composer field, else the account default.
    const channel = (input.platformSpecific?.channel as string) || (account.metadata?.defaultChannel as string);
    return channel ? [] : ["Slack needs a channel: set the Channel ID in the composer or a default channel on the account."];
  },

  async publish(input: PublishInput, account: AccountContext): Promise<PublishResult> {
    const channel = (input.platformSpecific?.channel as string) || (account.metadata?.defaultChannel as string);
    if (!channel) throw new PublishError("slack_no_channel", "No Slack channel configured for this post (composer field or account default).");
    const json = await httpJson("https://slack.com/api/chat.postMessage", {
      method: "POST",
      headers: { ...bearer(account.accessToken), "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ channel, text: input.body }),
    });
    if (json?.ok !== true) {
      const code = typeof json?.error === "string" ? json.error : "unknown_error";
      throw new PublishError(`slack_${code}`, `Slack rejected the message: ${code}`, code === "rate_limited");
    }
    const ts = json?.ts;
    if (!ts) throw new PublishError("slack_publish_failed", "Slack did not return a message timestamp.", true);
    return { platformPostId: String(ts) };
  },
};
