import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";
import {
  advertisingCapability,
  advertisingStoreMissing,
  isMissingAdvertisingTable,
} from "@/lib/sellers/advertising";

export const dynamic = "force-dynamic";

// GET /api/seller/advertising (§15.1) — the seller's advertising overview
// payload: capability standing (seller_capabilities), their enrollment
// request (seller_advertising_enrollments, migration 20261104), their
// campaigns (seller_ad_campaigns, migration 20261103), and their sales
// rewards (seller_sales_rewards, migration 20261104). All seller-scoped
// via sellerContext; the client never supplies a seller id.
//
// POST { action: "enroll" } (§15.2) — creates the enrollment row (or
// returns the existing one — idempotent). NO capability grant is
// required: the enrollment IS the request for the grant. The grant
// itself stays a platform decision on seller_capabilities.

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
      const [enrollmentRes, campaignsRes, rewardsRes] = await Promise.all([
        c.query(
          `SELECT id, status, note, created_at, updated_at
             FROM public.seller_advertising_enrollments
            WHERE tenant_id = $1 AND seller_id = $2::uuid LIMIT 1`,
          [tenant, sellerId],
        ),
        c.query(
          `SELECT id, name, campaign_type, status, budget_cents, spent_cents,
                  starts_at, ends_at, listing_id, created_at, updated_at
             FROM public.seller_ad_campaigns
            WHERE tenant_id = $1 AND seller_id = $2::uuid
            ORDER BY created_at DESC`,
          [tenant, sellerId],
        ),
        c.query(
          `SELECT id, reward_type, amount_cents, status, reason, created_at
             FROM public.seller_sales_rewards
            WHERE tenant_id = $1 AND seller_id = $2::uuid
            ORDER BY created_at DESC`,
          [tenant, sellerId],
        ),
      ]);
      return {
        capability: cap.row,
        canAdvertise: cap.canAdvertise,
        enrollment: enrollmentRes.rows[0] || null,
        campaigns: campaignsRes.rows,
        rewards: rewardsRes.rows,
      };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json(out);
  } catch (e) {
    if (isMissingAdvertisingTable(e)) return advertisingStoreMissing();
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load advertising" },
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
    if (body.action !== "enroll") {
      return NextResponse.json({ error: 'Only action "enroll" is supported' }, { status: 400 });
    }
    const note = typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 500) : null;

    const out = await withPg(async (c) => {
      const existing = await c.query(
        `SELECT id, status, note, created_at, updated_at
           FROM public.seller_advertising_enrollments
          WHERE tenant_id = $1 AND seller_id = $2::uuid LIMIT 1`,
        [tenant, sellerId],
      );
      if (existing.rows[0]) return { enrollment: existing.rows[0], created: false };
      const res = await c.query(
        `INSERT INTO public.seller_advertising_enrollments (tenant_id, seller_id, status, note)
         VALUES ($1, $2::uuid, 'pending', $3)
         ON CONFLICT (tenant_id, seller_id) DO NOTHING
         RETURNING id, status, note, created_at, updated_at`,
        [tenant, sellerId, note],
      );
      const row = res.rows[0] as Record<string, unknown> | undefined;
      if (!row) {
        const again = await c.query(
          `SELECT id, status, note, created_at, updated_at
             FROM public.seller_advertising_enrollments
            WHERE tenant_id = $1 AND seller_id = $2::uuid LIMIT 1`,
          [tenant, sellerId],
        );
        return { enrollment: again.rows[0] || null, created: false };
      }
      await writeSellerAudit(c, {
        tenantId: tenant,
        sellerId,
        actorType: "seller",
        action: "advertising.enrollment_requested",
        entityType: "seller_advertising_enrollments",
        entityId: String(row.id),
        afterState: { status: row.status },
        ipAddress: requestIp(req),
      });
      return { enrollment: row, created: true };
    });
    if (!out) return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    return NextResponse.json({ ok: true, ...out });
  } catch (e) {
    if (isMissingAdvertisingTable(e)) return advertisingStoreMissing();
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to enroll" },
      { status: 500 },
    );
  }
}
