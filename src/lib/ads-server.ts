import "server-only";
import { pgQueryStrict } from "@/lib/pg";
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

// (The legacy targeting evaluator that lived here — evaluateTargeting
// over the org-world targeting documents — was removed in the Ads
// finish: it had no callers since the v2 rebuild, and v2 targeting
// is evaluated inside src/lib/ads/serve-core.ts from the compact
// ad_campaign_targeting row.)

// ---------------------------------------------------------------------------
// Viewer identity. The serve and click routes carry the viewer's
// ad_uid in the aapw_avid cookie (1 year, httpOnly); v2 frequency
// and reach count that identity in ad_frequency / ad_events.
// ---------------------------------------------------------------------------

export const VIEWER_COOKIE = "aapw_avid";

// (The legacy frequency helpers that lived here — campaignFrequencyCap
// over ad_frequency_caps/ad_groups and viewerImpressionsInWindow over
// ad_analytics — were removed in the Ads finish: zero callers since
// the v2 rebuild, all three source tables retired, and v2 frequency
// is the delivery tier's cap enforced inside serve-core.)

// ---------------------------------------------------------------------------
// Billing ledger math — LEGACY campaigns only, read explicitly from
// ad_legacy_campaigns (the 20261165 rename): spend accrued on the
// legacy row's `spent` (the old serve wrote it per impression), and
// billed-through is the sum of the campaign's charge transactions
// (ad_transactions, whose campaign_id is the legacy uuid) that
// succeeded or are mid-flight 'pending', so a concurrent run cannot
// double-charge. Unbilled = spent − billed-through. Ads v2 campaign
// spend (ad_campaigns.lifetime_spend_cents) is NOT settled by this
// path — a v2 billing writer is a named remainder of the v2 rebuild.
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
       FROM public.ad_legacy_campaigns c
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
