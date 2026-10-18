// Type-purity proof for the applicant onboarding flow.
//
// Calls the SAME serving code the applicant API uses —
// src/app/api/onboarding/_lib.ts caseQuestions()/caseSteps(), which derive
// a case's questions solely from (case type, vet branch) via
// src/lib/onboarding/steps.ts — for every applicant type plus the vet
// referral / mixed / not-yet-evaluated branches, and asserts the served
// question set contains ONLY that path's blocks.
//
// Run: bun --conditions=react-server run scripts/onboarding-purity-check.ts
// Exit code 0 = every assertion passed.

import { caseQuestions, caseSteps } from "@/app/api/onboarding/_lib"
import { gateKeysForType, projectStates } from "@/lib/onboarding"
import type { ApplicantType } from "@/lib/onboarding"

type Branch = { vetPath: "full" | "referral" | "mixed"; evaluated: boolean } | null

const kase = (type: string) => ({ id: "proof", type, state: "CLASSIFIED", email: null, userId: null, metadata: {}, raw: {} }) as never

const ALLOWED: Record<string, { blocks: string[]; extraIds?: string[] }> = {
  individual_seller: { blocks: ["UNIVERSAL", "SELLER_INDIVIDUAL"] },
  business_seller: { blocks: ["UNIVERSAL", "SELLER_INDIVIDUAL", "SELLER_BUSINESS"] },
  groomer: { blocks: ["UNIVERSAL", "GROOMER", "SELLER_BUSINESS"] },
  pharmacy: { blocks: ["UNIVERSAL", "SELLER_BUSINESS", "PHARMACY"] },
  veterinarian: { blocks: ["UNIVERSAL", "VET_FULL"] },
  "veterinarian/referral": { blocks: ["UNIVERSAL", "VET_REFERRAL"], extraIds: ["V1"] },
  "veterinarian/mixed": { blocks: ["UNIVERSAL", "VET_FULL", "VET_REFERRAL"] },
  manufacturer: { blocks: ["UNIVERSAL", "SELLER_BUSINESS", "MANUFACTURER"] },
  franchise: { blocks: ["UNIVERSAL", "SELLER_BUSINESS", "FRANCHISE"] },
}

// Serving is state-driven (fsm-defs.ts machines projected by steps.ts):
// the step sequence must follow the machine's projected state order for
// the case's path — not a global gate order.

let failures = 0
function check(label: string, ok: boolean, detail = "") {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`)
  if (!ok) failures++
}

function runCase(key: string, type: ApplicantType, branch: Branch) {
  const qs = caseQuestions(kase(type), branch as never)
  const allowed = ALLOWED[key]
  const blocks = [...new Set(qs.map((q) => String(q.raw?.block ?? "?")))].sort()
  const foreign = qs.filter((q) => !allowed.blocks.includes(String(q.raw?.block ?? "")) && !(allowed.extraIds ?? []).includes(q.id))
  const determinations = qs.filter((q) => q.type === "determination")
  const typeGates = new Set(gateKeysForType(type))
  const foreignGates = qs.filter((q) => !typeGates.has(q.gate as never))
  console.log(`\n${key}: ${qs.length} questions served; blocks: ${blocks.join(", ")}`)
  check("no foreign-block questions", foreign.length === 0, foreign.map((q) => q.id).join(",") || "none")
  check("no platform determinations served", determinations.length === 0, determinations.map((q) => q.id).join(",") || "none")
  check("every question's gate belongs to the type", foreignGates.length === 0, foreignGates.map((q) => q.id).join(",") || "none")

  const steps = caseSteps(kase(type), branch as never, new Set())
  const stepIds = steps.flatMap((s) => s.questions.map((q) => q.id))
  check("steps cover exactly the served set", stepIds.length === qs.length && stepIds.every((id) => qs.some((q) => q.id === id)))
  // The flattened step sequence must equal the machine projection for
  // this path: states in machine order; within a state, its questions
  // group by gate (buildStepPlan's documented segmenting, so the
  // wizard's gate-shaped sections stay coherent).
  const vetPath = type === "veterinarian" ? (branch?.evaluated ? branch.vetPath : "full") : undefined
  const GATE_ORDER = ["G0", "G1", "G2", "G3", "G4", "G5", "G6", "G7", "G8", "G9", "G10", "G11", "G12", "G13", "G14"]
  const projectionIds = projectStates(type, vetPath as never).flatMap((s) =>
    [...s.questions]
      .sort((a, b) => GATE_ORDER.indexOf(a.gate) - GATE_ORDER.indexOf(b.gate))
      .map((q) => q.id),
  )
  check(
    "steps follow the machine projection (state order)",
    JSON.stringify(stepIds) === JSON.stringify(projectionIds.filter((id) => qs.some((q) => q.id === id))),
    steps.map((s) => s.gate).join(" → "),
  )
  if (type === "veterinarian") {
    const branchStepIdx = steps.findIndex((s) => (s as { branch?: boolean }).branch)
    const u3StepIdx = steps.findIndex((s) => s.questions.some((q) => q.id === "U3"))
    check("vet: branch step (licensed states) precedes the age step", branchStepIdx >= 0 && (u3StepIdx === -1 || branchStepIdx < u3StepIdx))
  }
  return qs
}

for (const t of ["individual_seller", "business_seller", "groomer", "pharmacy", "manufacturer", "franchise"] as ApplicantType[]) {
  runCase(t, t, null)
}

// Veterinarian: full path, referral path, mixed, and not-yet-evaluated
// (an unevaluated case must plan on the FULL path — the referral plan may
// only materialize after the licensed-states answer is evaluated).
runCase("veterinarian", "veterinarian", { vetPath: "full", evaluated: true })
const referral = runCase("veterinarian/referral", "veterinarian", { vetPath: "referral", evaluated: true })
check("referral plan keeps the branch answer (V1)", referral.some((q) => q.id === "V1"))
check(
  "referral plan serves no full-path questions beyond V1",
  !referral.some((q) => q.raw?.block === "VET_FULL" && q.id !== "V1"),
  referral.filter((q) => q.raw?.block === "VET_FULL").map((q) => q.id).join(","),
)
runCase("veterinarian/mixed", "veterinarian", { vetPath: "mixed", evaluated: true })
const unevaluated = runCase("veterinarian", "veterinarian", { vetPath: "referral", evaluated: false })
check("unevaluated vet plans the full path (no referral questions)", !unevaluated.some((q) => q.id.startsWith("VR")))

// Groomer: the business block is in the plan but EVERY one of its questions
// must carry the registered-business condition, so a sole-proprietor
// groomer is never shown or required to answer them.
const groomer = caseQuestions(kase("groomer"), null as never)
const bs = groomer.filter((q) => q.id.startsWith("BS"))
console.log(`\ngroomer business block: ${bs.length} questions`)
check("every business question carries the GR1 condition", bs.every((q) => q.conditionalOn?.questionId === "GR1" && q.conditionalOn?.equals === true))

console.log(failures === 0 ? "\nALL PURITY ASSERTIONS PASSED" : `\n${failures} ASSERTION(S) FAILED`)
process.exit(failures === 0 ? 0 : 1)
