import {
  normalizeStateCode,
  resolveDisposition,
  type TriageCoverage,
} from "../src/lib/telemedicine/triage-disposition"

// The disposition rules of the Pawzsly Tele-Triage Architecture
// Documentation §2, case by case. Coverage fixtures mirror the live
// clinical.state_vcpr_rules read of 2026-10-23 (virtual_vcpr_allowed
// true in exactly AZ, CA, DC, FL, ID, NJ, OH, RI, VA, VT, WA).
// Run: bun scripts/test-triage-disposition.ts

const covered = (code: string, name: string): TriageCoverage => ({
  kind: "covered",
  stateCode: code,
  stateName: name,
  via: "virtual_vcpr_allowed",
})
const coveredByVcpr = (code: string, name: string): TriageCoverage => ({
  kind: "covered",
  stateCode: code,
  stateName: name,
  via: "active_vcpr",
})
const outside = (code: string, name: string): TriageCoverage => ({
  kind: "outside",
  stateCode: code,
  stateName: name,
})
const unknown: TriageCoverage = { kind: "unknown" }

type Case = [
  string,
  {
    urgency: string
    escalateToVet: boolean
    species: string | null
    coverage: TriageCoverage
  },
  [number, string],
]

const cases: Case[] = [
  // Rule 1 — safety gate first, regardless of state or species.
  ["emergency, outside state, dog", { urgency: "EMERGENCY", escalateToVet: true, species: "dog", coverage: outside("TN", "Tennessee") }, [3, "emergency_handoff"]],
  ["emergency, covered state, horse", { urgency: "EMERGENCY", escalateToVet: true, species: "horse", coverage: covered("AZ", "Arizona") }, [3, "emergency_handoff"]],
  ["emergency wildlife", { urgency: "EMERGENCY", escalateToVet: true, species: "wildlife", coverage: unknown }, [3, "wildlife_rehabilitator"]],
  // Rule 3 — in one of the 11, needs a vet, not an emergency.
  ["urgent dog in AZ", { urgency: "URGENT", escalateToVet: true, species: "dog", coverage: covered("AZ", "Arizona") }, [2, "telemedicine"]],
  ["routine cat in WA", { urgency: "ROUTINE", escalateToVet: false, species: "cat", coverage: covered("WA", "Washington") }, [2, "telemedicine"]],
  ["urgent dog in TN with an active VCPR on file", { urgency: "URGENT", escalateToVet: true, species: "dog", coverage: coveredByVcpr("TN", "Tennessee") }, [2, "telemedicine"]],
  // Rule 4 — outside the 11, needs a vet, not an emergency.
  ["urgent dog in TN", { urgency: "URGENT", escalateToVet: true, species: "dog", coverage: outside("TN", "Tennessee") }, [1, "local_clinic_list"]],
  ["routine dog in TX", { urgency: "ROUTINE", escalateToVet: false, species: "dog", coverage: outside("TX", "Texas") }, [1, "local_clinic_list"]],
  // Rule 2 — species the platform's telemedicine vets do not cover.
  ["routine horse in AZ", { urgency: "ROUTINE", escalateToVet: false, species: "horse", coverage: covered("AZ", "Arizona") }, [1, "find_species_vet"]],
  ["urgent horse in AZ", { urgency: "URGENT", escalateToVet: true, species: "horse", coverage: covered("AZ", "Arizona") }, [3, "local_emergency_handoff"]],
  ["info small mammal", { urgency: "INFO", escalateToVet: false, species: "small mammal", coverage: unknown }, [1, "find_species_vet"]],
  // §5 wildlife row — a rehabilitator, not a clinic, never telemedicine.
  ["urgent wildlife in FL", { urgency: "URGENT", escalateToVet: true, species: "wildlife", coverage: covered("FL", "Florida") }, [3, "wildlife_rehabilitator"]],
  ["info wildlife", { urgency: "INFO", escalateToVet: false, species: "wildlife", coverage: unknown }, [1, "wildlife_rehabilitator"]],
  // Rule 5 — no vet needed.
  ["info dog in TN", { urgency: "INFO", escalateToVet: false, species: "dog", coverage: outside("TN", "Tennessee") }, [1, "guidance"]],
  ["info, no species, no state", { urgency: "INFO", escalateToVet: false, species: null, coverage: unknown }, [1, "guidance"]],
  // State not yet captured — the pathway stands; the booking gate
  // enforces eligibility where the state is collected.
  ["urgent dog, state unknown", { urgency: "URGENT", escalateToVet: true, species: "dog", coverage: unknown }, [2, "telemedicine"]],
]

let fail = 0
for (const [label, input, [wantD, wantP]] of cases) {
  const d = resolveDisposition(input)
  const pass = d.disposition === wantD && d.pathway === wantP
  if (!pass) fail++
  console.log(
    `${pass ? "PASS" : "FAIL"} D${d.disposition}/${d.pathway} (want D${wantD}/${wantP}) :: ${label}`,
  )
}

const stateCases: Array<[string | null | undefined, string | null]> = [
  ["Tennessee", "TN"],
  ["tn", "TN"],
  ["TN", "TN"],
  ["District of Columbia", "DC"],
  ["dc", "DC"],
  [" Arizona ", "AZ"],
  ["XX", null],
  ["", null],
  [null, null],
  [undefined, null],
]
for (const [input, want] of stateCases) {
  const got = normalizeStateCode(input)
  const pass = got === want
  if (!pass) fail++
  console.log(`${pass ? "PASS" : "FAIL"} normalizeStateCode(${JSON.stringify(input)}) = ${got} (want ${want})`)
}

console.log(fail === 0 ? "ALL PASS" : `${fail} FAILURES`)
if (fail) process.exit(1)
