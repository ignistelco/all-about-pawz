import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import {
  createPinterestPin,
  listPinterestBoards,
  pinterestConnected,
  PinterestError,
} from "@/lib/sellers/pinterest";
import { attributedShareUrl, listingPublicUrl } from "@/lib/sellers/social-share";

export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// /api/seller/social — seller social push ("post once, push out").
//
// GET  — the Pinterest connection state + the connected account's real
//        boards (Pinterest API v5 GET /v5/boards) + this seller's recorded
//        pushes from public.seller_social_posts. No token in the
//        environment = an honest connected:false, never a fake board list.
// POST — push ONE of the seller's OWN listings to a Pinterest board
//        (v5 POST /v5/pins, media_source image_url from the listing's
//        real primary media, link = the listing's public PDP URL).
//        Ownership is enforced server-side against
//        commerce_catalog_items.metadata.seller_id, exactly like
//        /api/seller/products — a client-supplied listing id is never
//        trusted. Every attempt (published or rejected) is recorded in
//        seller_social_posts; when that table does not exist yet (the
//        20261080 migration not applied), a successful network push is
//        still reported as published with recorded:false /
//        recordStatus:"pending" — the push is real, the record is owed,
//        and the response says so instead of pretending otherwise.
// ---------------------------------------------------------------------------

interface OwnedListing {
  id: string;
  name: string;
  slug: string | null;
  description: string | null;
  imageUrl: string | null;
  imageAlt: string | null;
}

async function loadOwnedListing(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  c: any,
  tenant: string,
  sellerId: string,
  listingId: string,
): Promise<OwnedListing | null> {
  const { rows } = await c.query(
    `SELECT ci.id::text AS id, ci.name,
            ci.metadata->>'slug' AS slug,
            COALESCE(NULLIF(ci.description, ''), NULLIF(ci.short_description, ''),
                     NULLIF(ci.metadata->>'description', '')) AS description,
            media.url AS image_url, media.alt_text AS image_alt
       FROM public.commerce_catalog_items ci
       LEFT JOIN LATERAL (
         SELECT url, alt_text
           FROM public.commerce_product_media
          WHERE catalog_item_id = ci.id
          ORDER BY is_primary DESC, sort_order ASC
          LIMIT 1
       ) media ON true
      WHERE ci.id = $1::uuid
        AND ci.tenant_id = $2
        AND ci.metadata->>'seller_id' = $3
      LIMIT 1`,
    [listingId, tenant, sellerId],
  );
  const r = rows[0] as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    id: String(r.id),
    name: String(r.name ?? ""),
    slug: r.slug ? String(r.slug) : null,
    description: r.description ? String(r.description) : null,
    imageUrl: r.image_url ? String(r.image_url) : null,
    imageAlt: r.image_alt ? String(r.image_alt) : null,
  };
}

/** Insert a push record. Returns "recorded", "pending" (table not there
 * yet — migration unapplied), or "failed" (any other insert error). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function recordPush(c: any, row: Record<string, unknown>): Promise<"recorded" | "pending" | "failed"> {
  try {
    await c.query(
      `INSERT INTO public.seller_social_posts
         (tenant_id, seller_id, network, listing_id, external_id,
          external_url, status, payload)
       VALUES ($1, $2::uuid, $3, $4::uuid, $5, $6, $7, $8::jsonb)`,
      [
        row.tenantId,
        row.sellerId,
        row.network,
        row.listingId,
        row.externalId ?? null,
        row.externalUrl ?? null,
        row.status,
        JSON.stringify(row.payload ?? {}),
      ],
    );
    return "recorded";
  } catch (e) {
    // 42P01 = undefined_table: the 20261080 migration hasn't been applied.
    const code = (e as { code?: string })?.code;
    return code === "42P01" ? "pending" : "failed";
  }
}

export async function GET() {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    // Connection state is LIVE-VERIFIED, never assumed from the token's
    // presence: an env token exists for ~30 days and then Pinterest
    // rejects it, so "a token is set" and "pins can be pushed" are
    // different facts. The boards read above is the proof — the state
    // names what it found (expired on a 401, unreachable otherwise),
    // and `connected` is true only when the account actually answered.
    const hasToken = pinterestConnected();
    let boards: Awaited<ReturnType<typeof listPinterestBoards>> = [];
    let boardsError: string | null = null;
    let boardsStatus: number | null = null;
    if (hasToken) {
      try {
        boards = await listPinterestBoards();
      } catch (e) {
        boardsError =
          e instanceof PinterestError
            ? e.message
            : e instanceof Error
              ? e.message
              : "Pinterest boards could not be loaded.";
        if (e instanceof PinterestError) boardsStatus = e.status;
      }
    }
    const pinterestState = !hasToken
      ? "not_configured"
      : boardsError
        ? boardsStatus === 401
          ? "expired"
          : "unreachable"
        : "connected";
    const connected = pinterestState === "connected";

    // Recorded pushes — honest empty list when the store isn't there yet.
    const posts = await withPg(async (c) => {
      try {
        const { rows } = await c.query(
          `SELECT id::text AS id, network, listing_id::text AS listing_id,
                  external_id, external_url, status, payload,
                  created_at::text AS created_at
             FROM public.seller_social_posts
            WHERE tenant_id = $1 AND seller_id = $2::uuid
            ORDER BY created_at DESC
            LIMIT 50`,
          [tenant, sellerId],
        );
        return { available: true, rows: rows as Record<string, unknown>[] };
      } catch {
        return { available: false, rows: [] as Record<string, unknown>[] };
      }
    });

    return NextResponse.json({
      pinterest: {
        connected,
        state: pinterestState,
        boards,
        error: boardsError,
      },
      posts: posts?.rows ?? [],
      recordStoreAvailable: posts?.available ?? false,
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load social push" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("social");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    if (!pinterestConnected()) {
      return NextResponse.json(
        {
          error:
            "Pinterest is not connected for the platform yet, so nothing was posted. The platform Pinterest connection must be configured before sellers can push pins.",
          connected: false,
        },
        { status: 409 },
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      listingId?: string;
      boardId?: string;
      title?: string;
      description?: string;
    };
    const listingId = (body.listingId || "").trim();
    const boardId = (body.boardId || "").trim();
    if (!listingId) {
      return NextResponse.json({ error: "listingId is required" }, { status: 400 });
    }
    if (!boardId) {
      return NextResponse.json(
        { error: "Choose a Pinterest board to push this listing to." },
        { status: 400 },
      );
    }

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(listingId)) {
      return NextResponse.json({ error: "listingId must be a listing id" }, { status: 400 });
    }
    // withPg returns null on connection/query failure; the wrapper keeps
    // that distinct from "no such owned listing" (listing: null).
    const loaded = await withPg(async (c) => ({
      listing: await loadOwnedListing(c, tenant, sellerId, listingId),
    }));
    if (!loaded) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    const listing = loaded.listing;
    if (!listing) {
      return NextResponse.json(
        { error: "Listing not found among your own listings." },
        { status: 404 },
      );
    }
    if (!listing.slug) {
      return NextResponse.json(
        { error: "This listing has no public URL yet, so there is nothing for a pin to link back to." },
        { status: 422 },
      );
    }
    if (!listing.imageUrl || !/^https?:\/\//i.test(listing.imageUrl)) {
      return NextResponse.json(
        { error: "This listing has no public image yet — Pinterest pins are created from the listing's image, so add one first." },
        { status: 422 },
      );
    }

    const link = attributedShareUrl(listingPublicUrl(listing.slug), "pinterest", sellerId);
    const title = (body.title?.trim() || listing.name).slice(0, 100);
    const description = body.description?.trim() || listing.description || null;
    const payloadSummary = {
      board_id: boardId,
      title,
      link,
      image_url: listing.imageUrl,
    };

    try {
      const pin = await createPinterestPin({
        boardId,
        title,
        description,
        link,
        imageUrl: listing.imageUrl,
        altText: listing.imageAlt || listing.name,
      });
      const record = await withPg((c) =>
        recordPush(c, {
          tenantId: tenant,
          sellerId,
          network: "pinterest",
          listingId: listing.id,
          externalId: pin.id,
          externalUrl: pin.url,
          status: "published",
          payload: payloadSummary,
        }),
      );
      return NextResponse.json({
        published: true,
        pin: { id: pin.id, url: pin.url, boardId: pin.boardId },
        recorded: record === "recorded",
        recordStatus: record ?? "failed",
        ...(record !== "recorded"
          ? {
              recordNote:
                record === "pending"
                  ? "The pin is live on Pinterest, but its record is pending: the seller_social_posts store has not been applied to the database yet."
                  : "The pin is live on Pinterest, but saving its record failed.",
            }
          : {}),
      });
    } catch (e) {
      const message =
        e instanceof PinterestError
          ? e.message
          : e instanceof Error
            ? e.message
            : "Pinterest rejected the pin.";
      // Record the failed attempt too — a rejection the seller can see in
      // their push history beats one that vanishes.
      await withPg((c) =>
        recordPush(c, {
          tenantId: tenant,
          sellerId,
          network: "pinterest",
          listingId: listing.id,
          status: "failed",
          payload: { ...payloadSummary, error: message },
        }),
      );
      // A Pinterest 401/403 means the PLATFORM token is bad — surfacing
      // it as 401 would read as the seller being signed out, so upstream
      // auth failures map to 502; genuine 4xx rejections pass through.
      const upstream =
        e instanceof PinterestError ? e.status : 0;
      const status =
        upstream >= 400 && upstream < 500 && upstream !== 401 && upstream !== 403
          ? upstream
          : 502;
      return NextResponse.json({ error: message, published: false }, { status });
    }
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Pinterest push failed" },
      { status: 500 },
    );
  }
}
