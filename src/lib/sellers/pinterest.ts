// ---------------------------------------------------------------------------
// sellers/pinterest.ts — the Pinterest API v5 leg of seller social push.
//
// The platform connects ONE Pinterest account: PINTEREST_ACCESS_TOKEN in
// the environment IS the connection (PINTEREST_APP_ID identifies the app).
// There is deliberately no per-seller OAuth flow here — pins publish from
// the platform account and link back to the seller's listing, which is
// what drives traffic to the seller's storefront.
//
// API shapes follow Pinterest API v5:
//   GET  https://api.pinterest.com/v5/boards
//        → { items: [{ id, name, description, privacy, pin_count,
//                      follower_count, media: { image_cover_url } }],
//            bookmark }
//   POST https://api.pinterest.com/v5/pins
//        body { board_id, title, description, link,
//               media_source: { source_type: "image_url", url } }
//        → 201 { id, title, description, link, board_id, media, ... }
//        A pin's public URL is https://www.pinterest.com/pin/{id}/
// Auth: Authorization: Bearer <PINTEREST_ACCESS_TOKEN>.
// ---------------------------------------------------------------------------

const PINTEREST_API = "https://api.pinterest.com/v5";

export function pinterestConnected(): boolean {
  return Boolean(process.env.PINTEREST_ACCESS_TOKEN?.trim());
}

export class PinterestError extends Error {
  status: number;
  code: string | null;
  constructor(status: number, message: string, code: string | null) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function pinterestFetch(path: string, init?: RequestInit): Promise<unknown> {
  const token = process.env.PINTEREST_ACCESS_TOKEN?.trim();
  if (!token) {
    throw new PinterestError(0, "Pinterest is not connected: PINTEREST_ACCESS_TOKEN is not set.", null);
  }
  let res: Response;
  try {
    res = await fetch(`${PINTEREST_API}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...(init?.headers || {}),
      },
      cache: "no-store",
    });
  } catch (e) {
    throw new PinterestError(
      0,
      `Could not reach Pinterest: ${e instanceof Error ? e.message : "network error"}`,
      null,
    );
  }
  const body = (await res.json().catch(() => null)) as
    | { message?: string; code?: number | string }
    | null;
  if (!res.ok) {
    throw new PinterestError(
      res.status,
      body?.message || `Pinterest rejected the request (HTTP ${res.status}).`,
      body?.code != null ? String(body.code) : null,
    );
  }
  return body;
}

export interface PinterestBoard {
  id: string;
  name: string;
  description: string | null;
  privacy: string | null;
  pinCount: number | null;
  followerCount: number | null;
  coverImageUrl: string | null;
}

/** GET /v5/boards — every board on the connected account (paged). */
export async function listPinterestBoards(): Promise<PinterestBoard[]> {
  const boards: PinterestBoard[] = [];
  let bookmark: string | null = null;
  // Boards are few per account; cap paging so a bad bookmark can't loop.
  for (let page = 0; page < 10; page++) {
    const qs = new URLSearchParams({ page_size: "100" });
    if (bookmark) qs.set("bookmark", bookmark);
    const data = (await pinterestFetch(`/boards?${qs.toString()}`)) as {
      items?: Record<string, unknown>[];
      bookmark?: string | null;
    };
    for (const item of data.items || []) {
      const media = (item.media || {}) as Record<string, unknown>;
      boards.push({
        id: String(item.id),
        name: String(item.name ?? ""),
        description: item.description ? String(item.description) : null,
        privacy: item.privacy ? String(item.privacy) : null,
        pinCount: typeof item.pin_count === "number" ? item.pin_count : null,
        followerCount:
          typeof item.follower_count === "number" ? item.follower_count : null,
        coverImageUrl: media.image_cover_url ? String(media.image_cover_url) : null,
      });
    }
    bookmark = data.bookmark ? String(data.bookmark) : null;
    if (!bookmark) break;
  }
  return boards;
}

export interface CreatePinInput {
  boardId: string;
  title: string;
  description?: string | null;
  /** Destination link — the listing's public PDP URL. */
  link: string;
  /** The listing's real primary image URL (must be publicly reachable). */
  imageUrl: string;
  altText?: string | null;
}

export interface CreatedPin {
  id: string;
  url: string;
  boardId: string | null;
  title: string | null;
}

/** POST /v5/pins with media_source image_url. Title is capped by v5 at
 * 100 characters and description at 800 — truncate to the API's own
 * limits rather than letting the create fail on length. */
export async function createPinterestPin(input: CreatePinInput): Promise<CreatedPin> {
  const payload: Record<string, unknown> = {
    board_id: input.boardId,
    title: input.title.slice(0, 100),
    link: input.link,
    media_source: { source_type: "image_url", url: input.imageUrl },
  };
  if (input.description?.trim()) payload.description = input.description.trim().slice(0, 800);
  if (input.altText?.trim()) payload.alt_text = input.altText.trim().slice(0, 500);
  const data = (await pinterestFetch("/pins", {
    method: "POST",
    body: JSON.stringify(payload),
  })) as Record<string, unknown>;
  const id = String(data.id ?? "");
  if (!id) {
    throw new PinterestError(502, "Pinterest accepted the request but returned no pin id.", null);
  }
  return {
    id,
    url: `https://www.pinterest.com/pin/${id}/`,
    boardId: data.board_id ? String(data.board_id) : input.boardId,
    title: data.title ? String(data.title) : input.title,
  };
}
