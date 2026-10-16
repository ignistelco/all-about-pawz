import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";

export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// /api/seller/catalog/variants — create/edit/delete for variant groups.
//
// Variant groups live in the same grouping store as bundles,
// seller_variant_groups. A bundle is a group with attributes.bundle=true
// (see /api/seller/catalog/bundles); a variant group is the same store
// WITHOUT that flag. This route therefore guards every read and write
// with `attributes->>'bundle' IS DISTINCT FROM 'true'` so it can never
// surface or touch a bundle group, and the bundles route's `= 'true'`
// guard keeps it from touching these.
//
// Data model (attributes jsonb):
//   { type: "variants",
//     axes: [{ name, values: string[] }],
//     members: [{ kind: "item" | "listing", id,
//                 values: { [axisName]: string } }] }
// A variant group links the seller's OWN listings/items that differ by
// the axes. Members are verified server-side on every write, exactly
// like bundle members — never trusted from the client.
// ---------------------------------------------------------------------------

interface VariantAxis {
  name: string;
  values: string[];
}

interface VariantMember {
  kind: "item" | "listing";
  id: string;
  values: Record<string, string>;
}

function parseAxes(raw: unknown): VariantAxis[] | null {
  if (!Array.isArray(raw)) return null;
  const out: VariantAxis[] = [];
  const seen = new Set<string>();
  for (const a of raw) {
    if (!a || typeof a !== "object") return null;
    const r = a as Record<string, unknown>;
    const name = typeof r.name === "string" ? r.name.trim() : "";
    if (!name || seen.has(name)) return null;
    seen.add(name);
    const values = Array.isArray(r.values)
      ? r.values.filter((v): v is string => typeof v === "string" && v.trim() !== "").map((v) => v.trim())
      : [];
    if (values.length === 0) return null;
    out.push({ name, values: [...new Set(values)] });
  }
  return out;
}

function parseMembers(raw: unknown, axes: VariantAxis[]): VariantMember[] | null {
  if (!Array.isArray(raw)) return null;
  const out: VariantMember[] = [];
  for (const m of raw) {
    if (!m || typeof m !== "object") return null;
    const r = m as Record<string, unknown>;
    const kind = r.kind === "listing" ? "listing" : r.kind === "item" ? "item" : null;
    const id = typeof r.id === "string" && r.id ? r.id : null;
    if (!kind || !id) return null;
    const rawValues =
      r.values && typeof r.values === "object" ? (r.values as Record<string, unknown>) : {};
    const values: Record<string, string> = {};
    for (const axis of axes) {
      const v = rawValues[axis.name];
      if (typeof v !== "string" || !v.trim()) return null;
      if (!axis.values.includes(v.trim())) return null;
      values[axis.name] = v.trim();
    }
    out.push({ kind, id, values });
  }
  return out;
}

function validateGroup(
  axesRaw: unknown,
  membersRaw: unknown,
): { axes: VariantAxis[]; members: VariantMember[] } | { error: string } {
  const axes = parseAxes(axesRaw);
  if (!axes || axes.length < 1) {
    return { error: "A variant group needs at least one axis (e.g. Size) with at least one value." };
  }
  const members = parseMembers(membersRaw, axes);
  if (!members || members.length < 2) {
    return {
      error:
        "A variant group links at least two of your products or listings, and every member needs a value for every axis.",
    };
  }
  const seen = new Set<string>();
  for (const m of members) {
    const key = `${m.kind}:${m.id}`;
    if (seen.has(key)) return { error: "Each product or listing can only appear once in a group." };
    seen.add(key);
  }
  return { axes, members };
}

/** Every member must belong to the signed-in seller. */
async function membersBelongToSeller(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  c: any,
  tenant: string,
  sellerId: string,
  members: VariantMember[],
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

function variantAttributes(axes: VariantAxis[], members: VariantMember[]) {
  return { type: "variants", axes, members };
}

// GET — the seller's non-bundle variant groups with member names
// resolved from the real product/listing records (a member whose record
// is gone renders as its id, never a fabricated name).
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
            AND attributes->>'bundle' IS DISTINCT FROM 'true'
          ORDER BY updated_at DESC`,
        [tenant, sellerId],
      );
      const groups = rows as Record<string, unknown>[];

      const itemIds = new Set<string>();
      const listingIds = new Set<string>();
      for (const g of groups) {
        const attrs = (g.attributes || {}) as Record<string, unknown>;
        const rawMembers = Array.isArray(attrs.members) ? attrs.members : [];
        for (const raw of rawMembers) {
          if (!raw || typeof raw !== "object") continue;
          const m = raw as Record<string, unknown>;
          if (typeof m.id !== "string" || !m.id) continue;
          (m.kind === "listing" ? listingIds : itemIds).add(m.id);
        }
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
        const axes = parseAxes(attrs.axes) || [];
        // Groups written by this route parse strictly; a legacy group
        // whose members carry no per-axis values still lists its members
        // by name rather than disappearing.
        const parsed = parseMembers(attrs.members, axes);
        const members = parsed
          ? parsed.map((m) => ({
              ...m,
              name: (m.kind === "item" ? itemNames : listingNames).get(m.id) || null,
            }))
          : (Array.isArray(attrs.members) ? attrs.members : [])
              .filter(
                (m): m is Record<string, unknown> =>
                  !!m && typeof m === "object" && typeof (m as Record<string, unknown>).id === "string",
              )
              .map((m) => {
                const kind = m.kind === "listing" ? "listing" : "item";
                const mid = String(m.id);
                return {
                  kind: kind as "item" | "listing",
                  id: mid,
                  values: {} as Record<string, string>,
                  name: (kind === "item" ? itemNames : listingNames).get(mid) || null,
                };
              });
        return {
          id: g.id,
          name: g.name,
          axes,
          members,
          created_at: g.created_at,
          updated_at: g.updated_at,
        };
      });
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json({ variantGroups: out });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load variant groups" },
      { status: 500 },
    );
  }
}

// POST — create a variant group.
// Body: { name, axes: [{name, values}], members: [{kind, id, values}] }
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
    if (!name) return NextResponse.json({ error: "A variant group name is required" }, { status: 400 });
    const validated = validateGroup(body.axes, body.members);
    if ("error" in validated) return NextResponse.json({ error: validated.error }, { status: 400 });
    const { axes, members } = validated;

    const out = await withPg(async (c) => {
      if (!(await membersBelongToSeller(c, tenant, sellerId, members))) {
        return { error: "Every group member must be one of your own products or listings", status: 400 as const };
      }
      const ins = await c.query(
        `INSERT INTO public.seller_variant_groups (tenant_id, seller_id, name, attributes)
         VALUES ($1, $2::uuid, $3, $4::jsonb)
         RETURNING id`,
        [tenant, sellerId, name, JSON.stringify(variantAttributes(axes, members))],
      );
      const id = String(ins.rows[0].id);
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "variant_group.created",
        entityType: "seller_variant_group",
        entityId: id,
        afterState: { name, axes, members },
        ipAddress: requestIp(req),
      });
      return { id };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
    return NextResponse.json({ ok: true, id: out.id });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to create variant group" },
      { status: 500 },
    );
  }
}

// PATCH — edit one of the seller's own non-bundle variant groups.
// Body: { id, name?, axes?, members? } (axes/members validated together:
// a supplied member set is checked against the effective axes).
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
    if (!id) return NextResponse.json({ error: "Variant group id is required" }, { status: 400 });

    const out = await withPg(async (c) => {
      const cur = await c.query(
        `SELECT id, name, attributes FROM public.seller_variant_groups
          WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid
            AND attributes->>'bundle' IS DISTINCT FROM 'true'
          LIMIT 1`,
        [id, tenant, sellerId],
      );
      const row = cur.rows[0] as Record<string, unknown> | undefined;
      if (!row) return { error: "Variant group not found", status: 404 as const };

      const name =
        typeof body.name === "string" && body.name.trim() ? body.name.trim() : String(row.name);
      const attrs = (row.attributes || {}) as Record<string, unknown>;
      const validated = validateGroup(
        body.axes !== undefined ? body.axes : attrs.axes,
        body.members !== undefined ? body.members : attrs.members,
      );
      if ("error" in validated) return { error: validated.error, status: 400 as const };
      const { axes, members } = validated;

      if (!(await membersBelongToSeller(c, tenant, sellerId, members))) {
        return { error: "Every group member must be one of your own products or listings", status: 400 as const };
      }

      await c.query(
        `UPDATE public.seller_variant_groups
            SET name = $4, attributes = $5::jsonb, updated_at = now()
          WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid
            AND attributes->>'bundle' IS DISTINCT FROM 'true'`,
        [id, tenant, sellerId, name, JSON.stringify(variantAttributes(axes, members))],
      );
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "variant_group.updated",
        entityType: "seller_variant_group",
        entityId: id,
        beforeState: { name: row.name, attributes: attrs },
        afterState: { name, axes, members },
        ipAddress: requestIp(req),
      });
      return { ok: true as const };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to update variant group" },
      { status: 500 },
    );
  }
}

// DELETE — remove one of the seller's own non-bundle variant groups.
// Body: { id }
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
    if (!id) return NextResponse.json({ error: "Variant group id is required" }, { status: 400 });

    const out = await withPg(async (c) => {
      const del = await c.query(
        `DELETE FROM public.seller_variant_groups
          WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid
            AND attributes->>'bundle' IS DISTINCT FROM 'true'
          RETURNING id`,
        [id, tenant, sellerId],
      );
      if (!del.rows.length) return { error: "Variant group not found", status: 404 as const };
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "variant_group.deleted",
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
      { error: e instanceof Error ? e.message : "Failed to delete variant group" },
      { status: 500 },
    );
  }
}
