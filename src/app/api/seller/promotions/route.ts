import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";

export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// /api/seller/promotions — the seller leg of the one promotions system
// (commerce_promotions).
//
// Seller stamp: migration 20261097 adds commerce_promotions.seller_id.
// Until the parent applies it, the column does not exist, so:
//   GET  — tries the seller-aware SELECT (mine = seller_id = seller);
//          on Postgres error 42703 (undefined_column) it falls back to
//          the legacy seller-less SELECT with mine=false, exactly the
//          behaviour this route shipped with. Other errors surface as
//          they did before (withPg returns null → 503).
//   POST / PATCH — on 42703 they answer an honest 503 ("Seller
//          promotions are being enabled — try again shortly") and
//          NEVER fake a created/updated promotion.
// Note: withPg swallows query errors into a null result, so the 42703 /
// 23505 checks happen INSIDE the withPg callback, where the pg error
// code is still visible.
//
// Real columns (live schema + admin routes): code is NOT NULL and
// UNIQUE per (tenant_id, code) — so a code is optional for the seller
// (derived from the name when omitted, like the admin CMS action), and
// a supplied code is uppercased and conflicts answer 409. Promotion
// types are the admin set: percent_off | amount_off | bogo | set_price.
// ---------------------------------------------------------------------------

const VALID_TYPES = ["percent_off", "amount_off", "bogo", "set_price"] as const;

const NOT_ENABLED = "Seller promotions are being enabled — try again shortly";

function pgCode(e: unknown): string | null {
  return e && typeof e === "object" && "code" in e ? String((e as { code: unknown }).code) : null;
}

function toIso(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const s = String(v).trim();
  if (isNaN(Date.parse(s))) return undefined;
  return new Date(s).toISOString();
}

function optionalNonNegative(v: unknown): number | null | undefined {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return n;
}

/** Uppercase code; derived from the name when the seller omits one. */
function normalizeCode(raw: unknown, name: string): string {
  const given = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (given) return given;
  return (
    name
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "DEAL"
  );
}

const SELECT_COLS = `id, name, code, promotion_type, value, minimum_subtotal,
        maximum_discount, start_at, end_at, usage_limit, usage_count,
        active, is_automatic`;

// GET /api/seller/promotions — tenant campaigns, with `mine` marking
// the signed-in seller's own promotions once the seller_id column is
// applied (see header: pre-migration, mine is honestly false for all).
export async function GET() {
  const denied = await sellerSectionGuard("promotions");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      try {
        const res = await c.query(
          `SELECT ${SELECT_COLS},
                  (seller_id = $2::uuid) AS mine
             FROM public.commerce_promotions
            WHERE tenant_id = $1
            ORDER BY start_at DESC NULLS LAST, name ASC
            LIMIT 100`,
          [tenant, sellerId],
        );
        return { promotions: res.rows };
      } catch (e) {
        if (pgCode(e) !== "42703") throw e;
        // seller_id not applied yet — legacy read, mine honestly false.
        const res = await c.query(
          `SELECT ${SELECT_COLS},
                  false AS mine
             FROM public.commerce_promotions
            WHERE tenant_id = $1
            ORDER BY start_at DESC NULLS LAST, name ASC
            LIMIT 100`,
          [tenant],
        );
        return { promotions: res.rows };
      }
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load promotions" },
      { status: 500 },
    );
  }
}

// POST /api/seller/promotions — create a promotion stamped with the
// signed-in seller. Body: { name, code?, promotion_type?, value,
// minimum_subtotal?, maximum_discount?, start_at?, end_at?,
// usage_limit?, is_automatic?, active? }
export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("promotions");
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
    if (!name) return NextResponse.json({ error: "A promotion name is required" }, { status: 400 });
    const code = normalizeCode(body.code, name);
    const promotionType =
      typeof body.promotion_type === "string" && body.promotion_type
        ? body.promotion_type
        : "percent_off";
    if (!(VALID_TYPES as readonly string[]).includes(promotionType)) {
      return NextResponse.json(
        { error: `promotion_type must be one of: ${VALID_TYPES.join(", ")}` },
        { status: 400 },
      );
    }
    const value = Number(body.value);
    if (!Number.isFinite(value) || value <= 0) {
      return NextResponse.json({ error: "Promotion value must be greater than zero" }, { status: 400 });
    }
    const minimumSubtotal = optionalNonNegative(body.minimum_subtotal);
    if (minimumSubtotal === undefined) {
      return NextResponse.json({ error: "minimum_subtotal must be zero or more" }, { status: 400 });
    }
    const maximumDiscount = optionalNonNegative(body.maximum_discount);
    if (maximumDiscount === undefined) {
      return NextResponse.json({ error: "maximum_discount must be zero or more" }, { status: 400 });
    }
    const startAt = toIso(body.start_at);
    if (startAt === undefined) {
      return NextResponse.json({ error: "start_at is not a valid date" }, { status: 400 });
    }
    const endAt = toIso(body.end_at);
    if (endAt === undefined) {
      return NextResponse.json({ error: "end_at is not a valid date" }, { status: 400 });
    }
    if (startAt && endAt && new Date(endAt).getTime() <= new Date(startAt).getTime()) {
      return NextResponse.json({ error: "end_at must be after start_at" }, { status: 400 });
    }
    let usageLimit: number | null = null;
    if (body.usage_limit !== undefined && body.usage_limit !== null && body.usage_limit !== "") {
      const n = Number(body.usage_limit);
      if (!Number.isFinite(n) || n < 1) {
        return NextResponse.json({ error: "usage_limit must be a positive whole number" }, { status: 400 });
      }
      usageLimit = Math.floor(n);
    }
    const active = body.active !== false;
    const isAutomatic = body.is_automatic === true;

    const out = await withPg(async (c) => {
      try {
        const ins = await c.query(
          `INSERT INTO public.commerce_promotions
             (tenant_id, seller_id, code, name, promotion_type, value,
              minimum_subtotal, maximum_discount, start_at, end_at,
              usage_limit, active, is_automatic, rules, actions)
           VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, '{}'::jsonb, '{}'::jsonb)
           RETURNING id`,
          [
            tenant,
            sellerId,
            code,
            name,
            promotionType,
            value,
            minimumSubtotal,
            maximumDiscount,
            startAt,
            endAt,
            usageLimit,
            active,
            isAutomatic,
          ],
        );
        const id = String(ins.rows[0].id);
        await writeSellerAudit(c, {
          tenantId: tenant,
          sellerId,
          actorType: "seller",
          action: "promotion.created",
          entityType: "commerce_promotion",
          entityId: id,
          afterState: { name, code, promotionType, value, startAt, endAt, usageLimit, active, isAutomatic },
          ipAddress: requestIp(req),
        });
        return { id };
      } catch (e) {
        const code42703 = pgCode(e);
        if (code42703 === "42703") return { error: NOT_ENABLED, status: 503 as const };
        if (code42703 === "23505") {
          return { error: "A promotion with that code already exists — choose a different code.", status: 409 as const };
        }
        throw e;
      }
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
    return NextResponse.json({ ok: true, id: out.id, code });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to create promotion" },
      { status: 500 },
    );
  }
}

// PATCH /api/seller/promotions — edit one of the seller's OWN
// promotions (seller_id = signed-in seller; anyone else's row is a
// 404). Body: { id, name?, value?, start_at?, end_at?, active?,
// minimum_subtotal?, maximum_discount?, usage_limit? }
export async function PATCH(req: NextRequest) {
  const denied = await sellerSectionGuard("promotions");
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
    if (!id) return NextResponse.json({ error: "Promotion id is required" }, { status: 400 });

    const out = await withPg(async (c) => {
      let cur: Record<string, unknown> | undefined;
      try {
        const res = await c.query(
          `SELECT ${SELECT_COLS}
             FROM public.commerce_promotions
            WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid
            LIMIT 1`,
          [id, tenant, sellerId],
        );
        cur = res.rows[0] as Record<string, unknown> | undefined;
      } catch (e) {
        if (pgCode(e) === "42703") return { error: NOT_ENABLED, status: 503 as const };
        throw e;
      }
      if (!cur) return { error: "Promotion not found", status: 404 as const };

      const name =
        body.name !== undefined
          ? typeof body.name === "string"
            ? body.name.trim()
            : ""
          : String(cur.name);
      if (!name) return { error: "A promotion name is required", status: 400 as const };

      let value = Number(cur.value);
      if (body.value !== undefined) {
        value = Number(body.value);
        if (!Number.isFinite(value) || value <= 0) {
          return { error: "Promotion value must be greater than zero", status: 400 as const };
        }
      }
      const startAt = body.start_at !== undefined ? toIso(body.start_at) : (cur.start_at as string | null) ?? null;
      if (startAt === undefined) return { error: "start_at is not a valid date", status: 400 as const };
      const endAt = body.end_at !== undefined ? toIso(body.end_at) : (cur.end_at as string | null) ?? null;
      if (endAt === undefined) return { error: "end_at is not a valid date", status: 400 as const };
      if (startAt && endAt && new Date(endAt).getTime() <= new Date(startAt).getTime()) {
        return { error: "end_at must be after start_at", status: 400 as const };
      }
      const minimumSubtotal =
        body.minimum_subtotal !== undefined
          ? optionalNonNegative(body.minimum_subtotal)
          : cur.minimum_subtotal != null
            ? Number(cur.minimum_subtotal)
            : null;
      if (minimumSubtotal === undefined) {
        return { error: "minimum_subtotal must be zero or more", status: 400 as const };
      }
      const maximumDiscount =
        body.maximum_discount !== undefined
          ? optionalNonNegative(body.maximum_discount)
          : cur.maximum_discount != null
            ? Number(cur.maximum_discount)
            : null;
      if (maximumDiscount === undefined) {
        return { error: "maximum_discount must be zero or more", status: 400 as const };
      }
      let usageLimit: number | null =
        cur.usage_limit != null ? Number(cur.usage_limit) : null;
      if (body.usage_limit !== undefined) {
        if (body.usage_limit === null || body.usage_limit === "") {
          usageLimit = null;
        } else {
          const n = Number(body.usage_limit);
          if (!Number.isFinite(n) || n < 1) {
            return { error: "usage_limit must be a positive whole number", status: 400 as const };
          }
          usageLimit = Math.floor(n);
        }
      }
      const active = body.active !== undefined ? body.active === true : cur.active === true;

      try {
        await c.query(
          `UPDATE public.commerce_promotions
              SET name = $4, value = $5, minimum_subtotal = $6,
                  maximum_discount = $7, start_at = $8, end_at = $9,
                  usage_limit = $10, active = $11
            WHERE id = $1::uuid AND tenant_id = $2 AND seller_id = $3::uuid`,
          [id, tenant, sellerId, name, value, minimumSubtotal, maximumDiscount, startAt, endAt, usageLimit, active],
        );
      } catch (e) {
        if (pgCode(e) === "42703") return { error: NOT_ENABLED, status: 503 as const };
        throw e;
      }
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "promotion.updated",
        entityType: "commerce_promotion",
        entityId: id,
        beforeState: { name: cur.name, value: cur.value, active: cur.active },
        afterState: { name, value, startAt, endAt, usageLimit, active },
        ipAddress: requestIp(req),
      });
      return { ok: true as const };
    });

    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to update promotion" },
      { status: 500 },
    );
  }
}
