import { NextRequest, NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/admin/modules";
import { pgExec } from "@/lib/pg";
import {
  getAffiliateSettings,
  invalidateAffiliateSettings,
} from "@/lib/affiliate-settings";

// GET /api/admin/settings/affiliate — the affiliate program's money
// parameters. The commission rate is set HERE and nowhere else: the
// conversion engine reads it from app_settings and never invents a
// percentage. Nothing here is a secret; values are returned in full.
export async function GET(_req: NextRequest) {
  const gate = await requireModuleApi("administration", "read");
  if (gate) return gate;
  try {
    const s = await getAffiliateSettings();
    return NextResponse.json({
      ok: true,
      commission_rate_bps: s.commissionRateBps,
      commission_rate_pct:
        s.commissionRateBps === null ? null : s.commissionRateBps / 100,
      cookie_days: s.cookieDays,
      payout_threshold_cents: s.payoutThresholdCents,
      payout_day_of_month: s.payoutDayOfMonth,
      tier_thresholds: s.tierThresholds,
      promo_discount_percent: s.promoDiscountPercent,
    });
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Failed to load affiliate settings" },
      { status: 500 },
    );
  }
}

const LABELS: Record<string, string> = {
  "affiliate.commission_rate_bps": "Affiliate commission rate (basis points)",
  "affiliate.cookie_days": "Affiliate attribution cookie lifetime (days)",
  "affiliate.payout_threshold_cents": "Affiliate payout request threshold (cents)",
  "affiliate.payout_day_of_month": "Affiliate monthly payout run day",
  "affiliate.tier_thresholds": "Affiliate tier thresholds (tier -> lifetime earned cents)",
  "affiliate.promo_discount_percent": "Affiliate promo-code discount (percent; empty = promo codes disabled)",
};

function intInRange(v: unknown, min: number, max: number): number | null {
  const n = typeof v === "number" ? v : Number.parseInt(String(v ?? ""), 10);
  if (!Number.isFinite(n) || Math.trunc(n) !== n || n < min || n > max) return null;
  return Math.trunc(n);
}

// PUT /api/admin/settings/affiliate — upsert affiliate.* keys.
// The rate accepts an integer 0..10000 (bps) or null/"" to clear it
// back to "not configured" (conversions then record $0 commissions
// with the ledger saying so — the engine fabricates nothing).
export async function PUT(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write");
  if (gate) return gate;
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const writes: { key: string; value: unknown }[] = [];

    if ("affiliate.commission_rate_bps" in body) {
      const raw = body["affiliate.commission_rate_bps"];
      if (raw === null || raw === "") {
        writes.push({ key: "affiliate.commission_rate_bps", value: "" });
      } else {
        const n = intInRange(raw, 0, 10000);
        if (n === null) {
          return NextResponse.json(
            { ok: false, error: "commission_rate_bps must be an integer 0..10000 (basis points) or null" },
            { status: 400 },
          );
        }
        writes.push({ key: "affiliate.commission_rate_bps", value: n });
      }
    }
    if ("affiliate.promo_discount_percent" in body) {
      const raw = body["affiliate.promo_discount_percent"];
      if (raw === null || raw === "") {
        writes.push({ key: "affiliate.promo_discount_percent", value: "" });
      } else {
        const n = intInRange(raw, 1, 90);
        if (n === null) {
          return NextResponse.json(
            { ok: false, error: "promo_discount_percent must be an integer 1..90 or null" },
            { status: 400 },
          );
        }
        writes.push({ key: "affiliate.promo_discount_percent", value: n });
      }
    }
    if ("affiliate.cookie_days" in body) {
      const n = intInRange(body["affiliate.cookie_days"], 1, 365);
      if (n === null) {
        return NextResponse.json({ ok: false, error: "cookie_days must be 1..365" }, { status: 400 });
      }
      writes.push({ key: "affiliate.cookie_days", value: n });
    }
    if ("affiliate.payout_threshold_cents" in body) {
      const n = intInRange(body["affiliate.payout_threshold_cents"], 0, 100_000_000);
      if (n === null) {
        return NextResponse.json({ ok: false, error: "payout_threshold_cents must be an integer >= 0" }, { status: 400 });
      }
      writes.push({ key: "affiliate.payout_threshold_cents", value: n });
    }
    if ("affiliate.payout_day_of_month" in body) {
      const n = intInRange(body["affiliate.payout_day_of_month"], 1, 28);
      if (n === null) {
        return NextResponse.json({ ok: false, error: "payout_day_of_month must be 1..28" }, { status: 400 });
      }
      writes.push({ key: "affiliate.payout_day_of_month", value: n });
    }
    if ("affiliate.tier_thresholds" in body) {
      const raw = body["affiliate.tier_thresholds"];
      let obj: unknown = raw;
      if (typeof raw === "string") {
        if (raw.trim() === "") obj = null;
        else {
          try {
            obj = JSON.parse(raw);
          } catch {
            return NextResponse.json({ ok: false, error: "tier_thresholds must be a JSON object of tier -> cents" }, { status: 400 });
          }
        }
      }
      if (obj !== null) {
        if (typeof obj !== "object" || Array.isArray(obj)) {
          return NextResponse.json({ ok: false, error: "tier_thresholds must be a JSON object of tier -> cents" }, { status: 400 });
        }
        for (const [tier, cents] of Object.entries(obj as Record<string, unknown>)) {
          if (!tier || intInRange(cents, 0, 100_000_000_000) === null) {
            return NextResponse.json({ ok: false, error: `tier_thresholds.${tier} must be an integer >= 0 (cents)` }, { status: 400 });
          }
        }
      }
      writes.push({ key: "affiliate.tier_thresholds", value: obj });
    }

    if (!writes.length) {
      return NextResponse.json(
        { ok: false, error: "No recognized affiliate settings keys in request body" },
        { status: 400 },
      );
    }

    for (const w of writes) {
      const jsonVal = JSON.stringify(w.value);
      const updated = await pgExec(
        `UPDATE app_settings SET value = $2::jsonb, description = $3, updated_at = now() WHERE key = $1`,
        [w.key, jsonVal, LABELS[w.key]],
      );
      if (updated === 0) {
        await pgExec(
          `INSERT INTO app_settings (key, value, description, updated_at) VALUES ($1, $2::jsonb, $3, now())`,
          [w.key, jsonVal, LABELS[w.key]],
        );
      }
    }

    invalidateAffiliateSettings();
    return NextResponse.json({ ok: true, saved: writes.map((w) => w.key) });
  } catch (e: any) {
    return NextResponse.json(
      { ok: false, error: e?.message || "Failed to save affiliate settings" },
      { status: 500 },
    );
  }
}
