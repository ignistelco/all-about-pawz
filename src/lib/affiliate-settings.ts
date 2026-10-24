// ---------------------------------------------------------------------------
// Affiliate program settings — administered values in app_settings.
//
// The program's money parameters live here because the owner sets them;
// code NEVER invents them:
//
//   • affiliate.commission_rate_bps — the commission rate in basis points
//     (1000 = 10%). NO DEFAULT. Until an admin sets it, the rate is null
//     and conversions record a $0 commission whose ledger description
//     states plainly that no rate was configured — the attribution fact
//     is never lost and no percentage is ever fabricated.
//   • affiliate.cookie_days — attribution cookie lifetime (default 30).
//   • affiliate.payout_threshold_cents — minimum approved balance an
//     affiliate can request out (default 0 = no threshold).
//   • affiliate.payout_day_of_month — the monthly payout run day the
//     dashboard's "next payout date" counts to (default 1, clamped 1–28).
//   • affiliate.tier_thresholds — JSON map of tier name → lifetime
//     earned-cents threshold powering tier progress (default null = the
//     progress mechanic is not configured and the dashboard hides it).
//   • affiliate.promo_discount_percent — the storewide discount an
//     affiliate-issued promo code carries (whole percent, 1–90).
//     NO DEFAULT: null = affiliates cannot issue promo codes yet. The
//     code, once issued, is a coupon under the AFFILIATE-PARTNER
//     promotion (lib/affiliate-promo.ts); redemption attributes the
//     sale to the issuing affiliate when no cookie attribution exists.
//
// Reads follow the app-settings.ts pattern: cached, defensive coercion,
// missing/malformed rows fall back to the documented defaults — except
// the rate, whose absence is a real program state (null), not an error.
// ---------------------------------------------------------------------------

import { pgQuery } from "@/lib/pg";
import { cached, invalidate } from "@/lib/cache";

const CACHE_KEY = "app-settings:affiliate";
const SETTINGS_TTL_MS = 5 * 60 * 1000;

export interface AffiliateSettings {
  /** Commission rate in basis points, or null when the owner has not set one. */
  commissionRateBps: number | null;
  cookieDays: number;
  payoutThresholdCents: number;
  payoutDayOfMonth: number;
  tierThresholds: Record<string, number> | null;
  /** Whole-percent discount on affiliate-issued promo codes, or null when the program has not enabled them. */
  promoDiscountPercent: number | null;
}

const KEYS = [
  "affiliate.commission_rate_bps",
  "affiliate.cookie_days",
  "affiliate.payout_threshold_cents",
  "affiliate.payout_day_of_month",
  "affiliate.tier_thresholds",
  "affiliate.promo_discount_percent",
] as const;

function coerceInt(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number.parseInt(String(v), 10);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function clampInt(v: number | null, fallback: number, min: number, max: number): number {
  if (v === null) return fallback;
  return Math.min(max, Math.max(min, v));
}

function coerceThresholds(v: unknown): Record<string, number> | null {
  let obj: unknown = v;
  if (typeof v === "string") {
    try {
      obj = JSON.parse(v);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  const out: Record<string, number> = {};
  for (const [k, raw] of Object.entries(obj as Record<string, unknown>)) {
    const n = coerceInt(raw);
    if (k && n !== null && n >= 0) out[k] = n;
  }
  return Object.keys(out).length ? out : null;
}

export async function getAffiliateSettings(): Promise<AffiliateSettings> {
  return cached(CACHE_KEY, SETTINGS_TTL_MS, async () => {
    try {
      const rows = await pgQuery<{ key: string; value: unknown }>(
        `SELECT key, value FROM app_settings WHERE key = ANY($1::text[])`,
        [[...KEYS]],
      );
      const byKey = new Map(rows.map((r) => [r.key, r.value]));
      const rate = coerceInt(byKey.get("affiliate.commission_rate_bps"));
      return {
        commissionRateBps:
          rate !== null && rate >= 0 && rate <= 10000 ? rate : null,
        cookieDays: clampInt(coerceInt(byKey.get("affiliate.cookie_days")), 30, 1, 365),
        payoutThresholdCents: Math.max(
          0,
          coerceInt(byKey.get("affiliate.payout_threshold_cents")) ?? 0,
        ),
        payoutDayOfMonth: clampInt(
          coerceInt(byKey.get("affiliate.payout_day_of_month")),
          1,
          1,
          28,
        ),
        tierThresholds: coerceThresholds(byKey.get("affiliate.tier_thresholds")),
        promoDiscountPercent: (() => {
          const pct = coerceInt(byKey.get("affiliate.promo_discount_percent"));
          return pct !== null && pct >= 1 && pct <= 90 ? pct : null;
        })(),
      };
    } catch {
      return {
        commissionRateBps: null,
        cookieDays: 30,
        payoutThresholdCents: 0,
        payoutDayOfMonth: 1,
        tierThresholds: null,
        promoDiscountPercent: null,
      };
    }
  });
}

export function invalidateAffiliateSettings(): void {
  invalidate(CACHE_KEY);
}

/** The next monthly payout run date (local) on/after `from`, as YYYY-MM-DD. */
export function nextPayoutDate(dayOfMonth: number, from = new Date()): string {
  const y = from.getFullYear();
  const m = from.getMonth();
  const candidate = new Date(y, m, dayOfMonth);
  const target = from.getDate() < dayOfMonth ? candidate : new Date(y, m + 1, dayOfMonth);
  const mm = String(target.getMonth() + 1).padStart(2, "0");
  const dd = String(target.getDate()).padStart(2, "0");
  return `${target.getFullYear()}-${mm}-${dd}`;
}
