import { NextRequest, NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/admin/modules";
import { pgQueryStrict } from "@/lib/pg";
import {
  PayoutExecutionError,
  approveAffiliateCommission,
  executeAffiliatePayout,
  reverseAffiliateCommission,
  setAffiliateApplicationStatus,
} from "@/lib/affiliate";

export const dynamic = "force-dynamic";

/**
 * The affiliate admin desk API — the write-back the census found
 * missing: applications landed in the CRM queue but NOTHING in the
 * estate could approve one (affiliate_profiles.status changed only by
 * manual SQL), commissions could not be approved, and payout requests
 * could not be executed. GET returns the desk's three queues
 * (applications, pending commissions, payout requests); POST performs
 * the decisions. All money movement runs through lib/affiliate.ts so
 * webhook events + notifications fire from exactly one place.
 */
export async function GET(req: NextRequest) {
  const gate = await requireModuleApi("administration", "read");
  if (gate) return gate;
  try {
    const status = req.nextUrl.searchParams.get("status");
    const [applications, pendingCommissions, payoutRequests, counts] =
      await Promise.all([
        pgQueryStrict(
          `SELECT p.id, p.email, p.display_name, p.status, p.tier, p.niche,
                  p.audience_size, p.bio, p.created_at,
                  (SELECT count(*)::int FROM public.affiliate_links l WHERE l.affiliate_id = p.id) AS links,
                  (SELECT count(*)::int FROM public.affiliate_clicks c
                     JOIN public.affiliate_links l ON l.id = c.link_id
                    WHERE l.affiliate_id = p.id) AS clicks,
                  (SELECT count(*)::int FROM public.affiliate_conversions v WHERE v.affiliate_id = p.id) AS conversions,
                  (SELECT COALESCE(SUM(amount_cents), 0)::int FROM public.affiliate_commissions cm
                    WHERE cm.affiliate_id = p.id AND cm.status IN ('approved','paid')) AS earned_cents
             FROM public.affiliate_profiles p
            ${status ? "WHERE p.status = $1" : ""}
            ORDER BY (p.status = 'pending') DESC, p.created_at DESC
            LIMIT 200`,
          status ? [status] : [],
        ),
        pgQueryStrict(
          `SELECT cm.id, cm.amount_cents, cm.description, cm.created_at,
                  p.email AS affiliate_email, p.display_name AS affiliate_name
             FROM public.affiliate_commissions cm
             JOIN public.affiliate_profiles p ON p.id = cm.affiliate_id
            WHERE cm.status = 'pending'
            ORDER BY cm.created_at ASC LIMIT 100`,
        ),
        pgQueryStrict(
          `SELECT po.id, po.amount_cents, po.method, po.status, po.created_at,
                  p.email AS affiliate_email, p.display_name AS affiliate_name
             FROM public.affiliate_payouts po
             JOIN public.affiliate_profiles p ON p.id = po.affiliate_id
            WHERE po.status = 'requested'
            ORDER BY po.created_at ASC LIMIT 100`,
        ),
        pgQueryStrict<{ status: string; n: number }>(
          `SELECT status, count(*)::int AS n FROM public.affiliate_profiles GROUP BY status`,
        ),
      ]);
    return NextResponse.json({
      ok: true,
      applications,
      pending_commissions: pendingCommissions,
      payout_requests: payoutRequests,
      counts: Object.fromEntries(counts.map((c) => [c.status, c.n])),
    });
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Failed to load affiliate desk" },
      { status: 500 },
    );
  }
}

const APPLICATION_ACTIONS: Record<string, "active" | "rejected" | "suspended"> = {
  approve_application: "active",
  reject_application: "rejected",
  suspend_affiliate: "suspended",
  reactivate_affiliate: "active",
};

export async function POST(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write");
  if (gate) return gate;
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const action = String(body.action ?? "");

    if (action in APPLICATION_ACTIONS) {
      const affiliateId = String(body.affiliate_id ?? "");
      if (!affiliateId) {
        return NextResponse.json({ ok: false, error: "affiliate_id_required" }, { status: 400 });
      }
      const profile = await setAffiliateApplicationStatus(
        affiliateId,
        APPLICATION_ACTIONS[action],
      );
      return NextResponse.json({ ok: true, profile });
    }

    if (action === "set_tier") {
      const affiliateId = String(body.affiliate_id ?? "");
      const tier = String(body.tier ?? "").trim().slice(0, 40);
      if (!affiliateId || !tier) {
        return NextResponse.json({ ok: false, error: "affiliate_id_and_tier_required" }, { status: 400 });
      }
      const rows = await pgQueryStrict(
        `UPDATE public.affiliate_profiles SET tier = $1, updated_at = now()
          WHERE id = $2 RETURNING id, tier`,
        [tier, affiliateId],
      );
      if (!rows.length) {
        return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
      }
      return NextResponse.json({ ok: true, profile: rows[0] });
    }

    if (action === "approve_commission" || action === "reverse_commission") {
      const commissionId = String(body.commission_id ?? "");
      if (!commissionId) {
        return NextResponse.json({ ok: false, error: "commission_id_required" }, { status: 400 });
      }
      const result =
        action === "approve_commission"
          ? await approveAffiliateCommission(commissionId)
          : await reverseAffiliateCommission(commissionId);
      return NextResponse.json({ ok: true, commission: result });
    }

    if (action === "execute_payout") {
      const payoutId = String(body.payout_id ?? "");
      if (!payoutId) {
        return NextResponse.json({ ok: false, error: "payout_id_required" }, { status: 400 });
      }
      let via = String(body.via ?? "");
      if (via !== "stripe" && via !== "manual") {
        const rows = await pgQueryStrict<{ method: string | null }>(
          `SELECT method FROM public.affiliate_payouts WHERE id = $1 LIMIT 1`,
          [payoutId],
        );
        via = rows[0]?.method === "manual" ? "manual" : "stripe";
      }
      const result = await executeAffiliatePayout(payoutId, {
        via: via as "stripe" | "manual",
      });
      return NextResponse.json({ ok: true, payout: result });
    }

    return NextResponse.json({ ok: false, error: "unknown_action" }, { status: 400 });
  } catch (e: any) {
    if (e instanceof PayoutExecutionError) {
      return NextResponse.json(
        { ok: false, error: e.code, message: e.message },
        { status: e.code === "NOT_FOUND" ? 404 : 400 },
      );
    }
    return NextResponse.json(
      { ok: false, error: e?.message || "Affiliate desk action failed" },
      { status: 500 },
    );
  }
}
