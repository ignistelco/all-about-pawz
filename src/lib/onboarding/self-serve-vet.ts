/* eslint-disable @typescript-eslint/no-explicit-any */
// ---------------------------------------------------------------------------
// onboarding/self-serve-vet.ts — the self-serve VETERINARIAN completion
// path (owner rulings 2026-10-23: one engine, four doors, DONE = IN;
// signup is never blocked; state coverage grays ACTIVITIES, never
// entry). The front door mirrors the seller's shape — three steps,
// automated checks only — and completion provisions WITHOUT any admin
// action and WITHOUT any review state:
//
//   1. the vet self-serve profile (the packet: practice + directory
//      fields, licensed states with their license records, the VCPR
//      attestation, and the vet's own rates);
//   2. the per-state capability classification (evaluateVetEligibility,
//      reused): a covered state (clinical.state_vcpr_rules, read live)
//      routes to the full telemedicine path; any other state routes to
//      ACTIVE_REFERRAL_ONLY — the vet still receives referrals and
//      leads everywhere; only the telemedicine ACTIVITIES differ;
//   3. provisionActivation's write set, reused (portal user,
//      clinical.vet_profiles, the clinical.veterinarians roster row,
//      per-state license rows), triggered from completion instead of
//      an admin approval event;
//   4. an identity_grants row (scope vet, source
//      'self_serve_onboarding') — completion ISSUES the grant, so the
//      vet carries the vet portal (and their standing customer portal)
//      from first sign-in;
//   5. a desk ticket (the admin's update — the record of the signup
//      and the submitted records, never an approval request).
//
// Submitting records in a covered state is documentation for the
// file. Nothing here adjudicates them, and nothing here can refuse a
// signup: eligibility classifies activities, it never gates entry.
// ---------------------------------------------------------------------------

import { withPg, TENANT_ID } from "@/lib/crm/enterprise";
import { pgQuery } from "@/lib/pg";
import { getSupabaseAdmin } from "@/lib/pawz-auth";
import { provisionActivation } from "@/app/api/admin/onboarding/_provision";
import type { DisplayCase, DisplayCapability } from "@/app/api/admin/onboarding/_shared";
import { fileDeskTicket } from "./desk-ticket";
import { evaluateVetEligibility, type VetEligibilityResult } from "./vet";
import { SELF_SERVE_GRANT_SOURCE } from "./self-serve-seller";

export interface VetStateRecord {
  state: string;
  licenseNumber?: string | null;
  expiresAt?: string | null;
}

export interface SelfServeVetInput {
  fullName: string;
  practiceName?: string | null;
  phone?: string | null;
  website?: string | null;
  specialty?: string | null;
  states: VetStateRecord[];
  vcprAttested: boolean;
  rates: {
    videoConsultDollars?: number | null;
    followUpDollars?: number | null;
    inPersonExamDollars?: number | null;
  };
}

export async function getSelfServeVetProfileByUser(userId: string): Promise<any | null> {
  const rows = await pgQuery(
    `SELECT * FROM public.vet_self_serve_profiles WHERE user_id = $1::uuid LIMIT 1`,
    [userId],
  ).catch(() => [] as any[]);
  return rows[0] ?? null;
}

/** Per-state telemedicine paths for a case, read from the capability
 * rows the classifier wrote (full = telemedicine active for that
 * state; referral = leads/referrals only, activities grayed). */
export async function getVetCasePaths(caseId: string): Promise<Array<{ state: string; path: "full" | "referral" }>> {
  const rows = await pgQuery<{ jurisdiction: string; data: any }>(
    `SELECT jurisdiction, data FROM public.capabilities
      WHERE case_id = $1::uuid AND capability = 'telemedicine' ORDER BY jurisdiction`,
    [caseId],
  ).catch(() => [] as { jurisdiction: string; data: any }[]);
  return rows.map((r) => ({
    state: String(r.jurisdiction),
    path: (r.data?.path === "full" ? "full" : "referral") as "full" | "referral",
  }));
}

export interface VetCompletionResult {
  alreadyCompleted: boolean;
  ticketRef: string | null;
  portalUserId: string | null;
  paths: Array<{ state: string; path: "full" | "referral" }>;
}

export async function completeSelfServeVet(args: {
  caseId: string;
  userId: string;
  email: string;
  input: SelfServeVetInput;
}): Promise<VetCompletionResult> {
  const tenant = TENANT_ID();
  const email = args.email.trim().toLowerCase();
  const input = args.input;
  const states = (input.states || [])
    .map((s) => ({
      state: String(s.state || "").trim().toUpperCase(),
      licenseNumber: s.licenseNumber?.trim() || null,
      expiresAt: s.expiresAt || null,
    }))
    .filter((s) => /^[A-Z]{2}$/.test(s.state));
  const primary = states[0];

  // -- 1. self-serve profile (the packet; completion marker) ---------
  const existing = await getSelfServeVetProfileByUser(args.userId);
  const alreadyCompleted = Boolean(existing?.completion_ticket_ref);
  await withPg(async (client) => {
    await client.query(
      `INSERT INTO public.vet_self_serve_profiles
         (tenant_id, user_id, case_id, full_name, practice_name, email, phone,
          website, specialty, states, vcpr_attested, vcpr_attested_at, rates)
       VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $10::jsonb,
               $11, CASE WHEN $11 THEN now() ELSE NULL END, $12::jsonb)
       ON CONFLICT (user_id) DO UPDATE SET
         case_id = EXCLUDED.case_id, full_name = EXCLUDED.full_name,
         practice_name = EXCLUDED.practice_name, email = EXCLUDED.email,
         phone = EXCLUDED.phone, website = EXCLUDED.website,
         specialty = EXCLUDED.specialty, states = EXCLUDED.states,
         vcpr_attested = EXCLUDED.vcpr_attested,
         vcpr_attested_at = COALESCE(public.vet_self_serve_profiles.vcpr_attested_at, EXCLUDED.vcpr_attested_at),
         rates = EXCLUDED.rates, updated_at = now()`,
      [
        tenant, args.userId, args.caseId, input.fullName.trim(),
        input.practiceName?.trim() || null, email, input.phone?.trim() || null,
        input.website?.trim() || null, input.specialty?.trim() || null,
        JSON.stringify(states), Boolean(input.vcprAttested),
        JSON.stringify(input.rates || {}),
      ],
    );
  });

  // -- 2. case stamp: the eligibility classifier reads the case's
  //       metadata answers (statesLicensed / licenses). --------------
  await pgQuery(
    `UPDATE public.onboarding_cases
        SET metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb, updated_at = now()
      WHERE id = $1::uuid`,
    [
      args.caseId,
      JSON.stringify({
        statesLicensed: states.map((s) => s.state),
        licenses: states.map((s) => ({
          state: s.state,
          license_no: s.licenseNumber,
          expires_at: s.expiresAt,
        })),
        self_serve: {
          completed_at: new Date().toISOString(),
          path: "self_serve_vet",
          vcpr_attested: Boolean(input.vcprAttested),
        },
      }),
    ],
  ).catch(() => {});

  // -- 2b. directory claim stamp: when this application began as a
  //        claim-your-profile claim (POST /api/directory/claim), the
  //        completed, license-attested application IS the claim — the
  //        referral listing stamps claimed, first completion wins. ---
  await pgQuery(
    `UPDATE clinical.vet_referrals vr
        SET claimed_at = now(), claimed_application_id = $1::uuid
       FROM public.onboarding_cases oc
      WHERE oc.id = $1::uuid
        AND vr.tenant_id = $2
        AND vr.id = (oc.metadata ->> 'referral_id')::uuid
        AND vr.claimed_at IS NULL`,
    [args.caseId, tenant],
  ).catch(() => {});

  // -- 3. per-state capability classification (never blocks) ---------
  let eligibility: VetEligibilityResult | null = null;
  if (states.length > 0) {
    eligibility = await evaluateVetEligibility(args.caseId).catch(() => null);
  }
  const paths = (eligibility?.states || states.map((s) => ({
    state: s.state,
    path: "referral" as const,
  }))).map((s) => ({ state: s.state, path: s.path }));

  // -- 4. provisionActivation's write set (portal user, vet_profiles,
  //       roster, per-state license rows) ----------------------------
  const displayCase: DisplayCase = {
    id: args.caseId,
    type: "veterinarian",
    state: "CLASSIFIED",
    user_id: args.userId,
    tenant_id: tenant,
    applicant_email: email,
    applicant_name: input.fullName.trim(),
    applicant_phone: input.phone || null,
    business_name: input.practiceName?.trim() || null,
    source_application_id: null,
    config_version: 0,
    metadata: { source: "self_serve_onboarding" },
    answers: {
      license_number: primary?.licenseNumber || null,
      license_state: primary?.state || null,
      license_expires_at: primary?.expiresAt || null,
      specialty: input.specialty || null,
      practice_name: input.practiceName || null,
    },
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  const capabilities: DisplayCapability[] = states.map((s) => ({
    id: "",
    capability: "telemedicine",
    jurisdiction: s.state,
    status: "active",
    license_no: s.licenseNumber,
    expires_at: s.expiresAt,
    data: {},
  }));
  let portalUserId: string | null = null;
  try {
    const provision = await provisionActivation(displayCase, [], capabilities, SELF_SERVE_GRANT_SOURCE);
    portalUserId = provision.portal_user_id;
  } catch {
    portalUserId = null;
  }

  // -- 5. identity grant — completion ISSUES it ----------------------
  const admin = getSupabaseAdmin();
  if (admin) {
    const { data: existingGrant } = await (admin as any)
      .from("identity_grants")
      .select("id")
      .eq("user_id", args.userId)
      .eq("scope", "vet")
      .eq("status", "active")
      .limit(1);
    if (!existingGrant || existingGrant.length === 0) {
      await (admin as any).from("identity_grants").insert({
        user_id: args.userId,
        scope: "vet",
        role: "vet",
        membership_role: "vet",
        tenant_id: tenant,
        display_name: input.fullName.trim(),
        status: "active",
        source: SELF_SERVE_GRANT_SOURCE,
      });
    }
  }

  // -- 6. desk ticket — the admin's update (records filed) -----------
  let ticketRef = existing?.completion_ticket_ref ?? null;
  if (!ticketRef) {
    ticketRef = await withPg(async (client) => {
      const t = await fileDeskTicket(client, tenant, {
        requesterType: "vet",
        requesterUserId: args.userId,
        requesterName: input.fullName.trim(),
        requesterEmail: email,
        subject: `New veterinarian onboarded (self-serve): ${input.fullName.trim()}`,
        category: "general",
        body: [
          `${input.fullName.trim()} completed self-serve veterinarian onboarding and is live in the vet portal. No admin action was required — this ticket is the record, including the records they submitted.`,
          ``,
          `Practice: ${input.practiceName || "—"}`,
          `Specialty: ${input.specialty || "—"}`,
          `Directory contact: ${email}${input.website ? ` · ${input.website}` : ""}${input.phone ? ` · ${input.phone}` : ""}`,
          `VCPR attestation: ${input.vcprAttested ? "attested" : "not attested"}`,
          `Licensed states: ${states.map((s) => `${s.state} (license ${s.licenseNumber || "—"}, expires ${s.expiresAt || "—"})`).join("; ") || "—"}`,
          `Telemedicine path by state: ${paths.map((p) => `${p.state} → ${p.path === "full" ? "telemedicine active" : "referral only (activities grayed)"}`).join("; ") || "—"}`,
          `Their rates: video consult ${input.rates?.videoConsultDollars != null ? `$${input.rates.videoConsultDollars}` : "—"}, follow-up ${input.rates?.followUpDollars != null ? `$${input.rates.followUpDollars}` : "—"}, in-person exam ${input.rates?.inPersonExamDollars != null ? `$${input.rates.inPersonExamDollars}` : "—"}`,
        ].join("\n"),
        metadata: {
          source: "self_serve_onboarding",
          event: "vet_onboarded",
          case_id: args.caseId,
          states: states.map((s) => s.state),
          paths,
        },
      });
      if (t) {
        await client.query(
          `UPDATE public.vet_self_serve_profiles SET completion_ticket_ref = $2, updated_at = now()
            WHERE user_id = $1::uuid`,
          [args.userId, t.ticketRef],
        );
      }
      return t?.ticketRef ?? null;
    }).then((v) => v ?? null).catch(() => null);
  }

  return { alreadyCompleted, ticketRef, portalUserId, paths };
}
