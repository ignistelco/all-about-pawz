/* eslint-disable @typescript-eslint/no-explicit-any */
// ---------------------------------------------------------------------------
// onboarding/self-serve-pharmacy.ts — the self-serve PHARMACY
// completion path (owner ruling 2026-10-23: one engine, four doors,
// DONE = IN). It supersedes the Phase-1 manual posture (2026-10-14:
// one national partner, admin-created cases) — under the four-doors
// ruling the pharmacy partner is a lead purchaser who signs up like
// every other partner, and completion provisions WITHOUT any admin
// action and WITHOUT any review state:
//
//   1. the pharmacy self-serve profile (the packet: pharmacy +
//      contact, the state license record, ship-to states);
//   2. provisionActivation's write set, reused (portal user,
//      clinical.pharmacy_profiles), triggered from completion
//      instead of an admin approval event;
//   3. an identity_grants row (scope pharmacy, source
//      'self_serve_onboarding') — completion ISSUES the grant, so the
//      pharmacy carries its portal (and the standing customer portal)
//      from first sign-in;
//   4. a desk ticket (the admin's update — the record of the signup,
//      never an approval request).
//
// The §1.7 packet (DEA / Vet-VIPPS / insurance / W-9) continues to be
// administered on the provisioned profile in the portal after
// signup, exactly as provisionActivation's pharmacy branch notes —
// post-signup administration, never a gate at this door.
// ---------------------------------------------------------------------------

import { withPg, TENANT_ID } from "@/lib/crm/enterprise";
import { pgQuery } from "@/lib/pg";
import { getSupabaseAdmin } from "@/lib/pawz-auth";
import { provisionActivation } from "@/app/api/admin/onboarding/_provision";
import type { DisplayCase } from "@/app/api/admin/onboarding/_shared";
import { fileDeskTicket } from "./desk-ticket";
import { SELF_SERVE_GRANT_SOURCE } from "./self-serve-seller";

export interface SelfServePharmacyInput {
  pharmacyName: string;
  contactName?: string | null;
  phone?: string | null;
  website?: string | null;
  licenseNumber?: string | null;
  licenseState?: string | null;
  licenseExpiresAt?: string | null;
  shipToStates: string[];
}

export async function getSelfServePharmacyProfileByUser(userId: string): Promise<any | null> {
  const rows = await pgQuery(
    `SELECT * FROM public.pharmacy_self_serve_profiles WHERE user_id = $1::uuid LIMIT 1`,
    [userId],
  ).catch(() => [] as any[]);
  return rows[0] ?? null;
}

export interface PharmacyCompletionResult {
  alreadyCompleted: boolean;
  ticketRef: string | null;
  portalUserId: string | null;
}

export async function completeSelfServePharmacy(args: {
  caseId: string;
  userId: string;
  email: string;
  input: SelfServePharmacyInput;
}): Promise<PharmacyCompletionResult> {
  const tenant = TENANT_ID();
  const email = args.email.trim().toLowerCase();
  const input = args.input;
  const shipToStates = (input.shipToStates || [])
    .map((s) => String(s).trim().toUpperCase())
    .filter((s) => /^[A-Z]{2}$/.test(s));

  const existing = await getSelfServePharmacyProfileByUser(args.userId);
  const alreadyCompleted = Boolean(existing?.completion_ticket_ref);
  await withPg(async (client) => {
    await client.query(
      `INSERT INTO public.pharmacy_self_serve_profiles
         (tenant_id, user_id, case_id, pharmacy_name, contact_name, email, phone,
          website, license_number, license_state, license_expires_at, ship_to_states)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $10, $11::date, $12::jsonb)
       ON CONFLICT (user_id) DO UPDATE SET
         case_id = EXCLUDED.case_id, pharmacy_name = EXCLUDED.pharmacy_name,
         contact_name = EXCLUDED.contact_name, email = EXCLUDED.email,
         phone = EXCLUDED.phone, website = EXCLUDED.website,
         license_number = EXCLUDED.license_number, license_state = EXCLUDED.license_state,
         license_expires_at = EXCLUDED.license_expires_at,
         ship_to_states = EXCLUDED.ship_to_states, updated_at = now()`,
      [
        tenant, args.userId, args.caseId, input.pharmacyName.trim(),
        input.contactName?.trim() || null, email, input.phone?.trim() || null,
        input.website?.trim() || null, input.licenseNumber?.trim() || null,
        input.licenseState?.trim().toUpperCase() || null,
        input.licenseExpiresAt || null, JSON.stringify(shipToStates),
      ],
    );
  });

  await pgQuery(
    `UPDATE public.onboarding_cases
        SET metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb, updated_at = now()
      WHERE id = $1::uuid`,
    [
      args.caseId,
      JSON.stringify({
        self_serve: {
          completed_at: new Date().toISOString(),
          path: "self_serve_pharmacy",
          ship_to_states: shipToStates,
        },
      }),
    ],
  ).catch(() => {});

  const displayCase: DisplayCase = {
    id: args.caseId,
    type: "pharmacy",
    state: "CLASSIFIED",
    user_id: args.userId,
    tenant_id: tenant,
    applicant_email: email,
    applicant_name: input.contactName?.trim() || input.pharmacyName.trim(),
    applicant_phone: input.phone || null,
    business_name: input.pharmacyName.trim(),
    source_application_id: null,
    config_version: 0,
    metadata: { source: "self_serve_onboarding" },
    answers: {
      pharmacy_name: input.pharmacyName.trim(),
      license_number: input.licenseNumber || null,
      license_state: input.licenseState?.toUpperCase() || null,
      license_expires_at: input.licenseExpiresAt || null,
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

  const admin = getSupabaseAdmin();
  if (admin) {
    const { data: existingGrant } = await (admin as any)
      .from("identity_grants")
      .select("id")
      .eq("user_id", args.userId)
      .eq("scope", "pharmacy")
      .eq("status", "active")
      .limit(1);
    if (!existingGrant || existingGrant.length === 0) {
      await (admin as any).from("identity_grants").insert({
        user_id: args.userId,
        scope: "pharmacy",
        role: "pharmacy",
        membership_role: "pharmacy",
        tenant_id: tenant,
        display_name: input.pharmacyName.trim(),
        status: "active",
        source: SELF_SERVE_GRANT_SOURCE,
      });
    }
  }

  let ticketRef = existing?.completion_ticket_ref ?? null;
  if (!ticketRef) {
    ticketRef = await withPg(async (client) => {
      const t = await fileDeskTicket(client, tenant, {
        requesterType: "pharmacy",
        requesterUserId: args.userId,
        requesterName: input.pharmacyName.trim(),
        requesterEmail: email,
        subject: `New pharmacy partner onboarded (self-serve): ${input.pharmacyName.trim()}`,
        category: "general",
        body: [
          `${input.pharmacyName.trim()} completed self-serve pharmacy onboarding and is live in its portal. No admin action was required — this ticket is the record.`,
          ``,
          `Contact: ${input.contactName || "—"} · ${email}${input.phone ? ` · ${input.phone}` : ""}${input.website ? ` · ${input.website}` : ""}`,
          `License: ${input.licenseState || "—"} ${input.licenseNumber || "—"}, expires ${input.licenseExpiresAt || "—"}`,
          `Ships to: ${shipToStates.join(", ") || "—"}`,
          `The §1.7 packet (DEA / Vet-VIPPS / insurance / W-9) is administered on the pharmacy's profile in the portal from here.`,
        ].join("\n"),
        metadata: {
          source: "self_serve_onboarding",
          event: "pharmacy_onboarded",
          case_id: args.caseId,
          ship_to_states: shipToStates,
        },
      });
      if (t) {
        await client.query(
          `UPDATE public.pharmacy_self_serve_profiles SET completion_ticket_ref = $2, updated_at = now()
            WHERE user_id = $1::uuid`,
          [args.userId, t.ticketRef],
        );
      }
      return t?.ticketRef ?? null;
    }).then((v) => v ?? null).catch(() => null);
  }

  return { alreadyCompleted, ticketRef, portalUserId };
}
