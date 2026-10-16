// Pinterest adapter — POST https://api.pinterest.com/v5/pins (API v5).
//
// A Pin needs a board and (in this flow) an image: media_source image_url
// lets Pinterest fetch the image from its public URL, so no binary upload
// is needed. The board comes from the per-post override
// (platformSpecific.boardId) or the account default
// (metadata.defaultBoardId). Note trial-access apps create non-public
// pins — that is a Pinterest approval state, surfaced as-is.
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

function boardId(input: PublishInput, account: AccountContext): string | undefined {
  return str(input.platformSpecific?.boardId) ?? str(account.metadata.defaultBoardId);
}

export const pinterestAdapter: PlatformAdapter = {
  platform: "pinterest",

  validate(input: PublishInput, account: AccountContext): string[] {
    const problems: string[] = [];
    if (!boardId(input, account)) {
      problems.push("No Pinterest board set: choose one for this post or set a default board on the Pinterest account.");
    }
    if (!firstMedia(input, "image")) {
      problems.push("Pinterest pins need an image (video pins are not supported in v1).");
    }
    return problems;
  },

  async publish(input: PublishInput, account: AccountContext): Promise<PublishResult> {
    const board = boardId(input, account);
    if (!board) {
      throw new PublishError(
        "pinterest_no_board",
        "No Pinterest board set: choose one for this post or set a default board on the Pinterest account.",
      );
    }
    const image = firstMedia(input, "image");
    if (!image) {
      throw new PublishError("pinterest_no_image", "Pinterest pins need an image (video pins are not supported in v1).");
    }

    const json = await httpJson("https://api.pinterest.com/v5/pins", {
      method: "POST",
      headers: { ...bearer(account.accessToken), "Content-Type": "application/json" },
      body: JSON.stringify({
        board_id: board,
        title: (input.title ?? input.body).slice(0, 100),
        description: input.body,
        ...(input.linkUrl ? { link: input.linkUrl } : {}),
        media_source: { source_type: "image_url", url: image.url },
      }),
    });
    const id = json?.id;
    if (!id) throw new PublishError("pinterest_publish_failed", "Pinterest did not return a pin id.", true);
    return { platformPostId: String(id), url: `https://www.pinterest.com/pin/${id}/` };
  },
};
