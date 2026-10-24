/* eslint-disable @typescript-eslint/no-explicit-any */
// ---------------------------------------------------------------------------
// onboarding/self-serve-groomer.ts — the self-serve GROOMING
// completions (owner rulings: partners are Leashed subscribers or
// lead purchasers, never applicants under review; there is no
// franchise — the page's own two models, per its header: leads
// partners and the Leashed software partner). Neither path has a
// review state; both complete at the door:
//
//   LEADS (case type "groomer") — the partner receives grooming
//   demand in the areas they serve. Completion writes the packet
//   (business, services + their rates, service area), runs
//   provisionActivation's groomer write set (portal user on the
//   master tenant), issues the identity grant (the groomer_partner
//   shape: scope employee / role groomer), and files the desk
//   ticket that is the admin's record.
//
//   LEASHED (case type "franchise" — the internal key only; the
//   customer-facing label is "Leashed software partner") — the
//   partner is a paying SaaS subscriber. Completion runs
//   provisionBusinessTenant: their tenant, module grants, portal
//   user + grant, marketplace face, Stripe customer and the 30-day
//   free-trial subscription at the configured Leashed price (card
//   up front per the trial terms inside that writer). A paying
//   subscriber is provisioned by their subscription — nothing waits
//   on an admin.
//
// Services + rates are captured on the packet either way (the
// owner's ruling: ask groomers their rates), ready for their
// catalog in the portal.
// ---------------------------------------------------------------------------

import { withPg, TENANT_ID } from "@/lib/crm/enterprise";
import { pgQuery } from "@/lib/pg";
import { getSupabaseAdmin } from "@/lib/pawz-auth";
import { provisionActivation } from "@/app/api/admin/onboarding/_provision";
import type { DisplayCase } from "@/app/api/admin/onboarding/_shared";
import { provisionBusinessTenant } from "@/lib/tenants/provision";
import { fileDeskTicket } from "./desk-ticket";
import { SELF_SERVE_GRANT_SOURCE } from "./self-serve-seller";

export interface GroomerServiceRate {
  name: string;
  priceDollars?: number | null;
  durationMinutes?: number | null;
}

export interface SelfServeGroomerInput {
  businessName: string;
  ownerName?: string | null;
  phone?: string | null;
  website?: string | null;
  mobile: boolean;
  services: GroomerServiceRate[];
  serviceArea: { zips?: string[]; cities?: string[]; radiusMiles?: number | null };
  location: { line1?: string; city?: string; state?: string; postalCode?: string };
}

/** Shared request-body parsing for the groomer doors (leads +
 * Leashed routes carry identical packets). */
export function parseGroomerInput(b: any): { input?: SelfServeGroomerInput; error?: string } {
  const str = (v: unknown, max = 200): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const num = (v: unknown): number | null => {
    const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
    return Number.isFinite(n) ? n : null;
  };
  const businessName = str(b?.businessName, 160);
  if (!businessName) return { error: "Enter your business name." };
  const services = (Array.isArray(b?.services) ? b.services : [])
    .map((s: any) => ({
      name: str(s?.name, 120),
      priceDollars: num(s?.priceDollars),
      durationMinutes: num(s?.durationMinutes),
    }))
    .filter((s: any) => s.name);
  if (services.length === 0) {
    return { error: "Add at least one service with its rate — your services and rates are part of your partner profile." };
  }
  return {
    input: {
      businessName,
      ownerName: str(b.ownerName, 160) || null,
      phone: str(b.phone, 40) || null,
      website: str(b.website, 200) || null,
      mobile: b.mobile === true,
      services,
      serviceArea: {
        zips: (Array.isArray(b.serviceArea?.zips) ? b.serviceArea.zips : []).map((z: unknown) => str(z, 10)).filter(Boolean),
        cities: (Array.isArray(b.serviceArea?.cities) ? b.serviceArea.cities : []).map((c: unknown) => str(c, 80)).filter(Boolean),
        radiusMiles: num(b.serviceArea?.radiusMiles),
      },
      location: {
        line1: str(b.location?.line1, 200),
        city: str(b.location?.city, 120),
        state: str(b.location?.state, 60),
        postalCode: str(b.location?.postalCode, 20),
      },
    },
  };
}

export async function getSelfServeGroomerProfileByUser(userId: string): Promise<any | null> {
  const rows = await pgQuery(
    `SELECT * FROM public.groomer_self_serve_profiles WHERE user_id = $1::uuid LIMIT 1`,
    [userId],
  ).catch(() => [] as any[]);
  return rows[0] ?? null;
}

async function upsertGroomerProfile(args: {
  userId: string;
  caseId: string;
  email: string;
  model: "leads" | "leashed";
  input: SelfServeGroomerInput;
}): Promise<any | null> {
  const tenant = TENANT_ID();
  const input = args.input;
  await withPg(async (client) => {
    await client.query(
      `INSERT INTO public.groomer_self_serve_profiles
         (tenant_id, user_id, case_id, model, business_name, owner_name, email,
          phone, website, mobile, services, service_area, location)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13::jsonb)
       ON CONFLICT (user_id) DO UPDATE SET
         case_id = EXCLUDED.case_id, model = EXCLUDED.model,
         business_name = EXCLUDED.business_name, owner_name = EXCLUDED.owner_name,
         email = EXCLUDED.email, phone = EXCLUDED.phone, website = EXCLUDED.website,
         mobile = EXCLUDED.mobile, services = EXCLUDED.services,
         service_area = EXCLUDED.service_area, location = EXCLUDED.location,
         updated_at = now()`,
      [
        tenant, args.userId, args.caseId, args.model, input.businessName.trim(),
        input.ownerName?.trim() || null, args.email, input.phone?.trim() || null,
        input.website?.trim() || null, Boolean(input.mobile),
        JSON.stringify(input.services || []),
        JSON.stringify(input.serviceArea || {}),
        JSON.stringify(input.location || {}),
      ],
    );
  });
  return getSelfServeGroomerProfileByUser(args.userId);
}

function servicesSummary(input: SelfServeGroomerInput): string {
  return (input.services || [])
    .map((s) => `${s.name}${s.priceDollars != null ? ` — $${s.priceDollars}` : ""}${s.durationMinutes != null ? ` (${s.durationMinutes} min)` : ""}`)
    .join("; ") || "—";
}

function areaSummary(input: SelfServeGroomerInput): string {
  const a = input.serviceArea || {};
  const parts = [
    ...(a.cities || []),
    ...((a.zips || []).length ? [`ZIPs ${(a.zips || []).join(", ")}`] : []),
    ...(a.radiusMiles != null ? [`${a.radiusMiles} mi radius`] : []),
  ];
  return parts.join(" · ") || "—";
}

// ---------------------------------------------------------------------------
// LEADS completion
// ---------------------------------------------------------------------------

export interface GroomerLeadsResult {
  alreadyCompleted: boolean;
  ticketRef: string | null;
  portalUserId: string | null;
}

export async function completeSelfServeGroomerLeads(args: {
  caseId: string;
  userId: string;
  email: string;
  input: SelfServeGroomerInput;
}): Promise<GroomerLeadsResult> {
  const tenant = TENANT_ID();
  const email = args.email.trim().toLowerCase();
  const input = args.input;

  const before = await getSelfServeGroomerProfileByUser(args.userId);
  const alreadyCompleted = Boolean(before?.completion_ticket_ref);
  await upsertGroomerProfile({ userId: args.userId, caseId: args.caseId, email, model: "leads", input });

  await pgQuery(
    `UPDATE public.onboarding_cases
        SET metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb, updated_at = now()
      WHERE id = $1::uuid`,
    [
      args.caseId,
      JSON.stringify({
        self_serve: {
          completed_at: new Date().toISOString(),
          path: "self_serve_groomer_leads",
          services: input.services,
          service_area: input.serviceArea,
        },
      }),
    ],
  ).catch(() => {});

  const displayCase: DisplayCase = {
    id: args.caseId,
    type: "groomer",
    state: "CLASSIFIED",
    user_id: args.userId,
    tenant_id: tenant,
    applicant_email: email,
    applicant_name: input.ownerName?.trim() || input.businessName.trim(),
    applicant_phone: input.phone || null,
    business_name: input.businessName.trim(),
    source_application_id: null,
    config_version: 0,
    metadata: { source: "self_serve_onboarding" },
    answers: {
      business_name: input.businessName.trim(),
      services: input.services,
      service_area: input.serviceArea,
      mobile: input.mobile,
    },
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  let portalUserId: string | null = null;
  try {
    const provision = await provisionActivation(displayCase, [], [], SELF_SERVE_GRANT_SOURCE);
    portalUserId = provision.portal_user_id;
  } catch {
    portalUserId = null;
  }

  // identity grant — the groomer_partner shape (scope employee /
  // role groomer), issued by completion with self-serve provenance.
  const admin = getSupabaseAdmin();
  if (admin) {
    const { data: existingGrant } = await (admin as any)
      .from("identity_grants")
      .select("id")
      .eq("user_id", args.userId)
      .eq("scope", "employee")
      .eq("membership_role", "groomer_partner")
      .eq("status", "active")
      .limit(1);
    if (!existingGrant || existingGrant.length === 0) {
      await (admin as any).from("identity_grants").insert({
        user_id: args.userId,
        scope: "employee",
        role: "groomer",
        membership_role: "groomer_partner",
        tenant_id: tenant,
        display_name: input.businessName.trim(),
        status: "active",
        source: SELF_SERVE_GRANT_SOURCE,
      });
    }
  }

  let ticketRef = before?.completion_ticket_ref ?? null;
  if (!ticketRef) {
    ticketRef = await withPg(async (client) => {
      const t = await fileDeskTicket(client, tenant, {
        // support_tickets' requester CHECK: 'employee' requires a
        // crm_staff id (platform staff — a partner is not staff), and
        // there is no 'groomer' requester type. A leads partner is an
        // external requester in the desk's vocabulary (name + email,
        // no internal ids); the partner semantics ride in metadata.
        // Filing as 'employee' violated the CHECK and the ticket was
        // silently lost — the door reported completion with no record.
        requesterType: "external",
        requesterUserId: args.userId,
        requesterName: input.businessName.trim(),
        requesterEmail: email,
        subject: `New grooming partner onboarded (self-serve, leads): ${input.businessName.trim()}`,
        category: "general",
        body: [
          `${input.businessName.trim()} completed self-serve grooming partner onboarding (leads model) and is live. No admin action was required — this ticket is the record.`,
          ``,
          `Owner: ${input.ownerName || "—"} · ${email}${input.phone ? ` · ${input.phone}` : ""}${input.website ? ` · ${input.website}` : ""}`,
          `Mobile unit: ${input.mobile ? "yes" : "no"}`,
          `Services + rates: ${servicesSummary(input)}`,
          `Service area: ${areaSummary(input)}`,
        ].join("\n"),
        metadata: {
          source: "self_serve_onboarding",
          event: "groomer_leads_onboarded",
          case_id: args.caseId,
        },
      });
      if (t) {
        await client.query(
          `UPDATE public.groomer_self_serve_profiles SET completion_ticket_ref = $2, updated_at = now()
            WHERE user_id = $1::uuid`,
          [args.userId, t.ticketRef],
        );
      }
      return t?.ticketRef ?? null;
    }).then((v) => v ?? null).catch(() => null);
  }

  return { alreadyCompleted, ticketRef, portalUserId };
}

// ---------------------------------------------------------------------------
// LEASHED completion (the software partner — a paying subscriber)
// ---------------------------------------------------------------------------

export interface GroomerLeashedResult {
  ok: boolean;
  code?: string;
  error?: string;
  alreadyCompleted?: boolean;
  ticketRef?: string | null;
  tenantId?: string;
  slug?: string;
  subscriptionStatus?: string | null;
}

export async function completeSelfServeGroomerLeashed(args: {
  caseId: string;
  userId: string;
  email: string;
  input: SelfServeGroomerInput;
}): Promise<GroomerLeashedResult> {
  const tenant = TENANT_ID();
  const email = args.email.trim().toLowerCase();
  const input = args.input;

  const before = await getSelfServeGroomerProfileByUser(args.userId);
  const alreadyCompleted = Boolean(before?.completion_ticket_ref);
  await upsertGroomerProfile({ userId: args.userId, caseId: args.caseId, email, model: "leashed", input });

  const provision = await provisionBusinessTenant({
    caseId: args.caseId,
    businessName: input.businessName.trim(),
    ownerName: input.ownerName?.trim() || null,
    ownerEmail: email,
    ownerPhone: input.phone?.trim() || null,
    actor: SELF_SERVE_GRANT_SOURCE,
    answers: {
      locations: [input.location || {}],
      services: input.services,
      service_area: input.serviceArea,
      source: "self_serve_onboarding",
    },
  });
  if (!provision.ok) {
    return { ok: false, code: provision.code, error: provision.error, alreadyCompleted };
  }

  await withPg(async (client) => {
    await client.query(
      `UPDATE public.groomer_self_serve_profiles
          SET leashed_tenant_id = $2::uuid, leashed_slug = $3, subscription_status = $4, updated_at = now()
        WHERE user_id = $1::uuid`,
      [args.userId, provision.tenantId, provision.slug, provision.subscriptionStatus],
    );
  }).catch(() => {});

  await pgQuery(
    `UPDATE public.onboarding_cases
        SET metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb, updated_at = now()
      WHERE id = $1::uuid`,
    [
      args.caseId,
      JSON.stringify({
        self_serve: {
          completed_at: new Date().toISOString(),
          path: "self_serve_leashed",
          tenant_id: provision.tenantId,
          slug: provision.slug,
          subscription_status: provision.subscriptionStatus,
        },
      }),
    ],
  ).catch(() => {});

  let ticketRef = before?.completion_ticket_ref ?? null;
  if (!ticketRef) {
    ticketRef = await withPg(async (client) => {
      const t = await fileDeskTicket(client, tenant, {
        requesterType: "seller",
        requesterSellerId: provision.sellerId,
        requesterUserId: args.userId,
        requesterName: input.businessName.trim(),
        requesterEmail: email,
        subject: `New Leashed subscriber onboarded (self-serve): ${input.businessName.trim()}`,
        category: "general",
        body: [
          `${input.businessName.trim()} completed self-serve Leashed onboarding and their workspace is provisioned. No admin action was required — this ticket is the record.`,
          ``,
          `Workspace: ${provision.slug}.aapawz.com (tenant ${provision.tenantId})`,
          `Subscription: ${provision.subscriptionStatus || "—"} (30-day free trial at the Leashed price, then $79/mo; card on file per the trial terms)`,
          `Owner: ${input.ownerName || "—"} · ${email}${input.phone ? ` · ${input.phone}` : ""}`,
          `Services + rates captured: ${servicesSummary(input)}`,
        ].join("\n"),
        metadata: {
          source: "self_serve_onboarding",
          event: "leashed_subscriber_onboarded",
          case_id: args.caseId,
          tenant_id: provision.tenantId,
          slug: provision.slug,
        },
      });
      if (t) {
        await client.query(
          `UPDATE public.groomer_self_serve_profiles SET completion_ticket_ref = $2, updated_at = now()
            WHERE user_id = $1::uuid`,
          [args.userId, t.ticketRef],
        );
      }
      return t?.ticketRef ?? null;
    }).then((v) => v ?? null).catch(() => null);
  }

  return {
    ok: true,
    alreadyCompleted,
    ticketRef,
    tenantId: provision.tenantId,
    slug: provision.slug,
    subscriptionStatus: provision.subscriptionStatus,
  };
}
