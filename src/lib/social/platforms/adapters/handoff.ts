// Handoff adapters — Snapchat and Messages.
//
// There is NO server-side publish API for either platform:
//  - Snapchat: Snap Kit's Creative Kit can hand a creative to the Snapchat
//    app, where the *user* reviews and sends it. No API call posts on a
//    user's behalf, so no scheduling/background publishing exists.
//  - Messages (iMessage): Apple offers no public third-party publishing
//    API at all.
//
// Honesty is the product behaviour here (the DB layer models these as
// capability = 'user_handoff'): publish() never pretends a post went out.
// It returns a deterministic handoff id derived from the idempotency key
// plus a note telling the user exactly what to do, so the publish job is
// recorded as handed off — never as published — and can be completed or
// retried idempotently.
import {
  firstMedia,
  type AccountContext,
  type PlatformAdapter,
  type PublishInput,
  type PublishResult,
} from "../types";

function handoffResult(input: PublishInput, appName: string, action: string): PublishResult {
  const creative = firstMedia(input, "image") ?? firstMedia(input, "video");
  const creativeRef = creative ? ` Creative: ${creative.url}` : ` Text: ${input.body.slice(0, 200)}`;
  return {
    platformPostId: `handoff:${input.idempotencyKey}`,
    note:
      `${appName} has no server publish API — this post is a handoff. ` +
      `${action}${creativeRef}`,
  };
}

export const snapchatAdapter: PlatformAdapter = {
  platform: "snapchat",

  // A handoff can always be created; nothing about the post can make it
  // invalid, because nothing is sent anywhere automatically.
  validate(): string[] {
    return [];
  },

  async publish(input: PublishInput, _account: AccountContext): Promise<PublishResult> {
    return handoffResult(
      input,
      "Snapchat",
      "Open Snapchat and share it to your Story/Spotlight from the creative below to complete the post.",
    );
  },
};

export const messagesAdapter: PlatformAdapter = {
  platform: "messages",

  validate(): string[] {
    return [];
  },

  async publish(input: PublishInput, _account: AccountContext): Promise<PublishResult> {
    return handoffResult(
      input,
      "Messages",
      "Open Messages and send it from the content below to complete the post.",
    );
  },
};
