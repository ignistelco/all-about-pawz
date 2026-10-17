// ---------------------------------------------------------------------------
// onboarding/steps.ts — the ONE applicant question-serving contract.
//
// A case's questions derive ONLY from (case type, vet branch) through this
// module. The applicant API serves steps from here, the answers route
// accepts answers ONLY from here, and submit-gates validates completeness
// against here — so a question from another type's blocks is structurally
// impossible to serve, accept, or require for a case. (The previous chain
// unioned two config reads in the API adapter, appended the vet referral
// set onto the full set in the case GET and let the browser filter it, and
// accepted any question from the global registry in the answers route.)
//
// Rules encoded here:
//  - per-type block sets come from questions.ts QUESTIONS_BY_TYPE via its
//    resolver — the single source of truth, never re-listed;
//  - conditional BLOCKS (CONDITIONAL_BLOCKS, e.g. the groomer business
//    block on GR1) attach their condition to every question in the block
//    that doesn't carry its own, so API payload, UI and submit-gates all
//    evaluate the same condition from the same data;
//  - the veterinarian branch is part of the plan: "full" serves U+V,
//    "referral" serves U+VR (V1 stays — it is the answer that routed the
//    case, and the applicant can see and correct it), "mixed" serves
//    U+V+VR (both halves of the vet path, per-state);
//  - platform determinations (answer type "determination", e.g. V31) are
//    never applicant questions and are never served.
// ---------------------------------------------------------------------------

import { GATE_DEF_BY_KEY } from "./gates-config";
import {
  CONDITIONAL_BLOCKS,
  QUESTION_BY_ID,
  questionsForType,
  type OnboardingQuestion,
} from "./questions";
import type { ApplicantType, GateKey } from "./types";

export type VetPath = "full" | "referral" | "mixed";

export const GATE_ORDER: GateKey[] = [
  "G0", "G1", "G2", "G3", "G4", "G5", "G6", "G7",
  "G8", "G9", "G10", "G11", "G12", "G13", "G14",
];

/** The flat, type-pure question list for a case. */
export function planQuestions(type: ApplicantType, vetPath?: VetPath | null): OnboardingQuestion[] {
  let qs: OnboardingQuestion[];
  if (type === "veterinarian" && vetPath === "referral") {
    qs = questionsForType(type, { vetPath: "referral", includeConditionalBlocks: true });
    // V1 (licensed states) is the branch driver: it remains part of the
    // referral path so the routing answer stays visible and correctable.
    const v1 = QUESTION_BY_ID["V1"];
    if (v1 && !qs.some((q) => q.id === "V1")) qs = [v1, ...qs];
  } else if (type === "veterinarian" && vetPath === "mixed") {
    const full = questionsForType(type, { includeConditionalBlocks: true });
    const seen = new Set(full.map((q) => q.id));
    const referralOnly = questionsForType(type, { vetPath: "referral", includeConditionalBlocks: true })
      .filter((q) => !seen.has(q.id));
    qs = [...full, ...referralOnly];
  } else {
    qs = questionsForType(type, { includeConditionalBlocks: true });
  }

  const blockConditions = CONDITIONAL_BLOCKS.filter((cb) => cb.type === type);
  const out: OnboardingQuestion[] = [];
  const seen = new Set<string>();
  for (const q of qs) {
    if (q.type === "determination") continue; // platform record, never served
    if (seen.has(q.id)) continue;
    seen.add(q.id);
    const cb = blockConditions.find((c) => c.block === q.block);
    out.push(cb && !q.condition ? { ...q, condition: cb.condition } : q);
  }
  return out;
}

export interface PlanStep {
  gate: GateKey;
  /** Engine gate name (spec vocabulary for staff surfaces). */
  name: string;
  questions: OnboardingQuestion[];
}

/** The case's questions grouped into steps, one per gate, in gate order. */
export function buildStepPlan(type: ApplicantType, vetPath?: VetPath | null): PlanStep[] {
  const byGate = new Map<GateKey, OnboardingQuestion[]>();
  for (const q of planQuestions(type, vetPath)) {
    const list = byGate.get(q.gate) ?? [];
    list.push(q);
    byGate.set(q.gate, list);
  }
  return GATE_ORDER.filter((g) => byGate.has(g)).map((gate) => ({
    gate,
    name: GATE_DEF_BY_KEY[gate].name,
    questions: byGate.get(gate)!,
  }));
}

/** The closed set of question ids a case may be served / may answer. */
export function planQuestionIds(type: ApplicantType, vetPath?: VetPath | null): Set<string> {
  return new Set(planQuestions(type, vetPath).map((q) => q.id));
}
