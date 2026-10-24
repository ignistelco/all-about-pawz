// ---------------------------------------------------------------------------
// Affiliate promo codes — an affiliate's own discount code, issued from
// the portal, redeemed at shop checkout, attributed back to them.
//
// The code is a coupon (commerce_coupons) under ONE program promotion,
// AFFILIATE-PARTNER, whose percent_off value is the owner-administered
// setting affiliate.promo_discount_percent (lib/affiliate-settings.ts).
// Code never invents the discount: no setting, no issuance — the portal
// says the program has not enabled promo codes.
//
// Attribution bridge: the coupon→affiliate mapping lives in
// affiliate_coupons (migration 20261170). At checkout, when the buyer's
// applied coupon is an affiliate code AND no /r/[code] cookie
// attribution exists, the session stamps the issuing affiliate's link
// code — the webhook's conversion writer then credits them through
// the exact path cookie attribution uses. The cookie always wins when
// present: a code can never steal a tracked click's conversion.
// ---------------------------------------------------------------------------

import { pgQueryStrict } from "@/lib/pg";
import { getAffiliateSettings } from "@/lib/affiliate-settings";
import {
  createCoupon,
  createPromotion,
  listPromotions,
  updateCoupon,
  updatePromotion,
} from "@/lib/enterprise/promotions";

export const AFFILIATE_PROMO_PROMOTION_CODE = "AFFILIATE-PARTNER";

const ACTIVE_PROFILE_STATUSES = ["active", "approved"];

export class AffiliatePromoError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

export interface AffiliatePromoState {
  /** True when the program setting enables promo codes at all. */
  enabled: boolean;
  discountPercent: number | null;
  /** The affiliate's active code, or null when they have not issued one. */
  code: string | null;
  couponId: string | null;
  /** Lifetime redemptions of the current code (commerce_coupons.usage_count). */
  redemptions: number;
}

interface ProfileRow {
  id: string;
  tenant_id: string;
  status: string;
}

async function loadProfile(affiliateId: string): Promise<ProfileRow | null> {
  const rows = await pgQueryStrict<ProfileRow>(
    `SELECT id, tenant_id, status FROM public.affiliate_profiles WHERE id = $1 LIMIT 1`,
    [affiliateId],
  );
  return rows[0] ?? null;
}

export async function getAffiliatePromoState(
  affiliateId: string,
): Promise<AffiliatePromoState> {
  const settings = await getAffiliateSettings();
  const rows = await pgQueryStrict<{
    coupon_id: string;
    code: string;
    usage_count: number;
  }>(
    `SELECT ac.coupon_id, c.code, c.usage_count
       FROM public.affiliate_coupons ac
       JOIN public.commerce_coupons c ON c.id = ac.coupon_id
      WHERE ac.affiliate_id = $1 AND c.status = 'active'
      LIMIT 1`,
    [affiliateId],
  );
  const row = rows[0];
  return {
    enabled: settings.promoDiscountPercent !== null,
    discountPercent: settings.promoDiscountPercent,
    code: row?.code ?? null,
    couponId: row?.coupon_id ?? null,
    redemptions: row?.usage_count ?? 0,
  };
}

/** Find the program promotion, creating it at the configured percent
 *  when absent and re-pricing it when the setting has moved. */
async function ensureProgramPromotion(percent: number) {
  const all = await listPromotions();
  const existing = all.find((p) => p.code === AFFILIATE_PROMO_PROMOTION_CODE);
  if (existing) {
    if (existing.value !== percent || !existing.active) {
      await updatePromotion(existing.id, { value: percent, active: true });
    }
    return existing.id;
  }
  const created = await createPromotion({
    code: AFFILIATE_PROMO_PROMOTION_CODE,
    name: "Affiliate partner code",
    promotionType: "percent_off",
    value: percent,
    active: true,
    isAutomatic: false,
  });
  if (!created) {
    throw new AffiliatePromoError(
      "PROMOTION_UNAVAILABLE",
      "The affiliate promo promotion could not be prepared",
    );
  }
  return created.id;
}

const CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{2,23}$/;

export async function issueAffiliatePromoCode(
  affiliateId: string,
  desiredCode: string,
): Promise<AffiliatePromoState> {
  const settings = await getAffiliateSettings();
  if (settings.promoDiscountPercent === null) {
    throw new AffiliatePromoError(
      "PROMO_DISABLED",
      "Promo codes are not enabled for the affiliate program yet",
    );
  }
  const profile = await loadProfile(affiliateId);
  if (!profile) {
    throw new AffiliatePromoError("NOT_FOUND", "Affiliate not found");
  }
  if (!ACTIVE_PROFILE_STATUSES.includes(profile.status)) {
    throw new AffiliatePromoError(
      "NOT_ACTIVE",
      "Only an active affiliate can issue a promo code",
    );
  }

  const code = String(desiredCode || "").trim().toUpperCase();
  if (!CODE_PATTERN.test(code)) {
    throw new AffiliatePromoError(
      "BAD_CODE",
      "Use 3–24 characters: letters, numbers and dashes, starting with a letter or number",
    );
  }

  // One storewide namespace for codes: any other active coupon holding
  // this code (a house coupon, or another affiliate's) blocks issuance.
  const clash = await pgQueryStrict<{ id: string; affiliate_id: string | null }>(
    `SELECT c.id, ac.affiliate_id
       FROM public.commerce_coupons c
       LEFT JOIN public.affiliate_coupons ac ON ac.coupon_id = c.id
      WHERE c.tenant_id = $1 AND upper(c.code) = $2 AND c.status = 'active'
      LIMIT 1`,
    [profile.tenant_id, code],
  );
  if (clash.length && clash[0].affiliate_id !== affiliateId) {
    throw new AffiliatePromoError(
      "CODE_TAKEN",
      "That code is already in use — choose another",
    );
  }
  if (clash.length && clash[0].affiliate_id === affiliateId) {
    // Re-issuing the code they already hold: nothing to change.
    return getAffiliatePromoState(affiliateId);
  }

  const promotionId = await ensureProgramPromotion(settings.promoDiscountPercent);

  // Retire the affiliate's previous code, if any: one live code each.
  const previous = await pgQueryStrict<{ coupon_id: string }>(
    `SELECT coupon_id FROM public.affiliate_coupons WHERE affiliate_id = $1`,
    [affiliateId],
  );
  if (previous.length) {
    await updateCoupon(previous[0].coupon_id, { status: "disabled" });
    await pgQueryStrict(
      `DELETE FROM public.affiliate_coupons WHERE affiliate_id = $1`,
      [affiliateId],
    );
  }

  const coupon = await createCoupon({ code, promotionId });
  if (!coupon) {
    throw new AffiliatePromoError(
      "ISSUE_FAILED",
      "The promo code could not be created — try again",
    );
  }
  await pgQueryStrict(
    `INSERT INTO public.affiliate_coupons (tenant_id, affiliate_id, coupon_id)
     VALUES ($1, $2, $3)
     ON CONFLICT (affiliate_id) DO UPDATE SET coupon_id = EXCLUDED.coupon_id`,
    [profile.tenant_id, affiliateId, coupon.id],
  );
  return getAffiliatePromoState(affiliateId);
}

/**
 * The affiliate link code a redeemed coupon attributes to — the
 * affiliate's earliest link (their default). Null when the coupon is
 * not an affiliate-issued code.
 */
export async function affiliateLinkCodeForCoupon(
  couponId: string,
): Promise<string | null> {
  const rows = await pgQueryStrict<{ code: string }>(
    `SELECT l.code
       FROM public.affiliate_coupons ac
       JOIN public.affiliate_links l ON l.affiliate_id = ac.affiliate_id
      WHERE ac.coupon_id = $1
      ORDER BY l.created_at ASC
      LIMIT 1`,
    [couponId],
  );
  return rows[0]?.code ?? null;
}
