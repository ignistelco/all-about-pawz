import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError, scopedRows } from "@/lib/sellers/api-context";
import { computeSellerMetrics, ensureAnalyticsDefinitions } from "@/lib/analytics/platform";
import { searchStats } from "@/lib/analytics/search-stats";
import { writeSellerAudit, requestIp } from "@/lib/sellers/audit";

export const dynamic = "force-dynamic";

// GET /api/seller/analytics — the seller's analytics record: metric facts
// (seller_metric_facts), generated insights, saved report definitions and
// their runs. The metric-facts/KPI writer is computeSellerMetrics
// (src/lib/analytics/platform.ts): it computes sales/pricing/inventory/
// carrier/regional facts and the §11 KPI snapshots from the seller's real
// stores. It runs admin-side (POST /api/admin/analytics/sellers) and
// seller-side via POST here with { action: "compute" } (below).
export async function GET() {
  const denied = await sellerSectionGuard("analytics");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const out = await withPg(async (c) => {
      const [facts, insights, definitions, runs, search] = await Promise.all([
        scopedRows(c, "seller_metric_facts", sellerId, "measured_at DESC"),
        scopedRows(c, "seller_insights", sellerId),
        scopedRows(c, "seller_report_definitions", sellerId),
        scopedRows(c, "seller_report_runs", sellerId),
        // Store-wide search record (public.search_events, written by the
        // shop header search). Events carry NO seller attribution — the
        // query, a result count, and the clicked result's href only — so
        // this block is labeled store-wide wherever it renders; it is
        // never presented as this seller's own searches.
        searchStats(c, tenant),
      ]);
      return { facts, insights, definitions, runs, search };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json(out);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to load analytics" },
      { status: 500 },
    );
  }
}

const RANGE_DAYS: Record<string, number> = { "7d": 7, "30d": 30, "90d": 90, "12m": 365 };
const REPORT_TYPES = [
  "sales", "orders", "inventory", "payouts", "returns", "traffic",
  "catalog", "pricing", "assortment", "fulfillment",
] as const;

// POST /api/seller/analytics — run a report now. Creates the definition
// (first use) and a run row, computes the summary from the seller's real
// rows, and closes the run as completed with finished_at set. 'traffic'
// reads the storefront's analytics_events, attributed to the seller
// through the events' items (census fix, 2026-10-23 — the same
// attribution computeSellerMetrics writes traffic facts with).
export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("analytics");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    // { action: "compute" } — the seller-reachable measurement run:
    // recomputes THIS seller's metric facts + KPI snapshots from their
    // real stores (computeSellerMetrics scoped to the signed-in seller),
    // seeds any missing metric/KPI definitions for the tenant, and
    // audits the run. Idempotent per day (a rerun replaces today's
    // facts/snapshots). Rates over a zero attributed-order denominator
    // are not written — see the lib's derivation notes.
    if (body.action === "compute") {
      const computed = await withPg(async (c) => {
        const seeded = await ensureAnalyticsDefinitions(c, tenant);
        const result = await computeSellerMetrics(c, tenant, { sellerId });
        await writeSellerAudit(c, {
          tenantId: tenant,
          sellerId,
          actorId: null,
          actorType: "seller",
          action: "analytics.kpi_compute",
          entityType: "seller_kpi",
          entityId: null,
          afterState: {
            sellersComputed: result.sellersComputed,
            factsWritten: result.factsWritten,
            snapshotsWritten: result.snapshotsWritten,
            seededConfiguration: seeded,
            trigger: "seller",
          },
          ipAddress: requestIp(req),
        });
        return result;
      });
      if (!computed) {
        return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
      }
      return NextResponse.json({ ok: true, action: "compute", ...computed });
    }

    const reportType = typeof body.report_type === "string" ? body.report_type : "";
    const range = typeof body.date_range === "string" ? body.date_range : "30d";
    if (!REPORT_TYPES.includes(reportType as (typeof REPORT_TYPES)[number])) {
      return NextResponse.json({ error: "Unknown report_type" }, { status: 400 });
    }
    const days = RANGE_DAYS[range] ?? 30;

    const out = await withPg(async (c) => {
      const name = `${reportType[0].toUpperCase()}${reportType.slice(1)} report — last ${days} days`;
      const defIns = await c.query(
        `INSERT INTO public.seller_report_definitions
           (tenant_id, seller_id, name, report_type, definition)
         VALUES ($1, $2::uuid, $3, $4, $5::jsonb)
         RETURNING id`,
        [tenant, sellerId, name, reportType, JSON.stringify({ date_range: range, days })],
      );
      const reportId = (defIns.rows[0] as { id: string }).id;

      const runIns = await c.query(
        `INSERT INTO public.seller_report_runs
           (tenant_id, seller_id, report_id, status, started_at)
         VALUES ($1, $2::uuid, $3::uuid, 'running', now())
         RETURNING id`,
        [tenant, sellerId, reportId],
      );
      const runId = (runIns.rows[0] as { id: string }).id;

      let summary: Record<string, unknown> = {};
      let failure: string | null = null;

      if (reportType === "sales" || reportType === "orders") {
        // commerce_orders totals are TEXT dollars ("$102.00") — there is
        // no total_cents column on the table (the previous version of
        // this query summed it, so every sales/orders run failed). The
        // amount is parsed by stripping non-numerics, the same reading
        // the accrual engine uses; revenue_cents is derived from it.
        const r = await c.query(
          `SELECT COUNT(*)::int AS orders,
                  COALESCE(SUM(NULLIF(regexp_replace(coalesce(total_amount, ''), '[^0-9.]', '', 'g'), '')::numeric), 0)::numeric AS revenue_dollars
             FROM public.commerce_orders
            WHERE tenant_id = $1 AND metadata->>'seller_id' = $2
              AND LOWER(status) NOT IN ('cancelled', 'canceled')
              AND created_at >= now() - ($3 || ' days')::interval`,
          [tenant, sellerId, String(days)],
        );
        const row = r.rows[0] as Record<string, unknown>;
        summary = {
          orders: row.orders,
          revenue_cents: Math.round(Number(row.revenue_dollars ?? 0) * 100),
        };
      } else if (reportType === "inventory") {
        const r = await c.query(
          `SELECT COUNT(*)::int AS skus,
                  COALESCE(SUM(available), 0)::int AS units_available,
                  COALESCE(SUM(reserved), 0)::int AS units_reserved
             FROM public.seller_inventory
            WHERE tenant_id = $1 AND seller_id = $2::uuid`,
          [tenant, sellerId],
        );
        summary = r.rows[0] as Record<string, unknown>;
      } else if (reportType === "payouts") {
        const r = await c.query(
          `SELECT COUNT(*)::int AS payouts,
                  COALESCE(SUM(amount), 0)::numeric AS total_paid
             FROM public.seller_payouts
            WHERE tenant_id = $1 AND seller_id = $2::uuid AND status = 'paid'
              AND created_at >= now() - ($3 || ' days')::interval`,
          [tenant, sellerId, String(days)],
        );
        summary = r.rows[0] as Record<string, unknown>;
      } else if (reportType === "returns") {
        const r = await c.query(
          `SELECT
             (SELECT COUNT(*)::int FROM public.seller_return_requests
               WHERE tenant_id = $1 AND seller_id = $2::uuid
                 AND created_at >= now() - ($3 || ' days')::interval) AS requests,
             (SELECT COUNT(*)::int FROM public.seller_refunds
               WHERE tenant_id = $1 AND seller_id = $2::uuid
                 AND created_at >= now() - ($3 || ' days')::interval) AS refunds`,
          [tenant, sellerId, String(days)],
        );
        summary = r.rows[0] as Record<string, unknown>;
      } else if (reportType === "catalog") {
        const r = await c.query(
          `SELECT COUNT(*)::int AS listings,
                  COUNT(*) FILTER (WHERE metadata->>'status' = 'active')::int AS active,
                  COUNT(*) FILTER (WHERE metadata->>'status' = 'pending_review')::int AS pending_review,
                  COUNT(DISTINCT brand)::int AS brands
             FROM public.commerce_catalog_items
            WHERE tenant_id = $1 AND metadata->>'seller_id' = $2`,
          [tenant, sellerId],
        );
        summary = r.rows[0] as Record<string, unknown>;
      } else if (reportType === "pricing") {
        const r = await c.query(
          `SELECT
             (SELECT COUNT(*)::int FROM public.commerce_catalog_items ci
               WHERE ci.tenant_id = $1 AND ci.metadata->>'seller_id' = $2
                 AND EXISTS (SELECT 1 FROM public.commerce_prices p WHERE p.catalog_item_id = ci.id)) AS priced_listings,
             (SELECT COUNT(*)::int FROM public.seller_autoprice_rules
               WHERE tenant_id = $1 AND seller_id = $2::uuid AND is_active) AS active_autoprice_rules,
             (SELECT COUNT(*)::int FROM public.commerce_promotions
               WHERE tenant_id = $1 AND active) AS active_promotions`,
          [tenant, sellerId],
        );
        summary = r.rows[0] as Record<string, unknown>;
      } else if (reportType === "assortment") {
        const r = await c.query(
          `SELECT
             (SELECT COUNT(DISTINCT brand)::int FROM public.commerce_catalog_items
               WHERE tenant_id = $1 AND metadata->>'seller_id' = $2 AND brand IS NOT NULL AND brand <> '') AS brands_carried,
             (SELECT COUNT(*)::int FROM public.seller_category_permissions
               WHERE tenant_id = $1 AND seller_id = $2::uuid AND is_allowed) AS categories_granted,
             (SELECT COUNT(*)::int FROM public.seller_brand_authorizations
               WHERE seller_id = $2::uuid AND status = 'approved') AS brand_authorizations`,
          [tenant, sellerId],
        );
        summary = r.rows[0] as Record<string, unknown>;
      } else if (reportType === "fulfillment") {
        const r = await c.query(
          `SELECT COUNT(*)::int AS orders,
                  COUNT(*) FILTER (WHERE status IN ('shipped','in_transit','delivered'))::int AS shipped_or_beyond,
                  COUNT(*) FILTER (WHERE is_late)::int AS late,
                  COUNT(*) FILTER (WHERE status = 'delivered')::int AS delivered
             FROM public.seller_orders
            WHERE tenant_id = $1 AND seller_id = $2::uuid
              AND created_at >= now() - ($3 || ' days')::interval`,
          [tenant, sellerId, String(days)],
        );
        summary = r.rows[0] as Record<string, unknown>;
      } else {
        // traffic — storefront analytics_events attributed through the
        // events' items (item → commerce_catalog_items.metadata).
        const r = await c.query(
          `SELECT
             count(*) FILTER (WHERE e.event_name = 'view_item')::int AS product_views,
             count(DISTINCT e.session_id) FILTER (WHERE e.event_name = 'view_item')::int AS sessions,
             count(*) FILTER (WHERE e.event_name = 'add_to_cart')::int AS cart_adds,
             count(*) FILTER (WHERE e.event_name = 'begin_checkout')::int AS checkouts
           FROM public.analytics_events e
           WHERE e.created_at >= now() - ($3 || ' days')::interval
             AND e.event_name IN ('view_item', 'add_to_cart', 'begin_checkout')
             AND EXISTS (
               SELECT 1
                 FROM jsonb_array_elements(coalesce(e.event_data->'items', '[]'::jsonb)) it
                 JOIN public.commerce_catalog_items ci ON ci.id::text = it->>'item_id'
                WHERE ci.tenant_id = $1 AND ci.metadata->>'seller_id' = $2
             )`,
          [tenant, sellerId, String(days)],
        );
        summary = r.rows[0] as Record<string, unknown>;
      }

      await c.query(
        `UPDATE public.seller_report_runs
            SET status = $1, error_message = $2, finished_at = now()
          WHERE id = $3::uuid`,
        [failure ? "failed" : "completed", failure, runId],
      );

      return { runId, reportId, status: failure ? "failed" : "completed", summary, failure };
    });

    if (!out) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }
    return NextResponse.json({ ok: true, ...out }, { status: 201 });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to run report" },
      { status: 500 },
    );
  }
}
