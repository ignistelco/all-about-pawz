import "server-only";
import { pgExec, pgQuery } from "@/lib/pg";
import { createOnboardingCase } from "./engine";
import { TYPE_GATES } from "./gates-config";
import type { OnboardingCaseWithGates } from "./types";

// ============================================================================
// onboarding/pharmacy.ts — Pharmacy PHASE 1 (spec §5), worker E4.
//
// Phase 1 is a MANUAL path for ONE national partner — the standing
// owner ruling (2026-10-14, recorded in /api/admin/telemed/partner):
// pharmacy fulfillment is one national partner under one agreement.
// There is deliberately NO self-serve pharmacy intake here, and NO
// second public intake is built: the public page already writes
// clinical.pharmacy_partner_applications (an intake LEAD record). An
// engine case is admin-created either FROM one of those application
// rows (its id is linked in case metadata) or directly by an admin.
//
// Phase-1 gate set (spec §5 + §3 matrix, rep basics as applicable):
//   G1–G5  the authorized rep's basics (age, account, identity,
//          entity+UBO via G4, sanctions)
//   G6     state pharmacy license + non-resident licenses for every
//          ship-to state; DEA ONLY if controlled substances are enabled
//   G7     insurance
//   G11    partner agreements: partner agreement, DPA,
//          non-circumvention, liability matrix (see
//          PHARMACY_PHASE1_AGREEMENTS)
//   G13    risk scoring + human review
// Each ship-to state is a `capabilities` row (capability
// 'pharmacy_license', jurisdiction = state) so monitoring (§6) can
// restrict exactly the affected state; controlled substances, when
// enabled, are their own capability row ('controlled_substances').
//
// NOT BUILT — later phase, by spec: the P19–P31 due-diligence survey
// and PIC checks (P11–P16 exist as questions; the Phase-1 path in §5
// has no PIC gate). PHARMACY_LATER_PHASE names them so the absence is
// explicit, and the E4 evidence asserts no trace of them exists here.
//
// EVIDENCE MODEL (reconciled with the existing telemed surfaces):
// the partner's §1.7 packet — state license, DEA, Vet-VIPPS, insurance,
// W-9 — already lives on clinical.pharmacy_profiles and is administered
// via POST /api/admin/telemed/partner. G6/G7 gate evidence_refs should
// therefore point at that packet ("clinical.pharmacy_profiles:<id>")
// once the profile exists, NOT at a second copy in the engine. The G11
// agreements have no home on the packet today; their e-sign records
// are the G11 gate's own evidence_ref / data (gap noted in evidence).
//
// ACTIVATION TARGETS (for E3's console; provisioning itself is the
// engine's G14, not this module): an ACTIVE pharmacy case needs a
// public.portal_users row with role_type='pharmacy' (portal
// 'pharmacy') and a clinical.pharmacy_profiles row keyed by
// portal_user_id — the /vet portal reads pharmacy_profiles for the
// pharmacist's own data.
// ============================================================================

/** Phase-1 gate list, in engine order. */
export const PHARMACY_PHASE1_GATES = [
  "G1", "G2", "G3", "G4", "G5", "G6", "G7", "G11", "G13",
] as const;

/** The four G11 instruments for the Phase-1 partner (spec §5). */
export const PHARMACY_PHASE1_AGREEMENTS = [
  "partner_agreement",
  "dpa",
  "non_circumvention",
  "liability_matrix",
] as const;

/** Explicitly NOT Phase 1 (spec §5: "belong to that later phase"). */
export const PHARMACY_LATER_PHASE = [
  "P19-P31 due-diligence survey",
  "PIC verification gate (P11-P16 questions exist; no Phase-1 PIC gate)",
] as const;

/**
 * VALIDATE (not duplicate) E1's pharmacy encoding in gates-config.ts.
 * E1 already encoded Phase 1 there: TYPE_GATES.pharmacy's REQUIRED set
 * is G0 (classify) + G1–G5 + G6 + G7 + G11 + G13 + G14 (activation),
 * with G9/G10/G12 instantiated non-required for later phases. The
 * Phase-1 working set in §5 is that list minus the structural G0/G14 —
 * exactly PHARMACY_PHASE1_GATES. Any drift between the two is reported
 * (never silently forked); the engine list stays authoritative.
 */
export function getPharmacyPhase1Gates(): { gates: string[]; source: "engine" | "phase1-spec"; drift: string[] } {
  const engineRequired = TYPE_GATES.pharmacy.filter((t) => t.required).map((t) => t.gateKey);
  const working = engineRequired.filter((g) => g !== "G0" && g !== "G14");
  if (working.length > 0) {
    const drift = [
      ...PHARMACY_PHASE1_GATES.filter((g) => !working.includes(g)).map((g) => `spec-only:${g}`),
      ...working.filter((g) => !(PHARMACY_PHASE1_GATES as readonly string[]).includes(g)).map((g) => `engine-only:${g}`),
    ];
    return { gates: working, source: "engine", drift };
  }
  return { gates: [...PHARMACY_PHASE1_GATES], source: "phase1-spec", drift: [] };
}

export interface PharmacyPhase1Input {
  /** Legal entity name of the partner. Optional when sourceApplicationId supplies it. */
  legalName?: string;
  /** Authorized representative's email (the case applicant). Optional when sourced from an application row. */
  repEmail?: string;
  repName?: string;
  /** clinical.pharmacy_partner_applications.id to create the case FROM (no second intake). */
  sourceApplicationId?: string;
  /** Home / primary licensed state, if known (else taken from the application row). */
  homeState?: string;
  licenseNumber?: string;
  /** States the partner ships to (non-resident licenses required for each). */
  shipToStates?: string[];
  /** DEA capability is created ONLY when controlled substances are enabled. */
  controlledEnabled?: boolean;
  actor?: string;
}

interface PharmacyApplicationRow {
  id: string;
  pharmacy_name: string | null;
  pharmacist_name: string | null;
  email: string | null;
  license_number: string | null;
  license_state: string | null;
  partner_type: string | null;
}

export async function createPharmacyPhase1Case(input: PharmacyPhase1Input): Promise<{
  case: OnboardingCaseWithGates;
  gates: string[];
  gateSource: "engine" | "phase1-spec";
  gateDrift: string[];
}> {
  let legalName = input.legalName?.trim() || null;
  let repEmail = input.repEmail?.trim() || null;
  let repName = input.repName?.trim() || null;
  let homeState = input.homeState?.trim().toUpperCase() || null;
  let licenseNumber = input.licenseNumber?.trim() || null;
  let partnerModel: string | null = null;

  // Create FROM the existing intake record when asked — the public
  // application stays the single intake; the engine case links it.
  if (input.sourceApplicationId) {
    const rows = await pgQuery<PharmacyApplicationRow>(
      `SELECT id, pharmacy_name, pharmacist_name, email, license_number, license_state, partner_type
         FROM clinical.pharmacy_partner_applications WHERE id = $1::uuid LIMIT 1`,
      [input.sourceApplicationId],
    );
    const app = rows[0];
    if (!app) throw new Error(`createPharmacyPhase1Case: pharmacy application ${input.sourceApplicationId} not found`);
    legalName ??= app.pharmacy_name;
    repEmail ??= app.email;
    repName ??= app.pharmacist_name;
    homeState ??= app.license_state?.toUpperCase() ?? null;
    licenseNumber ??= app.license_number;
    partnerModel = app.partner_type;
  }
  if (!legalName) throw new Error("createPharmacyPhase1Case: legalName is required");
  if (!repEmail) throw new Error("createPharmacyPhase1Case: repEmail is required");

  const { gates, source, drift } = getPharmacyPhase1Gates();
  const shipTo = [...new Set((input.shipToStates ?? []).map((s) => s.trim().toUpperCase()).filter((s) => /^[A-Z]{2}$/.test(s)))];

  const kase = await createOnboardingCase({
    type: "pharmacy",
    email: repEmail,
    metadata: {
      phase: 1,
      manual_path: true,
      legal_name: legalName,
      rep_name: repName,
      partner_model: partnerModel,
      source_application_id: input.sourceApplicationId ?? null,
      source: input.sourceApplicationId ? "clinical.pharmacy_partner_applications" : "admin_direct",
      controlled_enabled: input.controlledEnabled === true,
      ship_to_states: shipTo,
      agreements_required: [...PHARMACY_PHASE1_AGREEMENTS],
      // Activation targets (E3/G14): portal_users role_type='pharmacy'
      // + clinical.pharmacy_profiles keyed by portal_user_id; the §1.7
      // packet (license/DEA/Vet-VIPPS/insurance/W-9) is administered on
      // that profile via /api/admin/telemed/partner.
      activation_targets: {
        portal_users: { role_type: "pharmacy", portal: "pharmacy" },
        profile_table: "clinical.pharmacy_profiles",
        profile_key: "portal_user_id",
      },
      created_by: input.actor ?? "admin",
    },
  });

  // Per-state license capabilities for monitoring (§6 per-state
  // restriction semantics) + the controlled-substances capability only
  // when enabled. Idempotent per the capabilities unique key.
  const states = [...new Set([homeState, ...shipTo].filter((s): s is string => !!s))];
  for (const st of states) {
    await pgExec(
      `INSERT INTO capabilities (case_id, capability, jurisdiction, status, license_no, data)
       VALUES ($1::uuid, 'pharmacy_license', $2, 'UNVERIFIED', $3, $4::jsonb)
       ON CONFLICT (case_id, capability, jurisdiction) DO NOTHING`,
      [
        kase.id,
        st,
        st === homeState ? licenseNumber : null,
        JSON.stringify({ phase: 1, resident: st === homeState, source: "pharmacy_phase1" }),
      ],
    );
  }
  if (input.controlledEnabled === true) {
    await pgExec(
      `INSERT INTO capabilities (case_id, capability, jurisdiction, status, data)
       VALUES ($1::uuid, 'controlled_substances', $2, 'UNVERIFIED', $3::jsonb)
       ON CONFLICT (case_id, capability, jurisdiction) DO NOTHING`,
      [kase.id, homeState ?? "US", JSON.stringify({ phase: 1, dea_required: true, source: "pharmacy_phase1" })],
    );
  }

  return { case: kase, gates, gateSource: source, gateDrift: drift };
}
