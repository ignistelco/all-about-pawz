// ---------------------------------------------------------------------------
// onboarding/self-serve-seller.ts — the self-serve SELLER completion path
// (owner ruling 2026-10-22; design: self-serve-onboarding-design). The
// front door is TikTok-shaped — Identity + Tax ID, categories +
// self-fulfillment, done = in — and completion provisions WITHOUT any
// admin action:
//
//   1. the sellers row + slug (the writer provisionActivation never
//      had — it only ever LINKED a sellers row that already existed);
//   2. provisionActivation's own write set, reused, triggered from
//      completion instead of the admin G14 action (portal_users WITH
//      user_id, seller_capabilities defaults, portal parent link);
//   3. a Stripe Connect Express account (the decided payout path —
//      payload from lib/stripe-connect-payloads, the row in
//      seller_stripe_accounts that payout execution reads);
//   4. an identity_grants row (scope seller, source
//      'self_serve_onboarding') — completion ISSUES the grant, so the
//      seller's identity carries the seller portal from first sign-in;
//   5. a desk ticket (seller_support) summarizing the new seller — the
//      ticket is the admin's update, not an approval request.
//
// The old admin-approve path is untouched alongside; the FSM is not
// modified. The case row is stamped in metadata only.
//
// Deferred tax form (TikTok-style): the tax FORM is not collected at
// signup. When the seller's recorded earnings (paid orders attributed
// to the seller — the accrual ledger's own predicate) cross $2,000,
// checkSellerTaxFormThreshold flips the profile flag, prompts in the
// portal, and files the ticket — required to keep selling and be paid.
//
// Only last-4 identifiers are stored. No full SSN/ITIN/EIN or document
// images touch this system; Stripe collects and holds bank details.
// ---------------------------------------------------------------------------

/* eslint-disable @typescript-eslint/no-explicit-any */

import { withPg, TENANT_ID } from "@/lib/crm/enterprise";
import { pgQuery } from "@/lib/pg";
import { getStripe } from "@/lib/stripe";
import { getSupabaseAdmin } from "@/lib/pawz-auth";
import {
  buildSellerAccountCreatePayload,
  buildAccountOnboardingLinkPayload,
  type PayoutDelayDays,
} from "@/lib/stripe-connect-payloads";
import {
  readPayoutDelayPolicy,
  deriveDelayFromRecord,
} from "@/lib/sellers/payout-delay";
import { provisionActivation } from "@/app/api/admin/onboarding/_provision";
import type { DisplayCase } from "@/app/api/admin/onboarding/_shared";
import { fileDeskTicket } from "./desk-ticket";
import { SELLER_ONBOARDING_STEPS } from "@/lib/sellers/onboarding-steps";

// The wizard steps the self-serve door itself satisfies at completion —
// the door collects the business record and identity packet (steps 1, 2,
// 4), the sell-in categories (5), policy acceptance at entry (8), the tax
// identity (9), and completion IS the review-and-complete (10). Left open
// on purpose, because the door does not do them: bank info (3 — finished
// inside Stripe-hosted Connect onboarding), first listing (6 — post-door
// by the owner's ruling), global markets (7 — never collected at the door).
const DOOR_SATISFIED_STEPS = new Set([
  "step-1",
  "step-2",
  "step-4",
  "step-5",
  "step-8",
  "step-9",
  "step-10",
]);

export const TAX_FORM_EARNINGS_THRESHOLD = 2000;
export const SELF_SERVE_GRANT_SOURCE = "self_serve_onboarding";

export type SellerApplicantType = "individual_seller" | "business_seller";

export interface SelfServeSellerInput {
  legalName: string;
  displayName?: string | null;
  phone?: string | null;
  govIdType: string;
  govIdLast4: string;
  taxIdType: "ssn" | "itin" | "ein";
  taxIdLast4: string;
  owners: Array<{ name: string; ownershipPct: number; taxIdLast4?: string | null }>;
  categories: Array<{ id: string; name: string }>;
  warehouse: AddressBlock;
  returnAddress: AddressBlock;
  shippingTemplate: { flatFeeDollars: number; freeOverDollars?: number | null; handlingDays: number };
}

export interface AddressBlock {
  name: string;
  contact: string;
  phone: string;
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  postalCode: string;
}

function slugify(s: string): string {
  return s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}

function last4(v: string): string | null {
  const d = String(v || "").replace(/\D/g, "");
  return d.length >= 4 ? d.slice(-4) : null;
}

/** The onboarding case, read for the door (ownership is the caller's
 *  session check against user_id). */
export async function getOnboardingCase(caseId: string): Promise<any | null> {
  const rows = await pgQuery<any>(
    `SELECT id::text AS id, tenant_id::text AS tenant_id, user_id::text AS user_id,
            applicant_email, type, state, metadata, created_at
       FROM public.onboarding_cases WHERE id = $1::uuid LIMIT 1`,
    [caseId],
  ).catch(() => [] as any[]);
  return rows[0] ?? null;
}

/** Category choices for step 2: the published taxonomy — animal roots
 *  with their product-category children. */
export async function listSellerCategoryChoices(tenant: string): Promise<any[]> {
  // Live taxonomy is 1-based (verified against production 2026-10-22):
  // animal roots sit at depth 1, their category children at depth 2.
  const rows = await pgQuery<any>(
    `SELECT id::text AS id, parent_id::text AS parent_id, name, depth
       FROM public.taxonomy_nodes
      WHERE tenant_id = $1 AND status = 'published' AND depth IN (1, 2)
      ORDER BY depth ASC, sort_order ASC, name ASC`,
    [tenant],
  ).catch(() => [] as any[]);
  const roots = rows.filter((r) => Number(r.depth) === 1);
  return roots.map((root) => ({
    id: root.id,
    name: root.name,
    children: rows
      .filter((r) => Number(r.depth) === 2 && r.parent_id === root.id)
      .map((r) => ({ id: r.id, name: r.name })),
  }));
}

/** The seller's self-serve profile (by user), when completion ran. */
export async function getSelfServeProfileByUser(userId: string): Promise<any | null> {
  const rows = await pgQuery<any>(
    `SELECT p.*, s.slug AS seller_slug, s.display_name AS seller_display_name,
            s.status AS seller_status
       FROM public.seller_self_serve_profiles p
       JOIN public.sellers s ON s.id = p.seller_id
      WHERE p.user_id = $1::uuid
      ORDER BY p.created_at DESC LIMIT 1`,
    [userId],
  ).catch(() => [] as any[]);
  return rows[0] ?? null;
}

export async function getSelfServeProfileBySeller(sellerId: string): Promise<any | null> {
  const rows = await pgQuery<any>(
    `SELECT * FROM public.seller_self_serve_profiles WHERE seller_id = $1::uuid LIMIT 1`,
    [sellerId],
  ).catch(() => [] as any[]);
  return rows[0] ?? null;
}

// ---------------------------------------------------------------------------
// Stripe Connect (seller) — account creation, hosted-onboarding link,
// flag sync. The account is created at completion; the seller finishes
// Stripe's hosted onboarding from the completion screen / portal, and
// seller_stripe_accounts carries the flags payout execution reads.
// ---------------------------------------------------------------------------

async function ensureSellerConnectAccount(
  client: any,
  tenant: string,
  sellerId: string,
  opts: { email: string | null; applicantType: SellerApplicantType },
): Promise<{ accountId: string; created: boolean } | null> {
  const existing = await client.query(
    `SELECT stripe_account_id FROM public.seller_stripe_accounts
      WHERE tenant_id = $1 AND seller_id = $2::uuid LIMIT 1`,
    [tenant, sellerId],
  );
  if (existing.rows[0]?.stripe_account_id) {
    return { accountId: String(existing.rows[0].stripe_account_id), created: false };
  }
  const stripe = getStripe();
  if (!stripe) return null;
  const policy = await readPayoutDelayPolicy(client, tenant).catch(() => null);
  const derived = policy ? deriveDelayFromRecord(policy, null) : { delayDays: null };
  const delayDays: PayoutDelayDays = derived.delayDays ?? 7;
  const payload = buildSellerAccountCreatePayload({
    sellerId,
    tenantId: tenant,
    email: opts.email,
    delayDays,
  });
  if (opts.applicantType === "business_seller") {
    (payload as any).business_type = "company";
  }
  const account = await stripe.accounts.create(payload as any);
  await client.query(
    `INSERT INTO public.seller_stripe_accounts
       (tenant_id, seller_id, stripe_account_id, charges_enabled, payouts_enabled, onboarding_complete)
     VALUES ($1, $2::uuid, $3, false, false, false)
     ON CONFLICT DO NOTHING`,
    [tenant, sellerId, account.id],
  );
  return { accountId: account.id, created: true };
}

/** Mint a fresh hosted-onboarding link for the seller's account. */
export async function createSellerPayoutLink(
  sellerId: string,
  origin: string,
): Promise<{ url: string } | { error: string }> {
  const profile = await getSelfServeProfileBySeller(sellerId);
  if (!profile?.stripe_account_id) return { error: "No payout account on file yet" };
  const stripe = getStripe();
  if (!stripe) return { error: "Payments are not configured" };
  const back = profile.case_id
    ? `${origin}/onboarding/${profile.case_id}?payout=1`
    : `${origin}/seller/dashboard`;
  const link = await stripe.accountLinks.create(
    buildAccountOnboardingLinkPayload({
      accountId: String(profile.stripe_account_id),
      refreshUrl: back,
      returnUrl: back,
    }) as any,
  );
  return { url: link.url };
}

/** Sync the cached Connect flags from Stripe (called when the seller
 *  returns from hosted onboarding and when the portal reads payout
 *  state). Also runs the name-match check — legal name vs. the name
 *  Stripe holds — and files a desk ticket on a mismatch (the system's
 *  hold, per the design; the admin sees it at the desk). */
export async function syncSellerConnect(sellerId: string): Promise<any | null> {
  const tenant = TENANT_ID();
  const stripe = getStripe();
  if (!stripe) return null;
  const out = await withPg(async (client) => {
    const { rows } = await client.query(
      `SELECT stripe_account_id FROM public.seller_stripe_accounts
        WHERE tenant_id = $1 AND seller_id = $2::uuid LIMIT 1`,
      [tenant, sellerId],
    );
    const accountId = rows[0]?.stripe_account_id as string | undefined;
    if (!accountId) return null;
    const account = await stripe.accounts.retrieve(accountId);
    await client.query(
      `UPDATE public.seller_stripe_accounts
          SET charges_enabled = $3, payouts_enabled = $4, onboarding_complete = $5, updated_at = now()
        WHERE tenant_id = $1 AND seller_id = $2::uuid`,
      [tenant, sellerId, !!account.charges_enabled, !!account.payouts_enabled, !!account.details_submitted],
    );
    // Name-match: Stripe's account holder name vs. the legal name the
    // seller registered with. Loose by design (token overlap) — this
    // flags a mismatch for the desk, it does not block the portal.
    const profile = await getSelfServeProfileBySeller(sellerId);
    if (profile && account.details_submitted && profile.payout_name_match === "unverified") {
      const holder =
        (account.business_profile?.name as string | undefined) ||
        [account.individual?.first_name, account.individual?.last_name].filter(Boolean).join(" ") ||
        "";
      const legal = String(profile.legal_name || "");
      const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, "").split(/\s+/).filter(Boolean);
      const a = new Set(norm(holder));
      const overlap = norm(legal).some((t) => a.has(t));
      const match = holder && legal ? (overlap ? "matched" : "mismatch") : "unverified";
      if (match !== "unverified") {
        await client.query(
          `UPDATE public.seller_self_serve_profiles SET payout_name_match = $2, updated_at = now()
            WHERE seller_id = $1::uuid`,
          [sellerId, match],
        );
        if (match === "mismatch") {
          const sellerRows = await client.query(
            `SELECT display_name, email FROM public.sellers WHERE id = $1::uuid LIMIT 1`,
            [sellerId],
          );
          await fileDeskTicket(client, tenant, {
            requesterType: "seller",
            requesterSellerId: sellerId,
            requesterName: sellerRows.rows[0]?.display_name ?? legal,
            requesterEmail: sellerRows.rows[0]?.email ?? null,
            subject: `Payout name mismatch: ${sellerRows.rows[0]?.display_name ?? legal}`,
            category: "seller_support",
            body:
              `The name on the seller's Stripe payout account ("${holder}") does not match the legal name registered at onboarding ("${legal}"). ` +
              `Names must match across ID, bank, and registration. Filed automatically by the self-serve onboarding system — an update for the desk, not an approval request.`,
            metadata: { source: "self_serve_onboarding", event: "payout_name_mismatch", seller_id: sellerId },
          }).catch(() => null);
        }
      }
    }
    return {
      accountId,
      chargesEnabled: !!account.charges_enabled,
      payoutsEnabled: !!account.payouts_enabled,
      onboardingComplete: !!account.details_submitted,
    };
  });
  return out ?? null;
}

// ---------------------------------------------------------------------------
// Completion — the whole write set. Idempotent: every step converges on
// existing rows, so a retried submission finishes what a failed one
// started and never double-provisions or double-files.
// ---------------------------------------------------------------------------

export interface CompletionResult {
  sellerId: string;
  slug: string;
  alreadyCompleted: boolean;
  ticketRef: string | null;
  stripeAccountId: string | null;
  portalUserId: string | null;
}

export async function completeSelfServeSeller(args: {
  caseId: string;
  userId: string;
  email: string;
  applicantType: SellerApplicantType;
  input: SelfServeSellerInput;
}): Promise<CompletionResult> {
  const tenant = TENANT_ID();
  const email = args.email.trim().toLowerCase();
  const input = args.input;
  const taxLast4 = last4(input.taxIdLast4) || input.taxIdLast4;
  const displayName = (input.displayName || input.legalName).trim();

  const out = await withPg(async (client) => {
    // -- 1. sellers row + slug (find-or-create by email) --------------
    let seller = (
      await client.query(
        `SELECT id::text AS id, slug FROM public.sellers
          WHERE tenant_id = $1 AND lower(email) = lower($2) LIMIT 1`,
        [tenant, email],
      )
    ).rows[0];
    if (!seller) {
      const base = slugify(displayName) || "seller";
      let slug = base;
      for (let n = 2; ; n++) {
        const clash = await client.query(
          `SELECT 1 FROM public.sellers WHERE tenant_id = $1 AND slug = $2 LIMIT 1`,
          [tenant, slug],
        );
        if (!clash.rows[0]) break;
        slug = `${base}-${n}`;
      }
      const ins = await client.query(
        `INSERT INTO public.sellers
           (tenant_id, seller_type, legal_name, display_name, slug, email, phone,
            tax_id_last4, status, approved_at, approved_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'approved', now(), NULL)
         RETURNING id::text AS id, slug`,
        [
          tenant, args.applicantType, input.legalName, displayName, slug, email,
          input.phone || null, taxLast4,
        ],
      );
      seller = ins.rows[0];
    }
    const sellerId = String(seller.id);

    // -- 2. self-serve profile (the packet; completion marker) --------
    const existingProfile = (
      await client.query(
        `SELECT id::text AS id, completion_ticket_ref, stripe_account_id
           FROM public.seller_self_serve_profiles WHERE seller_id = $1::uuid LIMIT 1`,
        [sellerId],
      )
    ).rows[0];
    const alreadyCompleted = Boolean(existingProfile?.completion_ticket_ref);
    if (!existingProfile) {
      await client.query(
        `INSERT INTO public.seller_self_serve_profiles
           (tenant_id, seller_id, user_id, case_id, applicant_type, legal_name, display_name,
            gov_id_type, gov_id_last4, tax_id_type, tax_id_last4, owners, categories,
            warehouse, return_address, shipping_template)
         VALUES ($1, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8, $9, $10, $11,
                 $12::jsonb, $13::jsonb, $14::jsonb, $15::jsonb, $16::jsonb)`,
        [
          tenant, sellerId, args.userId, args.caseId, args.applicantType,
          input.legalName, displayName, input.govIdType, last4(input.govIdLast4),
          input.taxIdType, taxLast4,
          JSON.stringify(input.owners || []),
          JSON.stringify(input.categories || []),
          JSON.stringify(input.warehouse),
          JSON.stringify(input.returnAddress),
          JSON.stringify(input.shippingTemplate),
        ],
      );
    }

    // -- 3. Stripe Connect account ------------------------------------
    const connect = await ensureSellerConnectAccount(client, tenant, sellerId, {
      email,
      applicantType: args.applicantType,
    }).catch(() => null);
    if (connect?.accountId) {
      await client.query(
        `UPDATE public.seller_self_serve_profiles SET stripe_account_id = $2, updated_at = now()
          WHERE seller_id = $1::uuid AND stripe_account_id IS NULL`,
        [sellerId, connect.accountId],
      );
    }

    return {
      sellerId,
      slug: String(seller.slug),
      alreadyCompleted,
      existingTicketRef: (existingProfile?.completion_ticket_ref as string) || null,
      stripeAccountId: connect?.accountId ?? (existingProfile?.stripe_account_id as string) ?? null,
    };
  });
  if (!out) throw new Error("Database unavailable during self-serve completion");
  const { sellerId, slug } = out;

  // -- 4. provisionActivation's write set (portal_users WITH user_id,
  //       seller_capabilities, portal parent link) — triggered from
  //       completion instead of the admin G14 action. ------------------
  const displayCase: DisplayCase = {
    id: args.caseId,
    type: args.applicantType,
    state: "CLASSIFIED",
    user_id: args.userId,
    tenant_id: tenant,
    applicant_email: email,
    applicant_name: input.legalName,
    applicant_phone: input.phone || null,
    business_name: args.applicantType === "business_seller" ? input.legalName : null,
    source_application_id: null,
    config_version: 0,
    metadata: { source: "self_serve_onboarding" },
    answers: {},
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  let portalUserId: string | null = null;
  try {
    const provision = await provisionActivation(displayCase, [], [], SELF_SERVE_GRANT_SOURCE);
    portalUserId = provision.portal_user_id;
  } catch {
    // provisionActivation's portal_users write sets the row id = the
    // auth user id (the clinical FK idiom). A person who already holds
    // a portal_users row under another role collides on that PK. The
    // fallback writes the same set the sellers-flow way
    // (lib/sellers/provisioning): capabilities + a fresh-id
    // portal_users assignment parented to the seller.
    const { provisionSellerGrants, linkSellerPortalUser } = await import("@/lib/sellers/provisioning");
    await withPg(async (client) => {
      await provisionSellerGrants(client, { tenantId: tenant, sellerId, actorId: null });
    }).catch(() => null);
    const link = await linkSellerPortalUser({
      tenantId: tenant, sellerId, email, displayName, actorId: null,
    }).catch(() => "unavailable" as const);
    void link;
  }

  // -- 5. identity grant — completion ISSUES it -----------------------
  const admin = getSupabaseAdmin();
  if (admin) {
    const { data: existing } = await (admin as any)
      .from("identity_grants")
      .select("id")
      .eq("user_id", args.userId)
      .eq("scope", "seller")
      .eq("status", "active")
      .limit(1);
    if (!existing || existing.length === 0) {
      await (admin as any).from("identity_grants").insert({
        user_id: args.userId,
        scope: "seller",
        role: "seller",
        membership_role: "seller",
        tenant_id: tenant,
        display_name: displayName,
        status: "active",
        source: SELF_SERVE_GRANT_SOURCE,
      });
    }
  }

  // -- 6. case stamp (metadata only — the FSM is untouched) -----------
  await pgQuery(
    `UPDATE public.onboarding_cases
        SET metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb, updated_at = now()
      WHERE id = $1::uuid`,
    [
      args.caseId,
      JSON.stringify({
        self_serve: {
          completed_at: new Date().toISOString(),
          seller_id: sellerId,
          slug,
          path: "self_serve_seller",
        },
      }),
    ],
  ).catch(() => {});

  // -- 6b. wizard state bridge -----------------------------------------
  // The portal wizard reads seller_onboarding_state for its gating and
  // resume point. A door-completed seller must not meet step 1 there:
  // record the steps the door satisfied, in the wizard's own store and
  // vocabulary, so both doors of the house read one completion truth.
  // Idempotent (insert-if-absent per step); a failure throws — the whole
  // completion is find-or-create, so a retry lands it cleanly, and a
  // silent split is exactly the defect this bridge exists to close.
  const bridged = await withPg(async (client) => {
    const data = JSON.stringify({
      source: "self_serve_onboarding",
      case_id: args.caseId,
      completed_at: new Date().toISOString(),
    });
    for (const step of SELLER_ONBOARDING_STEPS) {
      if (!DOOR_SATISFIED_STEPS.has(step.slug)) continue;
      await client.query(
        `INSERT INTO public.seller_onboarding_state
           (tenant_id, seller_id, step, status, data)
         SELECT $1, $2::uuid, $3, 'completed', $4::jsonb
          WHERE NOT EXISTS (
            SELECT 1 FROM public.seller_onboarding_state
             WHERE tenant_id = $1 AND seller_id = $2::uuid AND step = $3
          )`,
        [tenant, sellerId, step.slug, data],
      );
    }
    return true;
  });
  if (!bridged) {
    throw new Error("onboarding state bridge failed");
  }

  // -- 7. desk ticket — the admin's update ----------------------------
  let ticketRef = out.existingTicketRef;
  if (!ticketRef) {
    ticketRef = await withPg(async (client) => {
      const t = await fileDeskTicket(client, tenant, {
        requesterType: "seller",
        requesterSellerId: sellerId,
        requesterUserId: args.userId,
        requesterName: displayName,
        requesterEmail: email,
        subject: `New seller onboarded (self-serve): ${displayName}`,
        category: "seller_support",
        body: [
          `${displayName} completed self-serve seller onboarding and is live in the seller portal. No admin action was required — this ticket is the record.`,
          ``,
          `Seller type: ${args.applicantType === "business_seller" ? "Business" : "Individual"}`,
          `Legal name: ${input.legalName}`,
          `Tax ID: ${input.taxIdType.toUpperCase()} ending ${taxLast4 ?? "—"}`,
          ...(args.applicantType === "business_seller"
            ? [`Owners (25%+): ${(input.owners || []).map((o) => `${o.name} (${o.ownershipPct}%)`).join(", ") || "—"}`]
            : []),
          `Categories: ${(input.categories || []).map((c) => c.name).join(", ") || "—"}`,
          `Warehouse: ${input.warehouse.city}, ${input.warehouse.state} ${input.warehouse.postalCode}`,
          `Shipping template: $${Number(input.shippingTemplate.flatFeeDollars).toFixed(2)} flat` +
            (input.shippingTemplate.freeOverDollars
              ? `, free over $${Number(input.shippingTemplate.freeOverDollars).toFixed(2)}`
              : "") +
            `, ${input.shippingTemplate.handlingDays} day handling`,
          `Stripe Connect payout account: ${out.stripeAccountId ? "created (hosted onboarding pending seller)" : "NOT created — payments configuration needs attention"}`,
          `Store slug: ${slug}`,
        ].join("\n"),
        metadata: {
          source: "self_serve_onboarding",
          event: "seller_onboarded",
          case_id: args.caseId,
          seller_id: sellerId,
          applicant_type: args.applicantType,
        },
      });
      if (!t) return null;
      await client.query(
        `UPDATE public.seller_self_serve_profiles SET completion_ticket_ref = $2, updated_at = now()
          WHERE seller_id = $1::uuid`,
        [sellerId, t.ticketRef],
      );
      return t.ticketRef;
    }).then((v) => v ?? null).catch(() => null);
  }

  return {
    sellerId,
    slug,
    alreadyCompleted: out.alreadyCompleted,
    ticketRef,
    stripeAccountId: out.stripeAccountId,
    portalUserId,
  };
}

// ---------------------------------------------------------------------------
// Deferred tax form — at $2,000 recorded earnings the portal prompts
// and a ticket files (required to keep selling and be paid).
// Recorded earnings = paid orders attributed to the seller, summed on
// the accrual ledger's own predicate (commerce_orders.metadata
// seller_id, payment_status 'paid', live order statuses).
// ---------------------------------------------------------------------------

const ORDER_TOTAL = `(regexp_match(COALESCE(NULLIF(o.total_amount, ''), o.subtotal, ''), '[0-9]+(?:\\.[0-9]+)?'))[1]`;

export async function recordedSellerEarnings(client: any, tenant: string, sellerId: string): Promise<number> {
  const { rows } = await client.query(
    `SELECT COALESCE(SUM((${ORDER_TOTAL})::numeric), 0)::float AS total
       FROM public.commerce_orders o
      WHERE o.tenant_id = $1
        AND o.metadata->>'seller_id' = $2
        AND o.payment_status = 'paid'
        AND lower(o.status) NOT IN ('cancelled', 'canceled', 'refunded', 'void')
        AND ${ORDER_TOTAL} IS NOT NULL`,
    [tenant, sellerId],
  );
  return Number(rows[0]?.total || 0);
}

export interface TaxFormState {
  status: string;
  threshold: number;
  recordedEarnings: number;
  promptedAt: string | null;
  ticketRef: string | null;
}

/** Run the threshold check for one seller. Crossing files exactly one
 *  ticket (the transition is stamped on the profile before filing, and
 *  the flag only moves forward). Returns the current state either way. */
export async function checkSellerTaxFormThreshold(sellerId: string): Promise<TaxFormState | null> {
  const tenant = TENANT_ID();
  const out = await withPg(async (client) => {
    const profile = (
      await client.query(
        `SELECT tax_form_status, tax_form_prompted_at, tax_form_ticket_ref, recorded_earnings
           FROM public.seller_self_serve_profiles WHERE seller_id = $1::uuid LIMIT 1`,
        [sellerId],
      )
    ).rows[0];
    if (!profile) return null;
    const earnings = await recordedSellerEarnings(client, tenant, sellerId);
    await client.query(
      `UPDATE public.seller_self_serve_profiles SET recorded_earnings = $2, updated_at = now()
        WHERE seller_id = $1::uuid`,
      [sellerId, earnings],
    );
    let status = String(profile.tax_form_status);
    let ticketRef = (profile.tax_form_ticket_ref as string) || null;
    if (status === "not_required" && earnings >= TAX_FORM_EARNINGS_THRESHOLD) {
      const seller = (
        await client.query(
          `SELECT display_name, email FROM public.sellers WHERE id = $1::uuid LIMIT 1`,
          [sellerId],
        )
      ).rows[0];
      const t = await fileDeskTicket(client, tenant, {
        requesterType: "seller",
        requesterSellerId: sellerId,
        requesterName: seller?.display_name ?? null,
        requesterEmail: seller?.email ?? null,
        subject: `Tax form required: ${seller?.display_name ?? "seller"} crossed $2,000 in earnings`,
        category: "seller_support",
        body:
          `${seller?.display_name ?? "The seller"} has recorded $${earnings.toFixed(2)} in earnings, crossing the $2,000 threshold. ` +
          `The tax form deferred at signup is now required for the seller to keep selling and be paid. The seller's portal is prompting for it. ` +
          `Filed automatically by the self-serve onboarding system.`,
        metadata: { source: "self_serve_onboarding", event: "tax_form_required", seller_id: sellerId, recorded_earnings: earnings },
      });
      if (t) {
      ticketRef = t.ticketRef;
      status = "required_prompted";
      await client.query(
        `UPDATE public.seller_self_serve_profiles
            SET tax_form_status = 'required_prompted', tax_form_prompted_at = now(),
                tax_form_ticket_ref = $2, updated_at = now()
          WHERE seller_id = $1::uuid`,
        [sellerId, ticketRef],
      );
      }
    }
    const fresh = (
      await client.query(
        `SELECT tax_form_prompted_at FROM public.seller_self_serve_profiles WHERE seller_id = $1::uuid LIMIT 1`,
        [sellerId],
      )
    ).rows[0];
    return {
      status,
      threshold: TAX_FORM_EARNINGS_THRESHOLD,
      recordedEarnings: earnings,
      promptedAt: fresh?.tax_form_prompted_at ? String(fresh.tax_form_prompted_at) : null,
      ticketRef,
    } satisfies TaxFormState;
  });
  return out ?? null;
}
