// ============================================================================
// telemedicine/triage-disposition.ts — the DISPOSITION half of tele-triage:
// given the engine's urgency verdict (triage-rules.ts / triage-engine.ts),
// the species, and the user's coverage, decide which of the three
// dispositions the session resolves to. Pure module — no DB, no network,
// no server-only imports — so the routing rules are unit-provable in a
// plain script (`scripts/test-triage-disposition.ts`). The coverage FACT
// (is this state covered?) is read server-side from the live rules table
// by getTriageCoverage in triage.ts and handed to this module as data.
//
// THE SOURCE (Sunny, 2026-10-23: "The sources for triage is sitting in the
// Google Drive" — the covered-state source he named, after a long stretch
// where it was deliberately NOT invented):
//
//   1. "Pawzsly Tele-Triage- Architecture Documentation.pdf" (dated
//      2026-10-19; Drive folder "E-Triage ", alongside the 19 veterinary
//      reference books that form the §7/§8 source library). §2,
//      "Dispositions and routing":
//
//        "Every session resolves to exactly one of three dispositions,
//         chosen by the safety gate first, then location and species."
//        1 "Comfort and guidance" — AI only.
//        2 "Platform telemedicine visit" — "Booking into your
//           telemedicine portal; the full workup is sent to the
//           attending vet" — "Your platform vets (11 states)".
//        3 "Local emergency visit" — workup to a verified partner vet
//           nearby, or the three nearest open emergency clinics.
//
//        "Routing rules, in priority order
//         1. Safety gate fires → Disposition 3, regardless of state or
//            species.
//         2. Species not covered by your telemedicine vets →
//            Disposition 1 plus "find a vet who treats this species,"
//            or Disposition 3 if urgent.
//         3. User in one of the 11 states and the concern needs a vet
//            but not an emergency → Disposition 2.
//         4. User outside the 11 states and the concern needs a vet →
//            Disposition 3 for emergencies; otherwise Disposition 1
//            plus a local clinic list. Telemedicine cannot be offered
//            where your vets are not licensed.
//         5. Wellness or learning intent with no symptoms →
//            Disposition 1…"
//
//        §5 wildlife row: "Any injured or orphaned animal: the user is
//        told not to handle it and is routed to a licensed rehabilitator,
//        not a clinic."
//        §12: "Confirm for each of the 11 states what an AI-assisted
//        intake may do and what the attending vet must establish."
//
//   2. e-triage.html (the owner's prototype the /e-triage/onboard flow
//      converts 1:1): collects the user's state up front — "State helps
//      determine telemedicine eligibility" — and renders the same three
//      screens ("Disposition 1 · Comfort & guidance", "Disposition 2 ·
//      Veterinary pathway", "Disposition 3 · Emergency").
//
// THE 11 STATES: neither document names them. The set lives as DATA in
// clinical.state_vcpr_rules — the per-state VCPR rules table the §19
// booking gate already enforces (consults refuse 422
// VCPR_NOT_ALLOWED_IN_STATE where a rule bars virtual establishment).
// Firsthand read of the live table (2026-10-23): 51 rows;
// virtual_vcpr_allowed = true in exactly 11 jurisdictions — AZ, CA, DC,
// FL, ID, NJ, OH, RI, VA, VT, WA — the document's "11 states". Coverage
// in this module therefore means: the state's rule allows virtual VCPR
// establishment, OR the pet already holds an active virtual_vcprs
// record for the client (the booking gate's own follow-up rule —
// vcprs.ts: follow-ups ride the record into states whose rule bars NEW
// establishment).
//
// WHAT THIS REPLACES: before this module, no triage surface applied the
// disposition model at all. The chat's action (triageActionFor) and the
// §9 session action were a pure function of urgency — EMERGENCY → the
// emergency directory, everything else → "Book a Dr" — with no state,
// no species, and no coverage anywhere in the decision; the e-triage
// onboard collected only a ZIP, never sent a state to the pipeline, and
// its own Disposition 2 copy said state eligibility "would be checked"
// in a production product. The urgency tiers and their clinical stances
// are unchanged; this module only decides the disposition the document
// assigns to a verdict.
//
// INTERPRETATION, stated once: when no state is known (a guest in the
// chat drawer, which never collects one), coverage is "unknown" and a
// vet-needed verdict resolves to Disposition 2 as today — eligibility
// is then enforced where the state IS collected, at booking, by the
// §19 gate. A KNOWN state is always answered exactly: covered → 2,
// outside → 1 plus the local clinic list. Unknown is never dressed as
// covered; the result carries which case decided it.
// ============================================================================

import type { TriageTier } from "@/lib/telemedicine/triage-rules"

// ---------------------------------------------------------------------------
// The state vocabulary: exactly the 51 jurisdictions the live
// state_vcpr_rules table carries (50 states + District of Columbia),
// code + the table's own state_name. The onboard's state select renders
// from this list; normalizeStateCode accepts a code or a full name.
// ---------------------------------------------------------------------------

export const US_STATES: ReadonlyArray<{ code: string; name: string }> = [
  { code: "AK", name: "Alaska" },
  { code: "AL", name: "Alabama" },
  { code: "AR", name: "Arkansas" },
  { code: "AZ", name: "Arizona" },
  { code: "CA", name: "California" },
  { code: "CO", name: "Colorado" },
  { code: "CT", name: "Connecticut" },
  { code: "DC", name: "District of Columbia" },
  { code: "DE", name: "Delaware" },
  { code: "FL", name: "Florida" },
  { code: "GA", name: "Georgia" },
  { code: "HI", name: "Hawaii" },
  { code: "IA", name: "Iowa" },
  { code: "ID", name: "Idaho" },
  { code: "IL", name: "Illinois" },
  { code: "IN", name: "Indiana" },
  { code: "KS", name: "Kansas" },
  { code: "KY", name: "Kentucky" },
  { code: "LA", name: "Louisiana" },
  { code: "MA", name: "Massachusetts" },
  { code: "MD", name: "Maryland" },
  { code: "ME", name: "Maine" },
  { code: "MI", name: "Michigan" },
  { code: "MN", name: "Minnesota" },
  { code: "MO", name: "Missouri" },
  { code: "MS", name: "Mississippi" },
  { code: "MT", name: "Montana" },
  { code: "NC", name: "North Carolina" },
  { code: "ND", name: "North Dakota" },
  { code: "NE", name: "Nebraska" },
  { code: "NH", name: "New Hampshire" },
  { code: "NJ", name: "New Jersey" },
  { code: "NM", name: "New Mexico" },
  { code: "NV", name: "Nevada" },
  { code: "NY", name: "New York" },
  { code: "OH", name: "Ohio" },
  { code: "OK", name: "Oklahoma" },
  { code: "OR", name: "Oregon" },
  { code: "PA", name: "Pennsylvania" },
  { code: "RI", name: "Rhode Island" },
  { code: "SC", name: "South Carolina" },
  { code: "SD", name: "South Dakota" },
  { code: "TN", name: "Tennessee" },
  { code: "TX", name: "Texas" },
  { code: "UT", name: "Utah" },
  { code: "VA", name: "Virginia" },
  { code: "VT", name: "Vermont" },
  { code: "WA", name: "Washington" },
  { code: "WI", name: "Wisconsin" },
  { code: "WV", name: "West Virginia" },
  { code: "WY", name: "Wyoming" },
]

/** A state code ("tn") or full name ("Tennessee") → its code, else null. */
export function normalizeStateCode(
  input: string | null | undefined,
): string | null {
  const v = String(input ?? "").trim()
  if (!v) return null
  const upper = v.toUpperCase()
  for (const s of US_STATES) {
    if (s.code === upper || s.name.toUpperCase() === upper) return s.code
  }
  return null
}

export function stateNameFor(code: string | null | undefined): string | null {
  const c = normalizeStateCode(code)
  if (!c) return null
  return US_STATES.find((s) => s.code === c)?.name ?? null
}

// ---------------------------------------------------------------------------
// The three dispositions (architecture document §2, names verbatim).
// ---------------------------------------------------------------------------

export const TRIAGE_DISPOSITIONS = [
  { n: 1, name: "Comfort and guidance" },
  { n: 2, name: "Platform telemedicine visit" },
  { n: 3, name: "Local emergency visit" },
] as const

export type TriageDisposition = (typeof TRIAGE_DISPOSITIONS)[number]["n"]

export type DispositionPathway =
  /** Rule 5 / no vet needed: guidance + monitoring, escalation triggers. */
  | "guidance"
  /** Rules 3 (and the unknown-state case): the telemedicine pathway. */
  | "telemedicine"
  /** Rule 4, non-emergency leg: guidance plus a local clinic list. */
  | "local_clinic_list"
  /** Rule 2, non-urgent leg: guidance plus "find a vet who treats this species". */
  | "find_species_vet"
  /** Rule 2, urgent leg: the local handoff, because the species is not covered. */
  | "local_emergency_handoff"
  /** §5 wildlife row: a licensed rehabilitator, not a clinic. */
  | "wildlife_rehabilitator"
  /** Rule 1: the safety gate fired. */
  | "emergency_handoff"

// ---------------------------------------------------------------------------
// Coverage — the fact this module consumes, read server-side from
// clinical.state_vcpr_rules (+ the pet's active virtual_vcprs record) by
// getTriageCoverage in triage.ts. "unknown" is a real case, kept
// distinct from "outside": no state was captured, so no eligibility
// claim is made either way.
// ---------------------------------------------------------------------------

export type TriageCoverage =
  | {
      kind: "covered"
      stateCode: string
      stateName: string
      via: "virtual_vcpr_allowed" | "active_vcpr"
    }
  | { kind: "outside"; stateCode: string; stateName: string }
  | { kind: "unknown" }

/**
 * The species the platform's telemedicine serves — the set rule 2's
 * "covered by your telemedicine vets" refers to in the product as built:
 * the triage engine's screen and knowledge base are dog/cat (triage-
 * rules.ts ScreenContext), and the consult flow's pets are dogs and
 * cats. Every other species the intake offers (small mammal, horse,
 * livestock, wildlife) takes rule 2's path.
 */
export const TELEMEDICINE_SPECIES: readonly string[] = ["dog", "cat"]

/** The intake's species vocabulary, normalized (dog/cat synonyms folded). */
export function normalizeTriageSpecies(
  input: string | null | undefined,
): string | null {
  const v = String(input ?? "").trim().toLowerCase()
  if (!v) return null
  if (v === "canine") return "dog"
  if (v === "feline") return "cat"
  return v
}

/** "The concern needs a vet" (rules 3–4): the tiers the surfaces have
 *  always routed to the veterinary pathway — URGENT (the engine's
 *  escalate_to_vet) and ROUTINE ("monitor at home or book a regular
 *  visit", triage-rules.ts). INFO never needs a vet. */
export function triageNeedsVet(
  urgency: TriageTier | string | null | undefined,
  escalateToVet: boolean,
): boolean {
  const tier = String(urgency ?? "").trim().toUpperCase()
  return escalateToVet || tier === "URGENT" || tier === "ROUTINE"
}

export interface DispositionDecision {
  disposition: TriageDisposition
  pathway: DispositionPathway
  /** The document rule that decided it, for the record. */
  rule: string
  coverage: TriageCoverage
}

/**
 * The routing rules of architecture §2, in their priority order. Pure:
 * same inputs, same disposition, provable without a database.
 */
export function resolveDisposition(input: {
  urgency: TriageTier | string | null | undefined
  escalateToVet: boolean
  species: string | null | undefined
  coverage: TriageCoverage
}): DispositionDecision {
  const tier = String(input.urgency ?? "").trim().toUpperCase()
  const species = normalizeTriageSpecies(input.species)
  const coverage = input.coverage
  const at = (
    disposition: TriageDisposition,
    pathway: DispositionPathway,
    rule: string,
  ): DispositionDecision => ({ disposition, pathway, rule, coverage })

  // Rule 1 — the safety gate fires → Disposition 3, regardless of state
  // or species. (Wildlife keeps the rehabilitator pathway: §5 routes
  // injured wildlife to a rehabilitator, not a clinic.)
  if (tier === "EMERGENCY") {
    return species === "wildlife"
      ? at(3, "wildlife_rehabilitator", "§2 rule 1 + §5 wildlife row")
      : at(3, "emergency_handoff", "§2 rule 1")
  }

  // §5 wildlife row + rule 2 — wildlife never takes telemedicine.
  if (species === "wildlife") {
    return tier === "URGENT"
      ? at(3, "wildlife_rehabilitator", "§2 rule 2 + §5 wildlife row")
      : at(1, "wildlife_rehabilitator", "§5 wildlife row")
  }

  // Rule 2 — species not covered by the platform's telemedicine vets.
  if (species && !TELEMEDICINE_SPECIES.includes(species)) {
    return tier === "URGENT"
      ? at(3, "local_emergency_handoff", "§2 rule 2 (urgent leg)")
      : at(1, "find_species_vet", "§2 rule 2")
  }

  // Rules 3–4 — the concern needs a vet: coverage decides.
  if (triageNeedsVet(tier, input.escalateToVet)) {
    if (coverage.kind === "covered") {
      return at(2, "telemedicine", "§2 rule 3")
    }
    if (coverage.kind === "outside") {
      return at(1, "local_clinic_list", "§2 rule 4 (non-emergency leg)")
    }
    // No state captured: the pathway stands, eligibility is enforced
    // where the state is collected (the §19 booking gate).
    return at(2, "telemedicine", "§2 rule 3 (state not yet captured)")
  }

  // Rule 5 — wellness / learning / no vet needed.
  return at(1, "guidance", "§2 rule 5")
}
