import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";

export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// /api/seller/catalog/media — listing media management (§2.6).
//
// Two real stores carry a listing's media:
//   - commerce_product_media — the storefront media for the seller's
//     catalog items (what shoppers see; /api/seller/products reads the
//     primary row as the listing image). Keyed by catalog_item_id.
//   - seller_listing_media — the governed media on seller_listings,
//     served by /api/seller/catalog. Keyed by listing_id.
// GET returns both, each row tagged with its store, joined to the
// listing's title so the library never renders a bare id. Writes go to
// the storefront store (the one buyers see) and mirror into the
// governed store when the product has a governed listing row, so both
// readers stay in step. Every write verifies server-side that the
// catalog item belongs to the signed-in seller
// (metadata->>'seller_id', the /api/seller/products rule) — a
// client-supplied product id is never trusted.
// ---------------------------------------------------------------------------

type Store = "commerce" | "governed";

function validUrl(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!s || s.length > 2048) return null;
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:" ? s : null;
  } catch {
    return null;
  }
}

// GET — the seller's media across both stores.
export async function GET() {
  const denied = await sellerSectionGuard("catalog");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const [commerce, governed] = await Promise.all([
        c.query(
          `SELECT m.id, 'commerce' AS store, m.catalog_item_id::text AS product_id,
                  NULL::text AS listing_id, ci.name AS listing_title,
                  m.media_type, m.url, m.alt_text, m.sort_order, m.is_primary
             FROM public.commerce_product_media m
             JOIN public.commerce_catalog_items ci ON ci.id = m.catalog_item_id
            WHERE m.tenant_id = $1 AND ci.tenant_id = $1
              AND ci.metadata->>'seller_id' = $2
            ORDER BY ci.name ASC, m.sort_order ASC`,
          [tenant, sellerId],
        ),
        c.query(
          `SELECT m.id, 'governed' AS store, sl.product_id::text AS product_id,
                  m.listing_id::text AS listing_id, sl.title AS listing_title,
                  'image' AS media_type, m.url, m.alt_text, m.sort_order, m.is_primary
             FROM public.seller_listing_media m
             JOIN public.seller_listings sl ON sl.id = m.listing_id
            WHERE m.tenant_id = $1 AND sl.tenant_id = $1 AND sl.seller_id = $2::uuid
            ORDER BY sl.title ASC, m.sort_order ASC`,
          [tenant, sellerId],
        ),
      ]);
      return { media: [...commerce.rows, ...governed.rows] };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load media" },
      { status: 500 },
    );
  }
}

// POST — add media to one of the seller's own listings.
// Body: { product_id, url, alt_text?, media_type?, is_primary? }
export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("catalog");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const productId = typeof body.product_id === "string" ? body.product_id : "";
    const url = validUrl(body.url);
    if (!productId) return NextResponse.json({ error: "product_id is required" }, { status: 400 });
    if (!url) return NextResponse.json({ error: "A valid http(s) media URL is required" }, { status: 400 });
    const altText = typeof body.alt_text === "string" ? body.alt_text.trim().slice(0, 300) : "";
    const mediaType = body.media_type === "video" ? "video" : "image";
    const wantPrimary = body.is_primary === true;

    const out = await withPg(async (c) => {
      const own = await c.query(
        `SELECT id FROM public.commerce_catalog_items
          WHERE id = $1::uuid AND tenant_id = $2 AND metadata->>'seller_id' = $3 LIMIT 1`,
        [productId, tenant, sellerId],
      );
      if (!own.rows[0]) return { error: "Listing not found", status: 404 as const };

      const existing = await c.query(
        `SELECT count(*)::int AS n, COALESCE(max(sort_order), -1) AS max_sort
           FROM public.commerce_product_media
          WHERE tenant_id = $1 AND catalog_item_id = $2::uuid`,
        [tenant, productId],
      );
      const count = Number((existing.rows[0] as { n: number }).n ?? 0);
      const sortOrder = Number((existing.rows[0] as { max_sort: number }).max_sort ?? -1) + 1;
      const isPrimary = wantPrimary || count === 0;
      if (isPrimary) {
        await c.query(
          `UPDATE public.commerce_product_media SET is_primary = false
            WHERE tenant_id = $1 AND catalog_item_id = $2::uuid`,
          [tenant, productId],
        );
      }
      const ins = await c.query(
        `INSERT INTO public.commerce_product_media
           (tenant_id, catalog_item_id, media_type, url, alt_text, sort_order, is_primary)
         VALUES ($1, $2::uuid, $3, $4, $5, $6, $7)
         RETURNING id`,
        [tenant, productId, mediaType, url, altText || null, sortOrder, isPrimary],
      );
      const mediaId = String((ins.rows[0] as { id: string }).id);

      // Mirror into the governed store when this product has a
      // governed listing row, so /api/seller/catalog's media (and the
      // quality fix queue's image count) see the same media.
      const gov = await c.query(
        `SELECT id FROM public.seller_listings
          WHERE tenant_id = $1 AND seller_id = $2::uuid AND product_id = $3::uuid LIMIT 1`,
        [tenant, sellerId, productId],
      );
      const govRow = gov.rows[0] as { id: string } | undefined;
      if (govRow && mediaType === "image") {
        if (isPrimary) {
          await c.query(
            `UPDATE public.seller_listing_media SET is_primary = false
              WHERE tenant_id = $1 AND listing_id = $2::uuid`,
            [tenant, govRow.id],
          );
        }
        await c.query(
          `INSERT INTO public.seller_listing_media
             (tenant_id, listing_id, url, alt_text, sort_order, is_primary)
           VALUES ($1, $2::uuid, $3, $4, $5, $6)`,
          [tenant, govRow.id, url, altText || null, sortOrder, isPrimary],
        );
      }

      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "listing.media_added",
        entityType: "commerce_catalog_item",
        entityId: productId,
        afterState: { mediaId, url, mediaType, isPrimary },
        ipAddress: requestIp(req),
      });
      return { id: mediaId };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
    return NextResponse.json({ ok: true, id: out.id }, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to add media" },
      { status: 500 },
    );
  }
}

// PATCH — edit one media row the seller owns (alt text, primary flag,
// sort order). Body: { id, store, alt_text?, is_primary?, sort_order? }
export async function PATCH(req: NextRequest) {
  const denied = await sellerSectionGuard("catalog");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    const store: Store = body.store === "governed" ? "governed" : "commerce";
    if (!id) return NextResponse.json({ error: "Media id is required" }, { status: 400 });

    const out = await withPg(async (c) => {
      if (store === "commerce") {
        const cur = await c.query(
          `SELECT m.id, m.catalog_item_id FROM public.commerce_product_media m
             JOIN public.commerce_catalog_items ci ON ci.id = m.catalog_item_id
            WHERE m.id = $1::uuid AND m.tenant_id = $2 AND ci.metadata->>'seller_id' = $3
            LIMIT 1`,
          [id, tenant, sellerId],
        );
        const row = cur.rows[0] as { id: string; catalog_item_id: string } | undefined;
        if (!row) return { error: "Media not found", status: 404 as const };
        if (body.is_primary === true) {
          await c.query(
            `UPDATE public.commerce_product_media SET is_primary = false
              WHERE tenant_id = $1 AND catalog_item_id = $2::uuid`,
            [tenant, row.catalog_item_id],
          );
        }
        const sets: string[] = [];
        const params: unknown[] = [id, tenant];
        const add = (col: string, v: unknown) => { params.push(v); sets.push(`${col} = $${params.length}`); };
        if (body.alt_text !== undefined) add("alt_text", typeof body.alt_text === "string" ? body.alt_text.trim().slice(0, 300) || null : null);
        if (body.is_primary !== undefined) add("is_primary", body.is_primary === true);
        if (body.sort_order !== undefined && Number.isFinite(Number(body.sort_order))) add("sort_order", Math.trunc(Number(body.sort_order)));
        if (sets.length > 0) {
          await c.query(
            `UPDATE public.commerce_product_media SET ${sets.join(", ")} WHERE id = $1::uuid AND tenant_id = $2`,
            params,
          );
        }
        return { ok: true as const };
      }
      const cur = await c.query(
        `SELECT m.id, m.listing_id FROM public.seller_listing_media m
           JOIN public.seller_listings sl ON sl.id = m.listing_id
          WHERE m.id = $1::uuid AND m.tenant_id = $2 AND sl.seller_id = $3::uuid
          LIMIT 1`,
        [id, tenant, sellerId],
      );
      const row = cur.rows[0] as { id: string; listing_id: string } | undefined;
      if (!row) return { error: "Media not found", status: 404 as const };
      if (body.is_primary === true) {
        await c.query(
          `UPDATE public.seller_listing_media SET is_primary = false
            WHERE tenant_id = $1 AND listing_id = $2::uuid`,
          [tenant, row.listing_id],
        );
      }
      const sets: string[] = [];
      const params: unknown[] = [id, tenant];
      const add = (col: string, v: unknown) => { params.push(v); sets.push(`${col} = $${params.length}`); };
      if (body.alt_text !== undefined) add("alt_text", typeof body.alt_text === "string" ? body.alt_text.trim().slice(0, 300) || null : null);
      if (body.is_primary !== undefined) add("is_primary", body.is_primary === true);
      if (body.sort_order !== undefined && Number.isFinite(Number(body.sort_order))) add("sort_order", Math.trunc(Number(body.sort_order)));
      if (sets.length > 0) {
        await c.query(
          `UPDATE public.seller_listing_media SET ${sets.join(", ")} WHERE id = $1::uuid AND tenant_id = $2`,
          params,
        );
      }
      return { ok: true as const };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to update media" },
      { status: 500 },
    );
  }
}

// DELETE — remove one media row the seller owns. Body: { id, store }
export async function DELETE(req: NextRequest) {
  const denied = await sellerSectionGuard("catalog");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id : "";
    const store: Store = body.store === "governed" ? "governed" : "commerce";
    if (!id) return NextResponse.json({ error: "Media id is required" }, { status: 400 });

    const out = await withPg(async (c) => {
      const del = store === "commerce"
        ? await c.query(
            `DELETE FROM public.commerce_product_media m
              USING public.commerce_catalog_items ci
              WHERE m.id = $1::uuid AND m.tenant_id = $2
                AND ci.id = m.catalog_item_id AND ci.metadata->>'seller_id' = $3
              RETURNING m.id`,
            [id, tenant, sellerId],
          )
        : await c.query(
            `DELETE FROM public.seller_listing_media m
              USING public.seller_listings sl
              WHERE m.id = $1::uuid AND m.tenant_id = $2
                AND sl.id = m.listing_id AND sl.seller_id = $3::uuid
              RETURNING m.id`,
            [id, tenant, sellerId],
          );
      if (!del.rows.length) return { error: "Media not found", status: 404 as const };
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "listing.media_removed",
        entityType: "listing_media",
        entityId: id,
        beforeState: { store },
        ipAddress: requestIp(req),
      });
      return { ok: true as const };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to remove media" },
      { status: 500 },
    );
  }
}
