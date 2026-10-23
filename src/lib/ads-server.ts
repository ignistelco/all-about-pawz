import "server-only";
import { pgQueryStrict } from "@/lib/pg";
import { getSession } from "@/lib/auth/server";
import { getStripe } from "@/lib/stripe";

// ============================================================================
// ads-server.ts — shared server machinery for the Ad Center (public.ad_*).
//
// Before BL-5 each /api/ads/* route re-implemented its own slice of this:
// org resolution lived only in the campaigns route, ad_accounts had no
// writer anywhere, targeting was written as '{}' and never read, and
// serve was anonymous so frequency caps could not exist. This module is
// the one home for: the advertiser's organization bridge, the ad account
// writer, the targeting contract (normalize + evaluate), the viewer
// identity serve prices caps against, and the unbilled-spend ledger math
// the billing writer charges.
// ============================================================================

// ---------------------------------------------------------------------------
// Organization bridge — campaigns belong to the organization the developer
// portal provisions for the signed-in user (developer_profiles link).
// ---------------------------------------------------------------------------

export async function orgIdForUser(userId: string): Promise<string | null> {
  const rows = await pgQueryStrict<{ organization_id: string | null }>(
    `SELECT organization_id FROM public.developer_profiles WHERE user_id = $1 LIMIT 1`,
    [userId],
  );
  return rows[0]?.organization_id ?? null;
}

// ---------------------------------------------------------------------------
// Ad account writer (ad_accounts) — get-or-create the ad account for an
// organization. Called from campaign creation and every billing route, so
// an advertiser's account exists before any money moves. Name follows the
// organization; status starts 'active'; tier defaults in the table.
// ---------------------------------------------------------------------------

export interface AdAccount {
  id: string;
  organization_id: string;
  tenant_id: string | null;
  name: string;
  status: string | null;
  verified: boolean | null;
  tier: string | null;
  stripe_customer_id: string | null;
}

export async function ensureAdAccount(
  organizationId: string,
  tenantId: string | null,
  name: string,
): Promise<AdAccount> {
  const existing = await pgQueryStrict<AdAccount>(
    `SELECT id, organization_id, tenant_id, name, status, verified, tier, stripe_customer_id
       FROM public.ad_accounts WHERE organization_id = $1 ORDER BY created_at ASC LIMIT 1`,
    [organizationId],
  );
  if (existing[0]) return existing[0];
  const inserted = await pgQueryStrict<AdAccount>(
    `INSERT INTO public.ad_accounts (organization_id, tenant_id, name, status)
     VALUES ($1, $2, $3, 'active')
     RETURNING id, organization_id, tenant_id, name, status, verified, tier, stripe_customer_id`,
    [organizationId, tenantId, name || "Advertiser"],
  );
  return inserted[0];
}

// ---------------------------------------------------------------------------
// Targeting contract — stored on ad_groups.targeting (jsonb) at campaign
// creation, READ by /api/ads/serve on every request (B11.4). Dimensions
// serve can honestly evaluate from the request itself:
//   locations → viewer's US state (state signal: ?state= or profile state)
//   languages → Accept-Language primary tag
//   devices   → User-Agent class
// age_range / gender are stored with the targeting record (they are part
// of the advertiser's audience definition and of saved ad_audiences
// criteria) but serve has no truthful viewer signal for them on the
// public storefront, so they do not gate delivery — pretending otherwise
// would be a filter that silently never matches.
// ---------------------------------------------------------------------------

export interface AdTargeting {
  locations?: string[];
  languages?: string[];
  devices?: Array<"mobile" | "tablet" | "desktop">;
  age_range?: string;
  gender?: string;
  audience_ids?: string[];
}

const US_STATES: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA",
  colorado: "CO", connecticut: "CT", delaware: "DE", florida: "FL", georgia: "GA",
  hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA",
  kansas: "KS", kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD",
  massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS",
  missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV",
  "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM",
  "new york": "NY", "north carolina": "NC", "north dakota": "ND", ohio: "OH",
  oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI",
  "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX",
  utah: "UT", vermont: "VT", virginia: "VA", washington: "WA",
  "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
  "district of columbia": "DC",
};

const LANGUAGE_NAMES: Record<string, string> = {
  english: "en", spanish: "es", french: "fr", german: "de",
  portuguese: "pt", italian: "it", chinese: "zh", japanese: "ja",
  korean: "ko", arabic: "ar", hindi: "hi", russian: "ru",
};

function stringList(value: unknown, cap = 24): string[] {
  if (Array.isArray(value)) {
    return value
      .map((v) => String(v ?? "").trim())
      .filter(Boolean)
      .slice(0, cap);
  }
  if (typeof value === "string" && value.trim()) {
    return value
      .split(",")
      .map((v) => v.trim())
      .filter(Boolean)
      .slice(0, cap);
  }
  return [];
}

export function normalizeTargeting(input: unknown): AdTargeting {
  if (!input || typeof input !== "object") return {};
  const raw = input as Record<string, unknown>;
  const out: AdTargeting = {};
  const locations = stringList(raw.locations);
  if (locations.length) out.locations = locations;
  const languages = stringList(raw.languages ?? raw.language);
  if (languages.length) out.languages = languages;
  const devices = stringList(raw.devices)
    .map((d) => d.toLowerCase())
    .filter((d): d is "mobile" | "tablet" | "desktop" =>
      d === "mobile" || d === "tablet" || d === "desktop",
    );
  if (devices.length) out.devices = devices;
  const audienceIds = stringList(raw.audience_ids ?? raw.audience_id);
  if (audienceIds.length) out.audience_ids = audienceIds;
  if (typeof raw.age_range === "string" && raw.age_range.trim()) {
    out.age_range = raw.age_range.trim();
  }
  if (typeof raw.gender === "string" && raw.gender.trim()) {
    out.gender = raw.gender.trim();
  }
  return out;
}

export interface ViewerContext {
  device: "mobile" | "tablet" | "desktop";
  language: string; // ISO primary tag, e.g. "en"
  state: string | null; // US state code, e.g. "TN"
}

export function viewerContextFromRequest(req: Request): ViewerContext {
  const ua = req.headers.get("user-agent") ?? "";
  const device: ViewerContext["device"] = /ipad|tablet/i.test(ua)
    ? "tablet"
    : /mobile|iphone|android/i.test(ua)
      ? "mobile"
      : "desktop";
  const accept = req.headers.get("accept-language") ?? "en";
  const language = (accept.split(",")[0] ?? "en").split("-")[0].trim().toLowerCase() || "en";
  const stateParam = new URL(req.url).searchParams.get("state")?.trim();
  const state = stateParam
    ? (US_STATES[stateParam.toLowerCase()] ?? stateParam.toUpperCase()).slice(0, 2)
    : null;
  return { device, language, state };
}

export function evaluateTargeting(
  targeting: AdTargeting | null | undefined,
  viewer: ViewerContext,
): boolean {
  if (!targeting) return true;
  if (targeting.devices?.length && !targeting.devices.includes(viewer.device)) {
    return false;
  }
  if (targeting.languages?.length) {
    const wanted = targeting.languages.map(
      (l) => LANGUAGE_NAMES[l.toLowerCase()] ?? l.toLowerCase().split("-")[0],
    );
    if (!wanted.includes(viewer.language)) return false;
  }
  if (targeting.locations?.length) {
    // Location targeting needs a state signal; without one the viewer
    // cannot be confirmed in-scope, so the campaign does not serve.
    if (!viewer.state) return false;
    const wanted = targeting.locations.map(
      (l) => US_STATES[l.toLowerCase()] ?? l.toUpperCase(),
    );
    if (!wanted.includes(viewer.state)) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Viewer identity for frequency caps. Signed-in viewers key on their user
// id; anonymous viewers key on the aapw_avid cookie the serve route sets
// (1 year, httpOnly). The key is stored on each impression row
// (ad_analytics.viewer_key) and counted inside the cap window.
// ---------------------------------------------------------------------------

export const VIEWER_COOKIE = "aapw_avid";

export async function resolveViewerKey(
  req: Request,
): Promise<{ key: string; newAnonId: string | null }> {
  try {
    const session = await getSession();
    if (session?.user?.id) return { key: `user:${session.user.id}`, newAnonId: null };
  } catch {
    // No session available — fall through to the anonymous identity.
  }
  const cookieHeader = req.headers.get("cookie") ?? "";
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${VIEWER_COOKIE}=([^;]+)`));
  if (match?.[1]) return { key: `anon:${decodeURIComponent(match[1])}`, newAnonId: null };
  const anonId = crypto.randomUUID();
  return { key: `anon:${anonId}`, newAnonId: anonId };
}

// ---------------------------------------------------------------------------
// Frequency caps — ad_frequency_caps rows win (campaign scope, scope
// 'user'); the group's frequency_capping jsonb is the fallback contract
// ({ max_impressions, window_hours }).
// ---------------------------------------------------------------------------

export interface FrequencyCap {
  maxImpressions: number;
  windowHours: number;
}

export async function campaignFrequencyCap(
  campaignId: string,
): Promise<FrequencyCap | null> {
  const rows = await pgQueryStrict<{
    max_impressions: number;
    window_hours: number;
  }>(
    `SELECT max_impressions, window_hours FROM public.ad_frequency_caps
      WHERE campaign_id = $1 AND scope = 'user'
      ORDER BY (group_id IS NULL) DESC, created_at ASC LIMIT 1`,
    [campaignId],
  );
  if (rows[0]) {
    return { maxImpressions: rows[0].max_impressions, windowHours: rows[0].window_hours };
  }
  const groups = await pgQueryStrict<{ frequency_capping: unknown }>(
    `SELECT frequency_capping FROM public.ad_groups
      WHERE campaign_id = $1 AND frequency_capping IS NOT NULL
      ORDER BY created_at ASC`,
    [campaignId],
  );
  for (const g of groups) {
    const fc = g.frequency_capping as Record<string, unknown> | null;
    const max = Number(fc?.max_impressions ?? fc?.max ?? NaN);
    if (Number.isFinite(max) && max > 0) {
      const win = Number(fc?.window_hours ?? fc?.window ?? 24);
      return { maxImpressions: max, windowHours: Number.isFinite(win) && win > 0 ? win : 24 };
    }
  }
  return null;
}

export async function viewerImpressionsInWindow(
  campaignId: string,
  viewerKey: string,
  windowHours: number,
): Promise<number> {
  const rows = await pgQueryStrict<{ n: number }>(
    `SELECT COALESCE(SUM(impressions),0)::int AS n FROM public.ad_analytics
      WHERE campaign_id = $1 AND viewer_key = $2 AND event_type = 'impression'
        AND created_at >= now() - ($3 || ' hours')::interval`,
    [campaignId, viewerKey, String(windowHours)],
  );
  return rows[0]?.n ?? 0;
}

// ---------------------------------------------------------------------------
// Billing ledger math. Spend accrues on ad_campaigns.spent (serve writes
// it per impression). A campaign's billed-through amount is the sum of its
// charge transactions that succeeded (or are mid-flight 'pending', so a
// concurrent run cannot double-charge). Unbilled = spent − billed-through.
// ---------------------------------------------------------------------------

export interface CampaignBilling {
  campaign_id: string;
  name: string;
  status: string;
  spent: number;
  billed: number;
  unbilled: number;
}

export async function unbilledByCampaign(
  organizationId: string,
): Promise<CampaignBilling[]> {
  const rows = await pgQueryStrict<{
    campaign_id: string; name: string; status: string;
    spent: number; billed: number;
  }>(
    `SELECT c.id AS campaign_id, c.name, c.status::text AS status,
            COALESCE(c.spent,0)::float AS spent,
            COALESCE((SELECT SUM(t.amount) FROM public.ad_transactions t
                       WHERE t.campaign_id = c.id AND t.type = 'charge'
                         AND t.status IN ('succeeded','pending')),0)::float AS billed
       FROM public.ad_campaigns c
      WHERE c.organization_id = $1
      ORDER BY c.created_at ASC`,
    [organizationId],
  );
  return rows.map((r) => ({
    ...r,
    unbilled: Math.max(0, Math.round((r.spent - r.billed) * 100) / 100),
  }));
}

// ---------------------------------------------------------------------------
// The ad account's Stripe customer — attach-or-create, mirroring
// lib/stripe-customer.ts's discipline: created once, persisted on the
// account row, never accepted from a request body. Returns null when
// Stripe is not configured so callers answer honestly.
// ---------------------------------------------------------------------------

export async function ensureAdAccountStripeCustomer(
  account: AdAccount,
  email: string | null,
): Promise<string | null> {
  if (account.stripe_customer_id) return account.stripe_customer_id;
  const stripe = getStripe();
  if (!stripe) return null;
  const created = await stripe.customers.create({
    name: account.name,
    email: email ?? undefined,
    metadata: { ad_account_id: account.id, organization_id: account.organization_id },
  });
  await pgQueryStrict(
    `UPDATE public.ad_accounts SET stripe_customer_id = $2 WHERE id = $1`,
    [account.id, created.id],
  );
  return created.id;
}
