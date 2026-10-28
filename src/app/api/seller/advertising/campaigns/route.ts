import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { getCurrentUser } from "@/lib/auth/server";
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";
import {
  ADVERTISING_NOT_GRANTED,
  advertisingCapability,
} from "@/lib/sellers/advertising";

export const dynamic = "force-dynamic";

// /api/seller/advertising/campaigns (§15.3 / §15.7) — the SELLER
// DOOR onto the Ads v2 subsystem. Since the Ads v2 rebuild this
// route no longer keeps a private campaign store: a granted
// seller's campaigns ARE ad_campaigns rows owned by the advertiser
// account (ad_advertisers) of their signed-in user — the same rows
// the Ad Center (/ads) creates and serves from. The seller shell
// keeps what is seller-specific: the section guard, the
// can_advertise capability (an enrollment/verification lever — the
// door stays shut until the grant exists, and a SUSPENDED advertiser
// cannot launch from anywhere), and the seller audit trail.
//
// Field mapping for the seller pages' contract: campaign_type <-
// the campaign's delivery tier code; budget_cents <-> the daily
// budget cap; spent_cents <- lifetime spend. listing_id is still
// ownership-verified when supplied, but v2 campaigns promote
// listings through their creatives (built in the Ad Center wizard),
// so it is not stored on the campaign — see the step-5 remainder in
// the Ads v2 report.

const ID_RE = /^\d+$/;

function cleanDate(v: unknown): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  if (typeof v !== "string") return undefined;
  const d = new Date(v);
  return isNaN(d.getTime()) ? undefined : d.toISOString();
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function listingBelongsToSeller(c: any, tenant: string, sellerId: string, listingId: string) {
  const governed = await c.query(
    `SELECT 1 FROM public.seller_listings
      WHERE id::text = $1 AND tenant_id = $2 AND seller_id = $3::uuid LIMIT 1`,
    [listingId, tenant, sellerId],
  );
  if (governed.rows.length) return true;
  const own = await c.query(
    `SELECT 1 FROM public.commerce_catalog_items
      WHERE id::text = $1 AND tenant_id = $2 AND metadata->>'seller_id' = $3 LIMIT 1`,
    [listingId, tenant, sellerId],
  );
  return own.rows.length > 0;
}

const CAMPAIGN_SELECT = `
  SELECT c.id::text AS id, c.name, t.code AS campaign_type, c.status,
         c.daily_budget_cents AS budget_cents,
         c.lifetime_spend_cents AS spent_cents,
         c.starts_at, c.ends_at, NULL::uuid AS listing_id,
         c.created_at, c.updated_at
    FROM public.ad_campaigns c
    JOIN public.ad_tiers t ON t.id = c.tier_id`;

// Get-or-create the caller's advertiser row (K1: the row IS the
// upgrade) inside the caller's transaction client.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function ensureAdvertiser(c: any, userId: string, displayName: string) {
  await c.query(
    `INSERT INTO public.ad_advertisers (user_id, display_name)
     VALUES ($1::uuid, $2)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId, displayName],
  );
  const res = await c.query(
    `SELECT id::text AS id, status FROM public.ad_advertisers WHERE user_id = $1::uuid LIMIT 1`,
    [userId],
  );
  return res.rows[0] as { id: string; status: string } | undefined;
}

export async function GET() {
  const denied = await sellerSectionGuard("advertising");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const { tenant, sellerId } = sc.ctx;
    const out = await withPg(async (c) => {
      const cap = await advertisingCapability(c, tenant, sellerId, user.id);
      if (!cap.canAdvertise) return { campaigns: [], canAdvertise: false, capability: cap.row };
      const advertiser = await ensureAdvertiser(
        c,
        String(user.id),
        String(sc.ctx.seller?.display_name ?? sc.ctx.seller?.legal_name ?? "Advertiser"),
      );
      if (!advertiser) return { campaigns: [], canAdvertise: true, capability: cap.row };
      const res = await c.query(
        `${CAMPAIGN_SELECT} WHERE c.advertiser_id = $1 ORDER BY c.created_at DESC`,
        [advertiser.id],
      );
      return { campaigns: res.rows, canAdvertise: true, capability: cap.row };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load campaigns" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("advertising");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const { tenant, sellerId } = sc.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 200) : "";
    if (!name) return NextResponse.json({ error: "Campaign name is required" }, { status: 400 });
    const budgetCents = Number(body.budget_cents);
    if (!Number.isFinite(budgetCents) || budgetCents < 0) {
      return NextResponse.json({ error: "budget_cents must be a non-negative number" }, { status: 400 });
    }
    const startsAt = cleanDate(body.starts_at);
    const endsAt = cleanDate(body.ends_at);
    if (startsAt === undefined && body.starts_at) return NextResponse.json({ error: "starts_at is not a valid date" }, { status: 400 });
    if (endsAt === undefined && body.ends_at) return NextResponse.json({ error: "ends_at is not a valid date" }, { status: 400 });
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const listingId = typeof body.listing_id === "string" && UUID_RE.test(body.listing_id) ? body.listing_id : null;
    if (body.listing_id && !listingId) return NextResponse.json({ error: "listing_id is not a valid id" }, { status: 400 });

    const out = await withPg(async (c) => {
      const cap = await advertisingCapability(c, tenant, sellerId, user.id);
      if (!cap.canAdvertise) return { denied: true as const };
      if (listingId && !(await listingBelongsToSeller(c, tenant, sellerId, listingId))) {
        return { badListing: true as const };
      }
      const advertiser = await ensureAdvertiser(
        c,
        String(user.id),
        String(sc.ctx.seller?.display_name ?? sc.ctx.seller?.legal_name ?? "Advertiser"),
      );
      if (!advertiser) return { failed: true as const };
      if (advertiser.status === "suspended") return { suspended: true as const };
      // A door-created campaign starts as a bare DRAFT on the
      // default paid tier (silver); placements, categories, and
      // creatives are completed in the Ad Center wizard, and launch
      // (with rate snapshots) happens there too.
      const starts = startsAt ?? new Date().toISOString();
      const ends = endsAt ?? new Date(Date.now() + 30 * 86400_000).toISOString();
      const tier = await c.query(`SELECT id FROM public.ad_tiers WHERE code = 'silver' LIMIT 1`);
      const res = await c.query(
        `INSERT INTO public.ad_campaigns
           (advertiser_id, tier_id, name, status, starts_at, ends_at, daily_budget_cents)
         VALUES ($1, $2, $3, 'draft', $4, $5, $6)
         RETURNING id::text AS id`,
        [advertiser.id, tier.rows[0].id, name, starts, ends, Math.floor(budgetCents)],
      );
      const newId = (res.rows[0] as { id: string }).id;
      await c.query(
        `INSERT INTO public.ad_campaign_groups (campaign_id, name, status)
         VALUES ($1, 'Group 1', 'active')`,
        [newId],
      );
      await c.query(
        `INSERT INTO public.ad_campaign_targeting (campaign_id) VALUES ($1)`,
        [newId],
      );
      const row = await c.query(`${CAMPAIGN_SELECT} WHERE c.id = $1`, [newId]);
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "campaign.created",
        entityType: "ad_campaigns",
        entityId: newId,
        afterState: { name, daily_budget_cents: Math.floor(budgetCents) },
        ipAddress: requestIp(req),
      });
      return { campaign: row.rows[0] as Record<string, unknown> };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("denied" in out) return NextResponse.json({ error: ADVERTISING_NOT_GRANTED, code: "advertising_not_granted" }, { status: 403 });
    if ("badListing" in out) return NextResponse.json({ error: "That listing is not one of your listings" }, { status: 400 });
    if ("suspended" in out) return NextResponse.json({ error: "This advertiser account is suspended.", code: "advertiser_suspended" }, { status: 403 });
    if ("failed" in out) return NextResponse.json({ error: "Could not activate the advertiser account" }, { status: 500 });
    return NextResponse.json({ ok: true, campaign: out.campaign });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to create campaign" },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  const denied = await sellerSectionGuard("advertising");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const { tenant, sellerId } = sc.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = typeof body.id === "string" && ID_RE.test(body.id) ? body.id : null;
    if (!id) return NextResponse.json({ error: "A valid campaign id is required" }, { status: 400 });

    const sets: string[] = [];
    const params: unknown[] = [];
    const after: Record<string, unknown> = {};
    let statusMove: string | null = null;
    if (typeof body.status === "string") {
      if (!["active", "paused", "ended"].includes(body.status)) {
        return NextResponse.json({ error: "status must be active, paused, or ended" }, { status: 400 });
      }
      statusMove = body.status;
    }
    if (body.budget_cents !== undefined) {
      const b = Number(body.budget_cents);
      if (!Number.isFinite(b) || b < 0) return NextResponse.json({ error: "budget_cents must be a non-negative number" }, { status: 400 });
      params.push(Math.floor(b)); sets.push(`daily_budget_cents = $${params.length}`); after.budget_cents = Math.floor(b);
    }
    if (typeof body.name === "string" && body.name.trim()) {
      params.push(body.name.trim().slice(0, 200)); sets.push(`name = $${params.length}`); after.name = params[params.length - 1];
    }
    for (const f of ["starts_at", "ends_at"] as const) {
      if (body[f] !== undefined) {
        const v = cleanDate(body[f]);
        if (v === undefined) return NextResponse.json({ error: `${f} is not a valid date` }, { status: 400 });
        params.push(v); sets.push(`${f} = $${params.length}`); after[f] = v;
      }
    }
    if (!sets.length && !statusMove) return NextResponse.json({ error: "Nothing to update" }, { status: 400 });

    const out = await withPg(async (c) => {
      const cap = await advertisingCapability(c, tenant, sellerId, user.id);
      if (!cap.canAdvertise) return { denied: true as const };
      const advertiser = await ensureAdvertiser(
        c,
        String(user.id),
        String(sc.ctx.seller?.display_name ?? sc.ctx.seller?.legal_name ?? "Advertiser"),
      );
      if (!advertiser) return { missing: true as const };
      const cur = await c.query(
        `SELECT status FROM public.ad_campaigns WHERE id = $1 AND advertiser_id = $2 LIMIT 1`,
        [id, advertiser.id],
      );
      const current = cur.rows[0] as { status: string } | undefined;
      if (!current) return { missing: true as const };
      if (statusMove) {
        // Lifecycle moves the door supports directly. Anything that
        // needs launch (rate snapshots, preflight) goes to the Ad
        // Center — the door says so instead of faking it.
        if (statusMove === "paused" && current.status !== "active") {
          return { badMove: true as const, msg: `Only an active campaign can pause — this one is ${current.status}.` };
        }
        if (statusMove === "active") {
          if (current.status !== "paused") {
            return { badMove: true as const, msg: "Only a paused campaign resumes here. Launch and review happen in the Ad Center." };
          }
          const rates = await c.query(
            `SELECT 1 FROM public.ad_campaign_rates WHERE campaign_id = $1 LIMIT 1`,
            [id],
          );
          if (!rates.rows.length) {
            return { badMove: true as const, msg: "This campaign has never launched, so there is nothing to resume. Launch it in the Ad Center." };
          }
          if (advertiser.status === "suspended") return { suspended: true as const };
        }
        if (statusMove === "ended" && current.status === "ended") {
          return { badMove: true as const, msg: "This campaign has already ended." };
        }
        params.push(statusMove); sets.push(`status = $${params.length}`); after.status = statusMove;
      }
      const res = await c.query(
        `UPDATE public.ad_campaigns SET ${sets.join(", ")}, updated_at = now()
          WHERE id = $${params.length + 1} AND advertiser_id = $${params.length + 2}
          RETURNING id::text AS id`,
        [...params, id, advertiser.id],
      );
      if (!res.rows.length) return { missing: true as const };
      const row = await c.query(`${CAMPAIGN_SELECT} WHERE c.id = $1`, [id]);
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "campaign.updated",
        entityType: "ad_campaigns",
        entityId: id,
        afterState: after,
        ipAddress: requestIp(req),
      });
      return { campaign: row.rows[0] as Record<string, unknown> };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("denied" in out) return NextResponse.json({ error: ADVERTISING_NOT_GRANTED, code: "advertising_not_granted" }, { status: 403 });
    if ("suspended" in out) return NextResponse.json({ error: "This advertiser account is suspended.", code: "advertiser_suspended" }, { status: 403 });
    if ("badMove" in out) return NextResponse.json({ error: out.msg }, { status: 400 });
    if ("missing" in out) return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    return NextResponse.json({ ok: true, campaign: out.campaign });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to update campaign" },
      { status: 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  const denied = await sellerSectionGuard("advertising");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const user = await getCurrentUser();
    if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    const { tenant, sellerId } = sc.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = typeof body.id === "string" && ID_RE.test(body.id) ? body.id : null;
    if (!id) return NextResponse.json({ error: "A valid campaign id is required" }, { status: 400 });

    const out = await withPg(async (c) => {
      const advertiser = await ensureAdvertiser(
        c,
        String(user.id),
        String(sc.ctx.seller?.display_name ?? sc.ctx.seller?.legal_name ?? "Advertiser"),
      );
      if (!advertiser) return { missing: true as const };
      const existing = await c.query(
        `SELECT id, status FROM public.ad_campaigns
          WHERE id = $1 AND advertiser_id = $2 LIMIT 1`,
        [id, advertiser.id],
      );
      const row = existing.rows[0] as Record<string, unknown> | undefined;
      if (!row) return { missing: true as const };
      if (row.status !== "draft") return { notDraft: true as const, status: String(row.status) };
      // Children (placements, categories, targeting, groups,
      // creatives, assets) cascade from ad_campaigns.
      await c.query(`DELETE FROM public.ad_campaigns WHERE id = $1`, [id]);
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "campaign.deleted",
        entityType: "ad_campaigns",
        entityId: id,
        beforeState: { status: String(row.status) },
        ipAddress: requestIp(req),
      });
      return { deleted: true as const };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("missing" in out) return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    if ("notDraft" in out) {
      return NextResponse.json(
        { error: `Only draft campaigns can be deleted — this campaign is ${out.status}. End it instead (PATCH status to "ended").` },
        { status: 400 },
      );
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to delete campaign" },
      { status: 500 },
    );
  }
}
