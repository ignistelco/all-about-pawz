import "server-only";
import { pgExec, pgQuery } from "@/lib/pg";
import { sendEmail } from "@/lib/email";
import { getCaseWithGates } from "./engine";
import { advanceFsm } from "./fsm";
import { requiredGateKeysForReview } from "./gates-config";
import type { GateKey, OnboardingCaseWithGates } from "./types";

// ============================================================================
// onboarding/vet.ts — the vet sub-machine (spec §4), worker E4.
//
// ONE capability record per vet per state lives in the engine
// `capabilities` table (capability = 'telemedicine', jurisdiction = the
// 2-letter state). That table is the activation / matching source of
// truth. Statuses (spec §4):
//
//   UNVERIFIED → LICENSE_PENDING → VERIFIED → ACTIVE_TELEMEDICINE
//                                          ↘ ACTIVE_REFERRAL_ONLY
//   ACTIVE_* → LAPSED (monitoring.ts) → back to VERIFIED on renewal
//
// ORDERING IS SPEC-CRITICAL: the state-eligibility step sits AFTER V1
// (states licensed) and BEFORE the V2-onward gates complete.
// evaluateVetEligibility() therefore reads only the V1 answer (plus any
// V2/V3 license details already present) and decides each state's path
// from `state_rules` alone:
//
//   * state_rules row with telemedicine_vcpr_allowed = true → full path
//   * row with false, OR NO ROW AT ALL → referral-only path.
//     Missing rule = NOT eligible (safe default). state_rules CONTENT
//     is legal data the platform must enter; this module never invents
//     a state's eligibility. (The platform's legal dataset already
//     exists as clinical.state_vcpr_rules — 51 rows, 11 allowing
//     virtual VCPR — which the old intake signup-gate reads for its
//     attestation conversion. Migration 20261139 seeds the engine's
//     state_rules FROM that table, so eligibility works day-one for
//     those 11 jurisdictions; this module reads only state_rules.)
//
// G6 EVIDENCE RECONCILIATION: license verification itself is NOT rebuilt
// here. The telemedicine credentialing desk already verifies per-state
// licenses as a manual attestation on clinical.veterinarian_licenses
// (verified_at stamp; PENDING → ACTIVE). markVetLicenseVerified() is the
// hook E2/E3 call once that desk attestation exists — it accepts an
// evidence ref pointing at the veterinarian_licenses record and refuses
// to mark VERIFIED when a linked desk record is still unverified.
// Referral-only rows carry data.converted_referral = true so the engine
// vocabulary stays aligned with the intake's `converted_referral`
// conversion (src/lib/telemedicine/signup-gate.ts).
// ============================================================================

export type VetCapabilityStatus =
  | "UNVERIFIED"
  | "LICENSE_PENDING"
  | "VERIFIED"
  | "ACTIVE_TELEMEDICINE"
  | "ACTIVE_REFERRAL_ONLY"
  | "LAPSED";

export interface VetCapabilityRow {
  id: string;
  case_id: string;
  capability: string;
  jurisdiction: string;
  status: VetCapabilityStatus;
  license_no: string | null;
  expires_at: string | null;
  data: Record<string, unknown> | null;
}

interface StateRuleRow {
  jurisdiction: string;
  telemedicine_vcpr_allowed: boolean;
}

const CAP_COLS = `id, case_id, capability, jurisdiction, status, license_no, expires_at, data`;

/** Append an audit event (spec §1 shape). Best-effort: never throws. */
async function recordEvent(
  caseId: string,
  fromState: string | null,
  toState: string | null,
  reason: string,
  evidenceRef?: string | null,
): Promise<void> {
  await pgExec(
    `INSERT INTO onboarding_events (case_id, from_state, to_state, actor, reason, evidence_ref)
     VALUES ($1::uuid, $2, $3, 'system:onboarding-vet', $4, $5)`,
    [caseId, fromState, toState, reason, evidenceRef ?? null],
  );
}

async function loadCapability(caseId: string, state: string): Promise<VetCapabilityRow | null> {
  const rows = await pgQuery<VetCapabilityRow>(
    `SELECT ${CAP_COLS} FROM capabilities
      WHERE case_id = $1::uuid AND capability = 'telemedicine' AND jurisdiction = $2
      LIMIT 1`,
    [caseId, state],
  );
  return rows[0] ?? null;
}

async function loadRule(state: string): Promise<StateRuleRow | null> {
  const rows = await pgQuery<StateRuleRow>(
    `SELECT jurisdiction, telemedicine_vcpr_allowed FROM state_rules WHERE jurisdiction = $1 LIMIT 1`,
    [state],
  );
  return rows[0] ?? null;
}

// ---------------------------------------------------------------------------
// V-block answer extraction. Answers live in gate data (E2 stores the
// typed answers on the owning gate row; V1–V4 belong to G6). The parser
// is deliberately tolerant of the answer-key spellings (V1 /
// statesLicensed / states_licensed) so E2's exact key naming does not
// fork this module.
// ---------------------------------------------------------------------------

interface VetLicenseAnswer {
  state: string;
  licenseNo: string | null;
  expiresAt: string | null;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function pick(rec: Record<string, unknown> | null, keys: string[]): unknown {
  if (!rec) return undefined;
  for (const k of keys) if (rec[k] !== undefined && rec[k] !== null) return rec[k];
  return undefined;
}

function extractVetAnswers(sources: (Record<string, unknown> | null)[]): {
  states: string[];
  licenses: Map<string, VetLicenseAnswer>;
} {
  const states: string[] = [];
  const licenses = new Map<string, VetLicenseAnswer>();
  const addState = (raw: unknown) => {
    const code = String(raw ?? "").trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(code) && !states.includes(code)) states.push(code);
  };

  for (const src of sources) {
    if (!src) continue;
    const v1 = pick(src, ["V1", "statesLicensed", "states_licensed", "states"]);
    if (Array.isArray(v1)) v1.forEach(addState);
    else if (typeof v1 === "string") v1.split(/[,\s]+/).forEach(addState);

    // V2/V3: array of per-state entries, or a record keyed by state.
    const v2 = pick(src, ["licenses", "V2", "perStateLicenses", "per_state_licenses"]);
    const expiryMap = asRecord(pick(src, ["licenseExpirations", "V3", "license_expirations"]));
    const entries: [string, Record<string, unknown>][] = [];
    if (Array.isArray(v2)) {
      for (const e of v2) {
        const rec = asRecord(e);
        if (!rec) continue;
        const st = String(pick(rec, ["state", "jurisdiction", "state_code"]) ?? "").toUpperCase();
        if (/^[A-Z]{2}$/.test(st)) entries.push([st, rec]);
      }
    } else {
      const rec = asRecord(v2);
      if (rec) for (const [st, val] of Object.entries(rec)) entries.push([st.toUpperCase(), asRecord(val) ?? {}]);
    }
    for (const [st, rec] of entries) {
      addState(st);
      const exp =
        (pick(rec, ["expires_at", "expiresAt", "expiry", "expiration", "license_expiration"]) as string) ??
        (expiryMap ? (expiryMap[st] as string) : undefined) ??
        null;
      licenses.set(st, {
        state: st,
        licenseNo: (pick(rec, ["license_no", "licenseNo", "license_number", "number"]) as string) ?? null,
        expiresAt: exp ?? null,
      });
    }
  }
  return { states, licenses };
}

// ---------------------------------------------------------------------------
// evaluateVetEligibility — run right after V1 is answered (and re-runnable
// whenever V1 changes). Ensures exactly one capability row per licensed
// state and routes each to the full or referral-only path.
// ---------------------------------------------------------------------------

export interface VetEligibilityResult {
  caseId: string;
  path: "full" | "referral" | "mixed";
  states: {
    state: string;
    ruleFound: boolean;
    telemedicineEligible: boolean;
    path: "full" | "referral";
    capabilityStatus: VetCapabilityStatus;
  }[];
}

export async function evaluateVetEligibility(caseId: string): Promise<VetEligibilityResult> {
  const found = (await getCaseWithGates(caseId)) as OnboardingCaseWithGates | null;
  if (!found) throw new Error(`evaluateVetEligibility: case ${caseId} not found`);
  const kase = found;
  const gates = found.gates ?? [];

  const sources: (Record<string, unknown> | null)[] = [
    asRecord(kase.metadata),
    ...gates.map((g) => asRecord(g.data)),
    ...gates.map((g) => asRecord(asRecord(g.data)?.answers ?? null)),
  ];
  const { states, licenses } = extractVetAnswers(sources);

  const results: VetEligibilityResult["states"] = [];
  let changed = false;

  for (const state of states) {
    const rule = await loadRule(state);
    const eligible = rule?.telemedicine_vcpr_allowed === true; // no row → NOT eligible
    const ans = licenses.get(state);
    const existing = await loadCapability(caseId, state);

    if (!existing) {
      const status: VetCapabilityStatus = !eligible
        ? "ACTIVE_REFERRAL_ONLY"
        : ans?.licenseNo
          ? "LICENSE_PENDING"
          : "UNVERIFIED";
      await pgExec(
        `INSERT INTO capabilities (case_id, capability, jurisdiction, status, license_no, expires_at, data)
         VALUES ($1::uuid, 'telemedicine', $2, $3, $4, $5::timestamptz, $6::jsonb)`,
        [
          caseId,
          state,
          status,
          ans?.licenseNo ?? null,
          ans?.expiresAt ?? null,
          JSON.stringify({
            telemedicine_eligible: eligible,
            path: eligible ? "full" : "referral",
            rule_found: !!rule,
            converted_referral: !eligible,
          }),
        ],
      );
      changed = true;
      results.push({ state, ruleFound: !!rule, telemedicineEligible: eligible, path: eligible ? "full" : "referral", capabilityStatus: status });
      continue;
    }

    // Existing row: refresh license facts + eligibility routing, but never
    // disturb an already-active or lapsed capability from this step.
    const data: Record<string, unknown> = {
      ...(existing.data ?? {}),
      telemedicine_eligible: eligible,
      path: eligible ? "full" : "referral",
      rule_found: !!rule,
      converted_referral: !eligible,
    };
    let status = existing.status;
    if (!eligible && (status === "UNVERIFIED" || status === "LICENSE_PENDING" || status === "VERIFIED")) {
      status = "ACTIVE_REFERRAL_ONLY";
    } else if (eligible && status === "ACTIVE_REFERRAL_ONLY") {
      status = data.license_verified === true ? "VERIFIED" : existing.license_no ? "LICENSE_PENDING" : "UNVERIFIED";
    } else if (eligible && status === "UNVERIFIED" && (ans?.licenseNo ?? existing.license_no)) {
      status = "LICENSE_PENDING";
    }
    if (status !== existing.status || ans?.licenseNo || ans?.expiresAt) changed = true;
    await pgExec(
      `UPDATE capabilities
          SET status = $3,
              license_no = COALESCE($4, license_no),
              expires_at = COALESCE($5::timestamptz, expires_at),
              data = COALESCE(data, '{}'::jsonb) || $6::jsonb
        WHERE id = $1::uuid AND case_id = $2::uuid`,
      [existing.id, caseId, status, ans?.licenseNo ?? null, ans?.expiresAt ?? null, JSON.stringify(data)],
    );
    results.push({ state, ruleFound: !!rule, telemedicineEligible: eligible, path: eligible ? "full" : "referral", capabilityStatus: status });
  }

  if (changed) {
    await recordEvent(caseId, kase.state, kase.state, "vet_eligibility_evaluated");
  }
  const paths = new Set(results.map((r) => r.path));
  return {
    caseId,
    path: paths.size > 1 ? "mixed" : paths.has("referral") ? "referral" : "full",
    states: results,
  };
}

// ---------------------------------------------------------------------------
// markVetLicenseVerified — the G6 hook. Called by E2's submit / E3's
// console once the credentialing desk's attestation exists for this
// state. evidenceRef points at the desk record, e.g.
// "clinical.veterinarian_licenses:<uuid>". When the case links a roster
// record (case data veterinarian_id), the desk row is read directly and
// an unverified desk row REFUSES the mark — the engine does not run a
// second license-verification workflow.
// ---------------------------------------------------------------------------

export async function markVetLicenseVerified(
  caseId: string,
  state: string,
  evidenceRef?: string | null,
): Promise<{ ok: boolean; status?: VetCapabilityStatus; reason?: string }> {
  const code = state.trim().toUpperCase();
  const cap = await loadCapability(caseId, code);
  if (!cap) return { ok: false, reason: "no_capability_for_state" };

  const rule = await loadRule(code);
  if (rule?.telemedicine_vcpr_allowed !== true) {
    return { ok: false, reason: "state_not_telemedicine_eligible" };
  }

  // Reconcile against the credentialing desk's per-state license record.
  let ref = evidenceRef ?? null;
  const found = (await getCaseWithGates(caseId)) as OnboardingCaseWithGates | null;
  const caseData = asRecord(found?.metadata ?? null);
  const rosterId = (pick(caseData, ["veterinarian_id", "veterinarianId", "roster_vet_id"]) as string) ?? null;

  let deskRow: { id: string; verified_at: string | null } | null = null;
  if (ref?.startsWith("clinical.veterinarian_licenses:")) {
    const id = ref.split(":")[1];
    const rows = await pgQuery<{ id: string; verified_at: string | null }>(
      `SELECT id, verified_at FROM clinical.veterinarian_licenses WHERE id = $1::uuid LIMIT 1`,
      [id],
    );
    deskRow = rows[0] ?? null;
  } else if (rosterId) {
    const rows = await pgQuery<{ id: string; verified_at: string | null }>(
      `SELECT id, verified_at FROM clinical.veterinarian_licenses
        WHERE vet_id = $1::uuid AND state_code = $2
        ORDER BY verified_at DESC NULLS LAST LIMIT 1`,
      [rosterId, code],
    );
    deskRow = rows[0] ?? null;
    if (deskRow) ref = `clinical.veterinarian_licenses:${deskRow.id}`;
  }
  if (deskRow && !deskRow.verified_at) {
    return { ok: false, reason: "desk_license_not_verified" };
  }

  const caseState = found?.state;
  const status: VetCapabilityStatus = caseState === "ACTIVE" ? "ACTIVE_TELEMEDICINE" : "VERIFIED";
  await pgExec(
    `UPDATE capabilities
        SET status = $3, data = COALESCE(data, '{}'::jsonb) || $4::jsonb
      WHERE id = $1::uuid AND case_id = $2::uuid`,
    [
      cap.id,
      caseId,
      status,
      JSON.stringify({
        license_verified: true,
        license_verified_at: new Date().toISOString(),
        evidence_ref: ref,
        path: "full",
        telemedicine_eligible: true,
      }),
    ],
  );
  await recordEvent(caseId, caseState ?? null, caseState ?? null, `vet_license_verified:${code}`, ref);
  return { ok: true, status };
}

// ---------------------------------------------------------------------------
// getVetPath — which question block the case follows: 'full' (V-block),
// 'referral' (VR-block), or 'mixed' (per-state map decides per state).
// ---------------------------------------------------------------------------

export async function getVetPath(caseId: string): Promise<{
  path: "full" | "referral" | "mixed";
  evaluated: boolean;
  states: Record<string, "full" | "referral">;
}> {
  const rows = await pgQuery<VetCapabilityRow>(
    `SELECT ${CAP_COLS} FROM capabilities WHERE case_id = $1::uuid AND capability = 'telemedicine'`,
    [caseId],
  );
  const states: Record<string, "full" | "referral"> = {};
  for (const r of rows) {
    const p = (r.data as Record<string, unknown> | null)?.path;
    states[r.jurisdiction] = p === "full" || p === "referral" ? p : r.status === "ACTIVE_REFERRAL_ONLY" ? "referral" : "full";
  }
  const vals = Object.values(states);
  return {
    path: vals.length === 0 ? "referral" : vals.every((v) => v === "full") ? "full" : vals.every((v) => v === "referral") ? "referral" : "mixed",
    evaluated: vals.length > 0,
    states,
  };
}

// ---------------------------------------------------------------------------
// getTelemedicineEligibleVets — THE matching read (spec §4): matching
// reads ONLY ACTIVE_TELEMEDICINE capabilities. A lapse in one state
// removes the vet from that state's matches and nowhere else. The
// matching surface itself is out of E4's scope; this is its query.
// ---------------------------------------------------------------------------

export async function getTelemedicineEligibleVets(state: string): Promise<{ caseId: string; licenseNo: string | null; expiresAt: string | null }[]> {
  const rows = await pgQuery<{ case_id: string; license_no: string | null; expires_at: string | null }>(
    `SELECT case_id, license_no, expires_at FROM capabilities
      WHERE capability = 'telemedicine' AND jurisdiction = $1 AND status = 'ACTIVE_TELEMEDICINE'`,
    [state.trim().toUpperCase()],
  );
  return rows.map((r) => ({ caseId: r.case_id, licenseNo: r.license_no, expiresAt: r.expires_at }));
}

// ---------------------------------------------------------------------------
// openStateForTelemedicine — the state-opening job (spec §4). When a
// state_rules row flips to allowed, every capability in that state that
// was parked referral-only is flipped to the full path and the vet is
// prompted to finish ONLY the missing gates. Gate rows are never
// written here: a gate already passed stays passed and is never
// re-asked (asserted in the E4 live probe).
// ---------------------------------------------------------------------------

export async function openStateForTelemedicine(jurisdiction: string): Promise<{
  jurisdiction: string;
  opened: boolean;
  affected: { caseId: string; missingGates: string[]; emailed: boolean }[];
}> {
  const state = jurisdiction.trim().toUpperCase();
  const rule = await loadRule(state);
  if (rule?.telemedicine_vcpr_allowed !== true) return { jurisdiction: state, opened: false, affected: [] };

  const stuck = await pgQuery<VetCapabilityRow>(
    `SELECT ${CAP_COLS} FROM capabilities
      WHERE capability = 'telemedicine' AND jurisdiction = $1
        AND (status = 'ACTIVE_REFERRAL_ONLY' OR data->>'path' = 'referral')`,
    [state],
  );

  // Missing = the type's REQUIRED gates (per E1's gates-config) that
  // have not passed. Passed gates are never re-asked — this job writes
  // no gate rows at all.
  const required: GateKey[] = requiredGateKeysForReview("veterinarian");

  const affected: { caseId: string; missingGates: string[]; emailed: boolean }[] = [];
  for (const cap of stuck) {
    const next: VetCapabilityStatus =
      (cap.data as Record<string, unknown> | null)?.license_verified === true
        ? "VERIFIED"
        : cap.license_no
          ? "LICENSE_PENDING"
          : "UNVERIFIED";
    await pgExec(
      `UPDATE capabilities
          SET status = $3, data = COALESCE(data, '{}'::jsonb) || $4::jsonb
        WHERE id = $1::uuid AND case_id = $2::uuid`,
      [
        cap.id,
        cap.case_id,
        next,
        JSON.stringify({
          telemedicine_eligible: true,
          path: "full",
          converted_referral: false,
          state_opened_at: new Date().toISOString(),
        }),
      ],
    );

    const view = (await getCaseWithGates(cap.case_id)) as OnboardingCaseWithGates | null;
    const passed = new Set((view?.gates ?? []).filter((g) => g.status === "passed").map((g) => g.gateKey));
    const missingGates = required.filter((g) => !passed.has(g));
    const email = view?.applicantEmail ?? null;

    let emailed = false;
    if (email) {
      const res = await sendEmail({
        to: email,
        template: "onboarding_state_opened",
        subject: `${state} now permits telemedicine — finish your remaining steps`,
        html: `<p>Good news: ${state} now permits telemedicine practice, so your account has moved from the referral-only path to the full telemedicine path.</p><p>${
          missingGates.length
            ? `To activate telemedicine in ${state}, please complete only these remaining steps: ${missingGates.join(", ")}. Everything you already completed stays completed — nothing is asked twice.`
            : `All of your required steps are already complete; your ${state} telemedicine activation is in review.`
        }</p>`,
      }).catch(() => ({ ok: false }));
      emailed = res.ok === true;
    }
    await recordEvent(cap.case_id, view?.state ?? null, view?.state ?? null, `state_opened_telemedicine:${state}`);
    // Question-flow machine: a case resting at ACTIVE_REFERRAL_ONLY
    // resumes the telemedicine chain at the license state — nothing
    // already verified is asked again (the transition exists only from
    // ACTIVE_REFERRAL_ONLY; cases anywhere else are untouched).
    await advanceFsm(cap.case_id, "state_opened", { actor: "system:state_opening", jurisdiction: state }).catch(() => {});
    affected.push({ caseId: cap.case_id, missingGates, emailed });
  }
  return { jurisdiction: state, opened: true, affected };
}
