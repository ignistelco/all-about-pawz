// ============================================================================
// Telemedicine join track — the ENGINE reader (door-born applications).
//
// Since the legacy vet intake wizard was retired, veterinarian
// applications are born in the ONE onboarding engine: the applicant
// enters through /onboarding?type=veterinarian and an onboarding_cases
// row (type 'veterinarian') is the application. The legacy reader
// (resolveTelemedContext → clinical.vet_partner_applications) sees none
// of those, so a door-born vet found an empty Join the Network page.
//
// This module reads the engine case for the signed-in person and derives
// the SAME track the legacy page renders — same TrackStage vocabulary,
// same application-row shape — from case state, gates and the per-state
// telemedicine capabilities (src/lib/onboarding/vet.ts owns those rows).
//
// Ownership mirrors the onboarding API's authorizeCase rule: the case
// belongs to the person when the case's user_id is their auth user id,
// or the case's applicant email IS their session email (token-era cases
// born before the auth-first door carry no user_id). Identity-scoped
// only — never a client-supplied key.
//
// Stage mapping (legacy stage → engine source):
//   rejected     ← case REJECTED
//   submitted    ← DRAFT / CLASSIFIED / AGE_CLEARED / ACCOUNT_VERIFIED /
//                  IN_GATES with no license in flight (application filed,
//                  still the applicant's to finish — the fact grid's
//                  status line says "In progress")
//   in_review    ← READY_FOR_REVIEW / UNDER_REVIEW, and NEEDS_INFO /
//                  BLOCKED_PENDING (the review process has the case; the
//                  legacy vocabulary has no needs-info/blocked stage —
//                  the status fact carries the corrective truth:
//                  "Needs more information" / "Needs attention", and the
//                  track's next-step line is state-aware for those two
//                  states — see engineVetNextStep)
//   credentialing← IN_GATES once a per-state license is captured
//                  (capability LICENSE_PENDING / VERIFIED — licensure
//                  verification is the live activity), and APPROVED cases
//                  whose credentialing has not produced a verified roster
//   credentialed ← APPROVED + roster credential VERIFIED, activation
//                  still platform-side (exactly the legacy meaning)
//   active       ← case ACTIVE; APPROVED on the referral path (legacy:
//                  approval completes a referral partner's track); and
//                  APPROVED telemedicine with an active VERIFIED roster
// Post-activation discipline states (RESTRICTED / SUSPENDED /
// OFFBOARDED) have NO legacy join-track stage: the legacy model carried
// them on the roster record, which this page also renders — so they
// derive the way the legacy post-approval track did, off the roster.
// ============================================================================

import { pgQuery } from "@/lib/pg";
import type { TrackStage, VetApplicationRow } from "@/lib/telemed/shared";

export interface EngineVetStateStanding {
  /** 2-letter jurisdiction of a per-state telemedicine capability. */
  state: string;
  licenseNumber: string | null;
  /** Plain-words standing for that state — never an engine code. */
  standing: string;
}

export interface EngineVetTrack {
  stage: TrackStage;
  /** The engine case, shaped as the application row the page renders. */
  application: VetApplicationRow;
  states: EngineVetStateStanding[];
  /** The engine case state (server-side truth; never rendered raw). */
  caseState: string;
  /** State-aware next-step line for the states where the applicant
   *  must act (NEEDS_INFO / BLOCKED_PENDING); null everywhere else,
   *  where the stage's stock line is the truth. See engineVetNextStep. */
  nextStep: string | null;
}

type VetPathLite = "full" | "referral" | "mixed" | null;
type RosterLite = { credential_status: string; status: string } | null;

interface CapLite {
  jurisdiction: string;
  status: string;
  license_no: string | null;
  data: Record<string, unknown> | null;
}

function pathFromCapabilities(caps: CapLite[]): VetPathLite {
  if (caps.length === 0) return null;
  const paths = caps.map((c) => {
    const p = (c.data ?? {}).path;
    if (p === "full" || p === "referral") return p;
    return c.status === "ACTIVE_REFERRAL_ONLY" ? "referral" : "full";
  });
  if (paths.every((p) => p === "full")) return "full";
  if (paths.every((p) => p === "referral")) return "referral";
  return "mixed";
}

/** Post-approval derivation, exactly the legacy rule (vetTrackStage on
 *  an approved application): referral completes at approval; a
 *  telemedicine vet is active only with an active VERIFIED roster,
 *  credentialed once the credential verifies, credentialing until then. */
function postApprovalStage(roster: RosterLite, path: VetPathLite): TrackStage {
  if (path === "referral") return "active";
  if (roster?.status === "active" && roster?.credential_status === "VERIFIED") return "active";
  if (roster?.credential_status === "VERIFIED") return "credentialed";
  return "credentialing";
}

export function engineVetTrackStage(input: {
  caseState: string;
  capabilities: Pick<CapLite, "status">[];
  roster: RosterLite;
  path: VetPathLite;
}): TrackStage {
  const { caseState, capabilities, roster, path } = input;
  if (caseState === "REJECTED") return "rejected";
  if (caseState === "ACTIVE") return "active";
  if (caseState === "APPROVED") return postApprovalStage(roster, path);
  if (caseState === "RESTRICTED" || caseState === "SUSPENDED" || caseState === "OFFBOARDED") {
    return postApprovalStage(roster, path);
  }
  if (
    caseState === "READY_FOR_REVIEW" ||
    caseState === "UNDER_REVIEW" ||
    caseState === "NEEDS_INFO" ||
    caseState === "BLOCKED_PENDING"
  ) {
    return "in_review";
  }
  // Working states — DRAFT / CLASSIFIED / AGE_CLEARED / ACCOUNT_VERIFIED /
  // IN_GATES. Once a license number is on file per state, licensure
  // verification is the live activity; before that the application is
  // simply filed and in progress.
  const licenseInFlight = capabilities.some(
    (c) => c.status === "LICENSE_PENDING" || c.status === "VERIFIED",
  );
  if (caseState === "IN_GATES" && licenseInFlight) return "credentialing";
  return "submitted";
}

/** The "Application status" fact for an engine case — short plain words
 *  per case state. Wording follows the applicant-facing status source
 *  (src/lib/onboarding/application-status.ts); the raw engine state is
 *  an internal code and never reaches the page. */
export function engineVetStatusText(caseState: string): string {
  switch (caseState) {
    case "NEEDS_INFO":
      return "Needs more information";
    case "BLOCKED_PENDING":
      return "Needs attention";
    case "READY_FOR_REVIEW":
    case "UNDER_REVIEW":
      return "Waiting for approval";
    case "APPROVED":
      return "Approved — being set up";
    case "ACTIVE":
      return "Active";
    case "RESTRICTED":
      return "Restricted";
    case "SUSPENDED":
      return "Suspended";
    case "OFFBOARDED":
      return "Closed";
    case "REJECTED":
      return "Not approved";
    default:
      return "In progress";
  }
}

/** The next-step line for an engine case, in the states where the
 *  stage's stock line would be untrue. NEEDS_INFO and BLOCKED_PENDING
 *  both derive the in_review stage, whose stock line ("Your application
 *  is being reviewed. Nothing is needed from you right now.") is false
 *  for exactly those two states — something IS needed from the
 *  applicant, in their application, before the review can proceed.
 *  Wording follows the applicant-facing status source
 *  (src/lib/onboarding/application-status.ts: "needs a little more
 *  information" / "needs attention"). Returns null for every other
 *  state, where the stage line stands as written. */
export function engineVetNextStep(caseState: string): string | null {
  switch (caseState) {
    case "NEEDS_INFO":
      return "Your application needs a little more information — something is needed from you before the review can finish.";
    case "BLOCKED_PENDING":
      return "Your application needs attention — something is needed from you before the review can move forward.";
    default:
      return null;
  }
}

function standingFor(cap: CapLite): string {
  switch (cap.status) {
    case "ACTIVE_TELEMEDICINE":
      return "Telemedicine active";
    case "ACTIVE_REFERRAL_ONLY":
      return "Referral partner";
    case "VERIFIED":
      return "License verified";
    case "LICENSE_PENDING":
      return "License being verified";
    case "LAPSED":
      return "License lapsed";
    default:
      // UNVERIFIED: a license number on file is awaiting verification;
      // without one, none has been provided yet.
      return cap.license_no ? "License being verified" : "License not yet provided";
  }
}

const strOrNull = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : null;

/** License facts from the V2 answers, when no capability rows exist yet
 *  (eligibility runs after V1; the answers are the only source before
 *  then). Tolerant of the answer-key spellings, like vet.ts. */
function licenseFromAnswers(answers: Record<string, unknown>): { number: string; state: string } | null {
  const v2 = answers["V2"] ?? answers["licenses"] ?? answers["perStateLicenses"];
  const pickFrom = (rec: Record<string, unknown>, stateHint?: string) => {
    const number =
      strOrNull(rec.license_no) ?? strOrNull(rec.licenseNo) ?? strOrNull(rec.license_number) ?? strOrNull(rec.number);
    const state =
      strOrNull(rec.state) ?? strOrNull(rec.jurisdiction) ?? strOrNull(rec.state_code) ?? stateHint ?? null;
    return number && state ? { number, state: state.toUpperCase() } : null;
  };
  if (Array.isArray(v2)) {
    for (const e of v2) {
      if (e && typeof e === "object" && !Array.isArray(e)) {
        const hit = pickFrom(e as Record<string, unknown>);
        if (hit) return hit;
      }
    }
    return null;
  }
  if (v2 && typeof v2 === "object") {
    for (const [k, val] of Object.entries(v2 as Record<string, unknown>)) {
      if (val && typeof val === "object" && !Array.isArray(val)) {
        const hit = pickFrom(val as Record<string, unknown>, k);
        if (hit) return hit;
      }
    }
  }
  return null;
}

interface CaseLite {
  id: string;
  tenant_id: string;
  applicant_email: string | null;
  state: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

interface GateLite {
  gate_key: string;
  status: string;
  data: Record<string, unknown> | null;
}

/** Pure synthesis: one engine case (+ its gates and capabilities) → the
 *  track. Split from the loader so the derivation is provable without a
 *  database round-trip; the loader below is only SQL + this. */
export function buildEngineVetTrack(
  kase: CaseLite,
  gates: GateLite[],
  caps: CapLite[],
  identity: { email: string; name?: string },
  roster: RosterLite,
): EngineVetTrack {
  // Answers live on the owning gate rows (data.answers, with some
  // writers stamping keys on data directly) — merge both, answers last.
  const answers: Record<string, unknown> = {};
  for (const g of gates) {
    const d = g.data ?? {};
    Object.assign(answers, d);
    const inner = (d as Record<string, unknown>).answers;
    if (inner && typeof inner === "object" && !Array.isArray(inner)) {
      Object.assign(answers, inner as Record<string, unknown>);
    }
  }

  const path = pathFromCapabilities(caps);
  const stage = engineVetTrackStage({ caseState: kase.state, capabilities: caps, roster, path });

  // License facts: the capabilities are the engine's distilled per-state
  // license records; the V2 answers are the fallback before eligibility
  // has run.
  const capLicense = caps.find((c) => c.license_no);
  const ansLicense = capLicense ? null : licenseFromAnswers(answers);

  const application: VetApplicationRow = {
    id: kase.id,
    tenant_id: kase.tenant_id ?? "",
    practice_name: strOrNull(answers["VR1"]) ?? "",
    contact_name: strOrNull(answers["U2"]) ?? identity.name ?? "",
    email: kase.applicant_email ?? identity.email ?? "",
    phone: strOrNull(answers["U6"]) ?? strOrNull(answers["VR3"]),
    address: null,
    city: null,
    state: null,
    zip: null,
    // The door collects licensure per state, not a served-ZIP list —
    // the legacy intake field has no engine source and stays empty.
    zip_codes_served: null,
    license_number: capLicense?.license_no ?? ansLicense?.number ?? null,
    license_state: capLicense?.jurisdiction ?? ansLicense?.state ?? null,
    partner_type: path === "referral" ? "lead_only" : "telemedicine",
    status: engineVetStatusText(kase.state),
    notes: null,
    created_at: kase.created_at,
    // No vcpr_attestations here: the engine path never collects the
    // legacy per-state attestation (eligibility is rules-based). The
    // route fills these from the person's legacy application row when
    // one exists — the attestation they actually made.
    vcpr_attestations: null,
    vcpr_attestation_version: null,
    vcpr_attested_at: null,
    vcpr_attested_by_name: null,
  };

  return {
    stage,
    application,
    states: caps.map((c) => ({
      state: c.jurisdiction,
      licenseNumber: c.license_no,
      standing: standingFor(c),
    })),
    caseState: kase.state,
    nextStep: engineVetNextStep(kase.state),
  };
}

/** The signed-in person's veterinarian track, read from their engine
 *  case. Returns null when they have no veterinarian case — the caller
 *  then falls back to the legacy intake rows, so pre-door applicants
 *  keep the track they have always had. */
export async function loadEngineVetTrack(
  identity: { authUserId: string; email: string; name?: string },
  roster: RosterLite,
): Promise<EngineVetTrack | null> {
  const email = (identity.email || "").toLowerCase();
  const cases = await pgQuery<CaseLite>(
    `SELECT id::text AS id, tenant_id::text AS tenant_id, applicant_email, state,
            metadata, created_at::text AS created_at
       FROM public.onboarding_cases
      WHERE type = 'veterinarian'
        AND (user_id = $1::uuid OR ($2 <> '' AND lower(applicant_email) = $2))
      ORDER BY (state = 'ACTIVE') DESC, updated_at DESC`,
    [identity.authUserId, email],
  );
  const kase = cases[0];
  if (!kase) return null;

  const [gates, caps] = await Promise.all([
    pgQuery<GateLite>(
      `SELECT gate_key, status, data FROM public.onboarding_gates WHERE case_id = $1::uuid`,
      [kase.id],
    ),
    pgQuery<CapLite>(
      `SELECT jurisdiction, status, license_no, data FROM public.capabilities
        WHERE case_id = $1::uuid AND capability = 'telemedicine'
        ORDER BY jurisdiction`,
      [kase.id],
    ),
  ]);

  return buildEngineVetTrack(kase, gates, caps, identity, roster);
}
