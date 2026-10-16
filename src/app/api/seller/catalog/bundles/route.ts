import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";

export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// /api/seller/catalog/bundles — bundle management over the seller's real
// grouping record. There is no bundle table in the designed schema: the
// catalog subsystem's grouping store is seller_variant_groups (original
// tree, subsystem E), and a bundle is a group the seller designates as
// one — attributes.bundle = true, with its membership in
// attributes.members as { kind: "item" | "listing", id, quantity } and an
// optional combined price in attributes.price. Members must be the
// seller's OWN products (commerce_catalog_items scoped by
// metadata->>'seller_id', the same scoping /api/seller/products uses) or
// the seller's OWN governed listings (seller_listings) — verified
// server-side on every write, never trusted from the client.
//
// The page this replaces could only ever READ a group someone else had
// flagged as a bundle in raw attributes — nothing anywhere could create
// one, so the surface was a permanent empty state. These are the writes.
// ---------------------------------------------------------------------------

interface BundleMember {
  kind: "item" | "listing";
  id: string;
  quantity: number;
}

function parseMembers(raw: unknown): BundleMember[] | null {
  if (!Array.isArray(raw)) return null;
  const out: BundleMember[] = [];
  for (const m of raw) {
    if (!m || typeof m !== "object") return null;
    const r = m as Record<string, unknown>;
    const kind = r.kind === "listing" ? "listing" : r.kind === "item" ? "item" : null;
    const id = typeof r.id === "string" && r.id ? r.id : null;
    const quantity = Number(r.quantity ?? 1);
    if (!kind || !id || !Number.isFinite(quantity) || quantity < 1) return null;
    out.push({ kind, id, quantity: Math.floor(quantity) });
  }
  return out;
}

/** Every member must belong to the signed-in seller. */
async function membersBelongToSeller(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  c: any,
  tenant: string,
  sellerId: string,
  members: BundleMember[],
): Promise<boolean> {
  for (const m of members) {
    const r =
      m.kind === "item"
        ? await c.query(
            `SELECT 1 FROM public.commerce_catalog_items
              WHERE id::text = $1 AND tenant_id = $2 AND metadata->>'seller_id' = $3
              LIMIT 1`,
            [m.id, tenant, sellerId],
          )
        : await c.query(
            `SELECT 1 FROM public.seller_listings
              WHERE id::text = $1 AND tenant_id = $2 AND seller_id = $3::uuid
              LIMIT 1`,
            [m.id, tenant, sellerId],
          );
    if (!r.rows.length) return false;
  }
  return true;
}

function bundleAttributes(members: BundleMember[], price: number | null) {
  return {
    bundle: true,
    type: "bundle",
    members,
    ...(price !== null ? { price } : {}),
  };
}

// GET — the seller's bundles with member names resolved from the real
// product/listing records (a member whose record is gone renders as its
// id, never a fabricated name).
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
      const { rows } = await c.query(
        `SELECT id, name, attributes, created_at, updated_at
           FROM public.seller_variant_groups
          WHERE tenant_id = $1 AND seller_id = $2::uuid
            AND attributes->>'bundle' = 'true'
          ORDER BY updated_at DESC`,
        [tenant, sellerId],
      );
      const groups = rows as Record<string, unknown>[];

      const itemIds = new Set<string>();
      const listingIds = new Set<string>();
      for (const g of groups) {
        const members = parseMembers((g.attributes as Record<string, unknown>)?.members) || [];
        for (const m of members) (m.kind === "item" ? itemIds : listingIds).add(m.id);
      }
      const itemNames = new Map<string, string>();
      const listingNames = new Map<string, string>();
      if (itemIds.size) {
        const r = await c.query(
          `SELECT id::text AS id, name FROM public.commerce_catalog_items
            WHERE tenant_id = $1 AND id::text = ANY($2::text[])`,
          [tenant, [...itemIds]],
        );
        for (const row of r.rows as { id: string; name: string }[]) itemNames.set(row.id, row.name);
      }
      if (listingIds.size) {
        const r = await c.query(
          `SELECT id::text AS id, title FROM public.seller_listings
            WHERE tenant_id = $1 AND id::text = ANY($2::text[])`,
          [tenant, [...listingIds]],
        );
        for (const row of r.rows as { id: string; title: string }[]) listingNames.set(row.id, row.title);
      }

      return groups.map((g) => {
        const attrs = (g.attributes || {}) as Record<string, unknown>;
        const members = (parseMembers(attrs.members) || []).map((m) => ({
          ...m,
          name: (m.kind === "item" ? itemNames : listingNames).get(m.id) || null,
        }));
        return {
          id: g.id,
          name: g.name,
          price: typeof attrs.price === "number" ? attrs.price : null,
          members,
          created_at: g.created_at,
          updated_at: g.updated_at,
        };
      });
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json({ bundles: out });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load bundles" },
      { status: 500 },
    );
  }
}

// POST — create a bundle. Body: { name, members: [{kind, id, quantity}], price? }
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
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const members = parseMembers(body.members);
    const price =
      body.price === null || body.price === undefined || body.price === ""
        ? null
        : Number(body.price);
    if (!name) return NextResponse.json({ error: "A bundle name is required" }, { status: 400 });
    if (!members || members.length < 2) {
      return NextResponse.json(
        { error: "A bundle combines at least two of your products — add another member." },
        { status: 400 },
      );
    }
    if (price !== null && (!Number.isFinite(price) || price < 0)) {
      return NextResponse.json({ error: "Bundle price must be a valid amount" }, { status: 400 });
    }

    const out = await withPg(async (c) => {
      if (!(await membersBelongToSeller(c, tenant, sellerId, members))) {
        return { error: "Every bundle member must be one of your own products or listings", status: 400 as const };
      }
      const ins = await c.query(
        `INSERT INTO public.seller_variant_groups (tenant_id, seller_id, name, attributes)
         VALUES ($1, $2::uuid, $3, $4::jsonb)
         RETURNING id`,
        [tenant, sellerId, name, JSON.stringify(bundleAttributes(members, price))],
      );
      const id = String(ins.rows[0].id);
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "bundle.created",
        entityType: "seller_variant_group",
        entityId: id,
        afterState: { name, members, price },
        ipAddress: requestIp(req),
      });
      return { id };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
    return NextResponse.json({ ok: true, id: out.id });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to create bundle" },
      { status: 500 },
    );
  }
}

// PATCH — edit one of the seller's own bundles.
// Body: { id, name?, members?, price? } (price: null clears it)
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
    if (!id) return NextResponse.json({ error: "Bundle id is required" }, { status: 400 });

    const out = await withPg(async (c) => {
      const cur = await c.query(
        `SELECT id, name, attributes FROM public.seller_variant_groups
          WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid
            AND attributes->>'bundle' = 'true'
          LIMIT 1`,
        [id, tenant, sellerId],
      );
      const row = cur.rows[0] as Record<string, unknown> | undefined;
      if (!row) return { error: "Bundle not found", status: 404 as const };

      const name =
        typeof body.name === "string" && body.name.trim() ? body.name.trim() : String(row.name);
      const attrs = (row.attributes || {}) as Record<string, unknown>;
      let members = parseMembers(attrs.members) || [];
      if (body.members !== undefined) {
        const parsed = parseMembers(body.members);
        if (!parsed || parsed.length < 2) {
          return { error: "A bundle combines at least two of your products", status: 400 as const };
        }
        members = parsed;
      }
      if (!(await membersBelongToSeller(c, tenant, sellerId, members))) {
        return { error: "Every bundle member must be one of your own products or listings", status: 400 as const };
      }
      const price =
        body.price === undefined
          ? typeof attrs.price === "number"
            ? attrs.price
            : null
          : body.price === null || body.price === ""
            ? null
            : Number(body.price);
      if (price !== null && (!Number.isFinite(price) || price < 0)) {
        return { error: "Bundle price must be a valid amount", status: 400 as const };
      }

      await c.query(
        `UPDATE public.seller_variant_groups
            SET name = $4, attributes = $5::jsonb, updated_at = now()
          WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid`,
        [id, tenant, sellerId, name, JSON.stringify(bundleAttributes(members, price))],
      );
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "bundle.updated",
        entityType: "seller_variant_group",
        entityId: id,
        beforeState: { name: row.name, attributes: attrs },
        afterState: { name, members, price },
        ipAddress: requestIp(req),
      });
      return { ok: true as const };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to update bundle" },
      { status: 500 },
    );
  }
}

// DELETE — remove one of the seller's own bundles. Body: { id }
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
    if (!id) return NextResponse.json({ error: "Bundle id is required" }, { status: 400 });

    const out = await withPg(async (c) => {
      const del = await c.query(
        `DELETE FROM public.seller_variant_groups
          WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid
            AND attributes->>'bundle' = 'true'
          RETURNING id`,
        [id, tenant, sellerId],
      );
      if (!del.rows.length) return { error: "Bundle not found", status: 404 as const };
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "bundle.deleted",
        entityType: "seller_variant_group",
        entityId: id,
        ipAddress: requestIp(req),
      });
      return { ok: true as const };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to delete bundle" },
      { status: 500 },
    );
  }
}
