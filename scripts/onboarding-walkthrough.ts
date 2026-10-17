// Rendered-copy walkthrough + audit for the rebuilt applicant flow.
//
// Renders the REAL components an applicant sees — the step chrome (titles,
// blurbs, auth panel, review step) and every question field — through
// react-dom/server, driven by the REAL serving code (the same caseSteps
// the API returns), for the veterinarian (full + referral paths) and
// groomer journeys. Extracts the visible text of every step and scans it
// for anything an applicant must never see: question ids (VR1, U2, BS13…),
// step keys (G3…), raw enum values (individual_seller, pending_vendor…),
// or internal vocabulary ("gate").
//
// The start page and the page shell (header/footer) are audited separately
// against the production build's served HTML — see the runbook note in the
// rebuild report; this script covers the wizard itself.
//
// Run: bun run scripts/onboarding-walkthrough.ts
//
// Steps are built with the engine's own plan builder (lib/onboarding/
// steps.ts) and mapped to the API's wire shape field-for-field the way
// _lib.caseSteps maps them; scripts/onboarding-purity-check.ts proves the
// API path itself (caseSteps/caseQuestions) serves exactly this plan.

import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { buildStepPlan, type VetPath } from "@/lib/onboarding/steps"
import type { ApplicantType } from "@/lib/onboarding/types"
import { AuthEmailPanel, ReviewStep, buildDisplaySteps, type DisplayStep } from "@/components/onboarding/OnboardingWizard"
import { QuestionField } from "@/components/onboarding/QuestionField"
import type { ApiStep, OnboardingQuestion } from "@/components/onboarding/types"

const VENDOR_TYPES = new Set(["ssn_or_ein", "routing_number", "bank_account", "camera"])
const VENDOR_IDS = new Set(["U9", "U10", "S2", "S7", "S8"])

function apiSteps(type: ApplicantType, vetPath: VetPath | null, answered: Set<string>): ApiStep[] {
  return buildStepPlan(type, vetPath).map((s) => ({
    gate: s.gate,
    name: s.name,
    questions: s.questions.map((q) => ({
      id: q.id,
      gate: q.gate,
      type: q.type as OnboardingQuestion["type"],
      label: q.label,
      required: q.required,
      options: q.allowedValues,
      vendor: q.vendorHosted === true || VENDOR_IDS.has(q.id) || VENDOR_TYPES.has(q.type),
      conditionalOn: q.condition ? { questionId: q.condition.questionId, equals: q.condition.equals } : null,
      answered: answered.has(q.id),
    })),
  }))
}

const FORBIDDEN: { name: string; re: RegExp }[] = [
  { name: "question id", re: /\b(?:VR|V|BS|GR|U|S|P|M|F)\d{1,2}\b/ },
  { name: "step/gate key", re: /\bG\d{1,2}\b/ },
  { name: "raw enum value", re: /\b[a-z]+(?:_[a-z]+)+\b/ },
  { name: "internal vocabulary", re: /\bgates?\b/i },
]

let failures = 0
function scan(where: string, text: string) {
  for (const f of FORBIDDEN) {
    const m = text.match(f.re)
    if (m) {
      console.log(`  FAIL  ${where}: ${f.name} visible — "${m[0]}"`)
      failures++
    }
  }
}

function textOf(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, " ")
    .replace(/<style[\s\S]*?<\/style>/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#x27;/g, "'").replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim()
}

const noop = () => {}
const fixtureProps = (q: OnboardingQuestion) => ({
  question: q,
  value: undefined,
  onCommit: noop,
  onUpload: async () => "",
  onVerify: async () => "",
  siblingValue: undefined,
  // The wizard passes `verified` for exactly the two account contact
  // questions — those are the only fields that render the code row.
  verified: q.id === "U5" || q.id === "U6" ? false : undefined,
})

function conditionMet(q: OnboardingQuestion, answers: Record<string, unknown>): boolean {
  const c = q.condition
  if (!c) return true
  const v = answers[c.questionId]
  if (c.includes !== undefined) return Array.isArray(v) && v.includes(c.includes)
  if (c.equals !== undefined) return v === c.equals
  if (c.notEquals !== undefined) return v !== c.notEquals
  return true
}

function walkthrough(label: string, type: ApplicantType, vetPath: VetPath | null, presetAnswers: Record<string, unknown> = {}) {
  console.log(`\n######## ${label} ########`)
  const steps = buildDisplaySteps(apiSteps(type, vetPath, new Set(Object.keys(presetAnswers))))
  steps.forEach((step, i) => {
    const visible = step.questions.filter((q) => conditionMet(q, presetAnswers))
    console.log(`\n-- Step ${i + 1} of ${steps.length}: ${step.title}`)
    console.log(`   ${step.blurb}`)
    scan(`step title/blurb (${step.title})`, `${step.title} ${step.blurb}`)
    if (step.kind === "auth") {
      for (const variant of [{ emailVerified: false, userLinked: false }, { emailVerified: true, userLinked: true }] as const) {
        const html = renderToStaticMarkup(
          React.createElement(AuthEmailPanel, {
            email: "applicant@example.com",
            emailVerified: variant.emailVerified,
            userLinked: variant.userLinked,
            resend: "idle",
            onResend: noop,
          }),
        )
        const t = textOf(html)
        console.log(`   [account panel${variant.emailVerified ? ", verified" : ""}] ${t}`)
        scan("account panel", t)
      }
    }
    if (step.kind === "review") {
      const html = renderToStaticMarkup(
        React.createElement(ReviewStep, {
          steps,
          answers: presetAnswers,
          visibleOf: (s: DisplayStep) => s.questions.filter((q) => conditionMet(q, presetAnswers)),
          missingOf: (s: DisplayStep) => s.questions.filter((q) => conditionMet(q, presetAnswers) && q.required),
          goTo: noop,
          onSubmit: noop,
          submitting: false,
          submitMsg: null,
        }),
      )
      const t = textOf(html)
      console.log(`   ${t.slice(0, 600)}${t.length > 600 ? "…" : ""}`)
      scan("review step", t)
      return
    }
    for (const q of visible) {
      const html = renderToStaticMarkup(React.createElement(QuestionField, fixtureProps(q)))
      const t = textOf(html)
      console.log(`   • ${t.slice(0, 220)}${t.length > 220 ? "…" : ""}`)
      scan(`field "${q.label}"`, t)
    }
    if (visible.length === 0) console.log("   (no questions on this step until an earlier answer calls for them)")
  })
}

walkthrough("VETERINARIAN — telemedicine path", "veterinarian", "full")
walkthrough("VETERINARIAN — referral path (after the licensed-states answer routes the case)", "veterinarian", "referral", { V1: ["TX"] })
walkthrough("GROOMER — registered business (business questions joined)", "groomer", null, { GR1: true })

console.log(failures === 0 ? "\nCOPY AUDIT: zero internal codes or jargon in any rendered step" : `\nCOPY AUDIT: ${failures} violation(s)`)
process.exit(failures === 0 ? 0 : 1)
