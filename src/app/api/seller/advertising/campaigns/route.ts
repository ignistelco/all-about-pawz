import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";
import {
  ADVERTISING_NOT_GRANTED,
  CAMPAIGN_STATUSES,
  CAMPAIGN_TYPES,
  advertisingCapability,
  advertisingStoreMissing,
  isMissingAdvertisingTable,
} from "@/lib/sellers/advertising";

export const dynamic = "force-dynamic";

// /api/seller/advertising/campaigns (§15.3 / §15.7) — CRUD over the
// seller's OWN rows in public.seller_ad_campaigns (migration 20261103).
// Create and PATCH require the can_advertise grant on
// seller_capabilities — without it the answer is the honest 403 the
// business page states. Listing ownership, when a listing_id is given,
// is verified server-side against the seller's governed listings and
// their own catalog items; a listing that isn't theirs is a 400, never
// silently accepted. DELETE removes own draft campaigns only; ending a
// live campaign goes through PATCH status="ended".

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

export async function GET() {
  const denied = await sellerSectionGuard("advertising");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const out = await withPg(async (c) => {
      const cap = await advertisingCapability(c, tenant, sellerId);
      const res = await c.query(
        `SELECT id, name, campaign_type, status, budget_cents, spent_cents,
                starts_at, ends_at, listing_id, created_at, updated_at
           FROM public.seller_ad_campaigns
          WHERE tenant_id = $1 AND seller_id = $2::uuid
          ORDER BY created_at DESC`,
        [tenant, sellerId],
      );
      return { campaigns: res.rows, canAdvertise: cap.canAdvertise, capability: cap.row };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json(out);
  } catch (e) {
    if (isMissingAdvertisingTable(e)) return advertisingStoreMissing();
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
    const { tenant, sellerId } = sc.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 200) : "";
    if (!name) return NextResponse.json({ error: "Campaign name is required" }, { status: 400 });
    const campaignType = CAMPAIGN_TYPES.includes(body.campaign_type as (typeof CAMPAIGN_TYPES)[number])
      ? (body.campaign_type as string)
      : "sponsored";
    const budgetCents = Number(body.budget_cents);
    if (!Number.isFinite(budgetCents) || budgetCents < 0) {
      return NextResponse.json({ error: "budget_cents must be a non-negative number" }, { status: 400 });
    }
    const startsAt = cleanDate(body.starts_at);
    const endsAt = cleanDate(body.ends_at);
    if (startsAt === undefined && body.starts_at) return NextResponse.json({ error: "starts_at is not a valid date" }, { status: 400 });
    if (endsAt === undefined && body.ends_at) return NextResponse.json({ error: "ends_at is not a valid date" }, { status: 400 });
    const listingId = typeof body.listing_id === "string" && UUID_RE.test(body.listing_id) ? body.listing_id : null;
    if (body.listing_id && !listingId) return NextResponse.json({ error: "listing_id is not a valid id" }, { status: 400 });

    const out = await withPg(async (c) => {
      const cap = await advertisingCapability(c, tenant, sellerId);
      if (!cap.canAdvertise) return { denied: true as const };
      if (listingId && !(await listingBelongsToSeller(c, tenant, sellerId, listingId))) {
        return { badListing: true as const };
      }
      const res = await c.query(
        `INSERT INTO public.seller_ad_campaigns
           (tenant_id, seller_id, name, campaign_type, status, budget_cents, starts_at, ends_at, listing_id)
         VALUES ($1, $2::uuid, $3, $4, 'draft', $5, $6, $7, $8::uuid)
         RETURNING id, name, campaign_type, status, budget_cents, spent_cents,
                   starts_at, ends_at, listing_id, created_at, updated_at`,
        [tenant, sellerId, name, campaignType, Math.floor(budgetCents), startsAt ?? null, endsAt ?? null, listingId],
      );
      const row = res.rows[0] as Record<string, unknown>;
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "campaign.created",
        entityType: "seller_ad_campaigns",
        entityId: String(row.id),
        afterState: { name, campaign_type: campaignType, budget_cents: Math.floor(budgetCents) },
        ipAddress: requestIp(req),
      });
      return { campaign: row };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("denied" in out) return NextResponse.json({ error: ADVERTISING_NOT_GRANTED, code: "advertising_not_granted" }, { status: 403 });
    if ("badListing" in out) return NextResponse.json({ error: "That listing is not one of your listings" }, { status: 400 });
    return NextResponse.json({ ok: true, campaign: out.campaign });
  } catch (e) {
    if (isMissingAdvertisingTable(e)) return advertisingStoreMissing();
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
    const { tenant, sellerId } = sc.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = typeof body.id === "string" && UUID_RE.test(body.id) ? body.id : null;
    if (!id) return NextResponse.json({ error: "A valid campaign id is required" }, { status: 400 });

    const sets: string[] = [];
    const params: unknown[] = [tenant, sellerId, id];
    const after: Record<string, unknown> = {};
    if (typeof body.status === "string") {
      if (!CAMPAIGN_STATUSES.includes(body.status as (typeof CAMPAIGN_STATUSES)[number])) {
        return NextResponse.json({ error: "status must be draft, active, paused, or ended" }, { status: 400 });
      }
      params.push(body.status); sets.push(`status = $${params.length}`); after.status = body.status;
    }
    if (body.budget_cents !== undefined) {
      const b = Number(body.budget_cents);
      if (!Number.isFinite(b) || b < 0) return NextResponse.json({ error: "budget_cents must be a non-negative number" }, { status: 400 });
      params.push(Math.floor(b)); sets.push(`budget_cents = $${params.length}`); after.budget_cents = Math.floor(b);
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
    if (!sets.length) return NextResponse.json({ error: "Nothing to update" }, { status: 400 });

    const out = await withPg(async (c) => {
      const cap = await advertisingCapability(c, tenant, sellerId);
      if (!cap.canAdvertise) return { denied: true as const };
      const res = await c.query(
        `UPDATE public.seller_ad_campaigns SET ${sets.join(", ")}, updated_at = now()
          WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = $3::uuid
          RETURNING id, name, campaign_type, status, budget_cents, spent_cents,
                    starts_at, ends_at, listing_id, created_at, updated_at`,
        params,
      );
      const row = res.rows[0] as Record<string, unknown> | undefined;
      if (!row) return { missing: true as const };
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "campaign.updated",
        entityType: "seller_ad_campaigns",
        entityId: String(row.id),
        afterState: after,
        ipAddress: requestIp(req),
      });
      return { campaign: row };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    if ("denied" in out) return NextResponse.json({ error: ADVERTISING_NOT_GRANTED, code: "advertising_not_granted" }, { status: 403 });
    if ("missing" in out) return NextResponse.json({ error: "Campaign not found" }, { status: 404 });
    return NextResponse.json({ ok: true, campaign: out.campaign });
  } catch (e) {
    if (isMissingAdvertisingTable(e)) return advertisingStoreMissing();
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
    const { tenant, sellerId } = sc.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const id = typeof body.id === "string" && UUID_RE.test(body.id) ? body.id : null;
    if (!id) return NextResponse.json({ error: "A valid campaign id is required" }, { status: 400 });

    const out = await withPg(async (c) => {
      const existing = await c.query(
        `SELECT id, status FROM public.seller_ad_campaigns
          WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = $3::uuid LIMIT 1`,
        [tenant, sellerId, id],
      );
      const row = existing.rows[0] as Record<string, unknown> | undefined;
      if (!row) return { missing: true as const };
      if (row.status !== "draft") return { notDraft: true as const, status: String(row.status) };
      await c.query(
        `DELETE FROM public.seller_ad_campaigns
          WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = $3::uuid`,
        [tenant, sellerId, id],
      );
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "campaign.deleted",
        entityType: "seller_ad_campaigns",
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
    if (isMissingAdvertisingTable(e)) return advertisingStoreMissing();
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to delete campaign" },
      { status: 500 },
    );
  }
}
