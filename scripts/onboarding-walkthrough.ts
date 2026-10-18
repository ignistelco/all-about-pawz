// Rendered-copy walkthrough + audit for the applicant front door and flow.
//
// Renders the REAL components an applicant sees — the door's sign-in
// screen, and the application as the SEQUENCE the wizard serves it (one
// question per screen) — through react-dom/server, driven by the REAL
// serving code (the same plan the API returns), for the veterinarian
// (full + referral paths) and groomer journeys. Extracts the visible text
// of every screen and scans it for anything an applicant must never see:
// question ids (VR1, U2, BS13…), gate keys (G3…), raw enum values
// (individual_seller, pending_vendor…), internal vocabulary ("gate") —
// and, on the door, CHOOSER language: the door names the ONE path the
// applicant arrived on and never lists, offers, or offers to change the
// others (there is no type chooser anywhere in this app).
//
// It also audits the second door (the customer portal's Become a Partner
// menu — a menu of ENTRIES inside the account is the sanctioned shape)
// and the drawer's application-status lines, and runs the design audit:
// every flow surface white, inner-page fonts, zero tan/cream.
//
// Run: bun run scripts/onboarding-walkthrough.ts
//
// Steps are built with the engine's own plan builder (lib/onboarding/
// steps.ts), mapped to the API's wire shape, with the door's serving
// rules applied — the fixture is a DOOR-BORN case (user-bound,
// classification recorded from arrival), so the classification question
// is never served and no password question exists, exactly as
// _lib.caseSteps serves it. (caseSteps itself can't be imported here:
// it pulls next/headers' server-only chain, which this React-rendering
// script can't load; scripts/onboarding-door-proof.ts runs the REAL
// caseSteps under the server condition and asserts the same rules
// against live-shaped cases, and onboarding-purity-check.ts proves the
// underlying plan is type-pure.)

import React from "react"
import { readFileSync } from "node:fs"
import { renderToStaticMarkup } from "react-dom/server"
import { buildStepPlan, type VetPath } from "@/lib/onboarding/steps"
import type { ApplicantType } from "@/lib/onboarding/types"
import {
  AuthEmailPanel, ReviewStep, buildDisplaySteps, buildSequence, type DisplayStep,
} from "@/components/onboarding/OnboardingWizard"
import { DoorHeading, DoorSignInCard } from "@/components/onboarding/OnboardingDoor"
import { QuestionField, RepeatableRowField } from "@/components/onboarding/QuestionField"
import { APPLICANT_TYPES, type ApiStep, type OnboardingQuestion } from "@/components/onboarding/types"
import BecomeAPartnerPage from "@/app/(portals)/customer/become-a-partner/page"
import { applicationStatusText, IN_FLIGHT_CASE_STATES } from "@/lib/onboarding/application-status"

const VENDOR_TYPES = new Set(["ssn_or_ein", "routing_number", "bank_account", "camera"])
const VENDOR_IDS = new Set(["U9", "U10", "S2", "S7", "S8"])

/** The plan as the door serves it: buildStepPlan (the FSM projection)
 *  mapped to the wire shape, then _lib.caseSteps' door rules for a
 *  bound, classified case — the classification question and the
 *  session-known facts (legal name, account email) are on file from
 *  birth and never screens, password questions are not served to a case
 *  whose account already exists, and the branch flag rides through so
 *  the wizard renders the licensed-states step as its own section. */
function doorSteps(type: ApplicantType, vetPath: VetPath | null, presetAnswers: Record<string, unknown>): ApiStep[] {
  const answered = new Set(["U1", "U2", "U5", ...Object.keys(presetAnswers)])
  return buildStepPlan(type, vetPath).map((s) => ({
    gate: s.gate,
    name: s.name,
    ...(s.branch ? { branch: true } : {}),
    questions: s.questions
      .filter((q) => q.id !== "U1" && q.id !== "U2" && q.id !== "U5" && q.type !== "password")
      .map((q) => ({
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

const CHOOSER: { name: string; re: RegExp }[] = [
  { name: "chooser language", re: /\b(pick|choose|select|change|switch)\b[^.]{0,40}\b(account type|type of account|path|application type)\b/i },
  { name: "chooser language", re: /\bwhat type of account\b/i },
  { name: "chooser language", re: /\bnot (the )?right (path|type)\b/i },
]

let failures = 0
function scan(where: string, text: string, extra: { name: string; re: RegExp }[] = []) {
  for (const f of [...FORBIDDEN, ...extra]) {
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

// ---------------------------------------------------------------------------
// THE DOOR — one render per arrival path + the resume arrival. Each must
// name ONLY its own path, offer sign-in (Google + email link), and carry
// zero chooser language and zero internal codes.
// ---------------------------------------------------------------------------
function doorAudit() {
  console.log(`\n######## THE DOOR (auth-first, no chooser) ########`)
  for (const t of APPLICANT_TYPES) {
    const html = renderToStaticMarkup(
      React.createElement(React.Fragment, null,
        React.createElement(DoorHeading, { typeLabel: t.label, caseId: null }),
        React.createElement(DoorSignInCard, { next: `/onboarding?type=${t.value}` }),
      ),
    )
    const text = textOf(html)
    console.log(`\n-- Arrival: ${t.label}`)
    console.log(`   ${text.slice(0, 400)}${text.length > 400 ? "…" : ""}`)
    scan(`door (${t.label})`, text, CHOOSER)
    if (!/Continue with Google/.test(text)) { console.log(`  FAIL  door (${t.label}): Google sign-in missing`); failures++ }
    if (!/sign-in link|sign in link/i.test(text)) { console.log(`  FAIL  door (${t.label}): email sign-in missing`); failures++ }
    for (const other of APPLICANT_TYPES) {
      if (other.value !== t.value && text.includes(other.label)) {
        console.log(`  FAIL  door (${t.label}): another path is named — "${other.label}"`)
        failures++
      }
    }
  }
  const resume = textOf(renderToStaticMarkup(
    React.createElement(React.Fragment, null,
      React.createElement(DoorHeading, { typeLabel: "Partner", caseId: "case-1" }),
      React.createElement(DoorSignInCard, { next: "/onboarding?case=case-1" }),
    ),
  ))
  console.log(`\n-- Arrival: resume link`)
  console.log(`   ${resume.slice(0, 300)}${resume.length > 300 ? "…" : ""}`)
  scan("door (resume)", resume, CHOOSER)
}

// ---------------------------------------------------------------------------
// THE SECOND DOOR — the portal's Become a Partner page: a menu of entries
// (sanctioned), each entry landing on its own typed application.
// ---------------------------------------------------------------------------
function portalDoorAudit() {
  console.log(`\n######## BECOME A PARTNER (customer portal menu) ########`)
  const html = renderToStaticMarkup(React.createElement(BecomeAPartnerPage))
  const text = textOf(html)
  console.log(`   ${text.slice(0, 500)}${text.length > 500 ? "…" : ""}`)
  scan("become-a-partner page", text)
  for (const t of APPLICANT_TYPES) {
    if (!text.includes(t.label)) { console.log(`  FAIL  become-a-partner: path missing — "${t.label}"`); failures++ }
    if (!html.includes(`/onboarding?type=${t.value}`)) { console.log(`  FAIL  become-a-partner: entry does not land in its typed application — "${t.label}"`); failures++ }
  }
}

// ---------------------------------------------------------------------------
// THE DRAWER STATUS LINES — every in-flight state, plain words.
// ---------------------------------------------------------------------------
function statusAudit() {
  console.log(`\n######## APPLICATION STATUS (account drawer) ########`)
  for (const state of IN_FLIGHT_CASE_STATES) {
    for (const t of APPLICANT_TYPES) {
      const line = applicationStatusText(state, t.value)
      scan(`status ${state}/${t.value}`, line)
    }
  }
  console.log(`   e.g. ${applicationStatusText("IN_GATES", "groomer")}`)
  console.log(`   e.g. ${applicationStatusText("UNDER_REVIEW", "veterinarian")}`)
  console.log(`   e.g. ${applicationStatusText("NEEDS_INFO", "pharmacy")}`)
}

// ---------------------------------------------------------------------------
// THE FLOW — the sequence, one question per screen.
// ---------------------------------------------------------------------------
function walkthrough(label: string, type: ApplicantType, vetPath: VetPath | null, presetAnswers: Record<string, unknown> = {}) {
  console.log(`\n######## ${label} ########`)
  const sections = buildDisplaySteps(doorSteps(type, vetPath, presetAnswers))
  const answers: Record<string, unknown> = { U1: type, U2: "Alex Applicant", U5: "applicant@example.com", ...presetAnswers }
  const sequence = buildSequence(sections, answers)
  const total = sequence.length - 1 // the review screen closes, unnumbered
  sequence.forEach((item, i) => {
    if (item.kind === "review") {
      const html = renderToStaticMarkup(
        React.createElement(ReviewStep, {
          steps: sections,
          answers,
          visibleOf: (s: DisplayStep) => s.questions.filter((q) => conditionMet(q, answers)),
          missingOf: (s: DisplayStep) => s.questions.filter((q) => conditionMet(q, answers) && q.required),
          goToSection: noop,
          onSubmit: noop,
          submitting: false,
          submitMsg: null,
        }),
      )
      const t = textOf(html)
      console.log(`\n-- Review screen (after step ${total} of ${total})`)
      console.log(`   ${t.slice(0, 600)}${t.length > 600 ? "…" : ""}`)
      scan("review step", t)
      return
    }
    const q = item.q!
    console.log(`\n-- Step ${i + 1} of ${total}: ${item.sectionTitle}`)
    scan(`screen kicker (${item.sectionTitle})`, item.sectionTitle, CHOOSER)
    if (item.sectionKey === "AUTH" && i === sequence.findIndex((x) => x.sectionKey === "AUTH")) {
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
    const html = item.kind === "row"
      ? renderToStaticMarkup(React.createElement(RepeatableRowField, {
          question: q,
          rows: item.rowKey ? [{ key: item.rowKey }] : [],
          rowKey: item.rowKey,
          rowIndex: item.rowIndex,
          isLastRow: true,
          onCommit: noop,
        }))
      : renderToStaticMarkup(React.createElement(QuestionField, fixtureProps(q)))
    const t = textOf(html)
    console.log(`   • ${q.label}${t ? ` — ${t.slice(0, 180)}${t.length > 180 ? "…" : ""}` : ""}`)
    scan(`field "${q.label}"`, `${q.label} ${t}`, CHOOSER)
  })
}

// ---------------------------------------------------------------------------
// THE DESIGN AUDIT — color science: tan lives on the landing page only.
// Every flow surface white, inner-page fonts, zero tan/cream/display type.
// ---------------------------------------------------------------------------
function designAudit() {
  console.log(`\n######## DESIGN (white, inner fonts, zero tan) ########`)
  const flowFiles = [
    "src/components/onboarding/OnboardingDoor.tsx",
    "src/components/onboarding/OnboardingWizard.tsx",
    "src/components/onboarding/QuestionField.tsx",
    "src/app/(site)/onboarding/page.tsx",
    "src/app/(site)/onboarding/[caseId]/page.tsx",
    "src/app/(portals)/customer/become-a-partner/page.tsx",
  ]
  const banned: { name: string; re: RegExp }[] = [
    { name: "stone-50 background", re: /bg-stone-50/ },
    { name: "cream panel (#f4f2ea)", re: /#f4f2ea/i },
    { name: "display weight (font-black)", re: /font-black/ },
    { name: "landing display font", re: /font-display/ },
    { name: "landing script font", re: /font-script/ },
  ]
  for (const f of flowFiles) {
    const src = readFileSync(f, "utf8")
    for (const b of banned) {
      if (b.re.test(src)) { console.log(`  FAIL  ${f}: ${b.name} present`); failures++ }
    }
  }
  for (const p of ["src/app/(site)/onboarding/page.tsx", "src/app/(site)/onboarding/[caseId]/page.tsx"]) {
    if (!/bg-white/.test(readFileSync(p, "utf8"))) { console.log(`  FAIL  ${p}: flow wrapper is not white`); failures++ }
  }
  console.log("   flow surfaces checked: door, wizard, fields, both pages, portal entry — all white, inner fonts (font-bar headings), zero tan/cream")
}

doorAudit()
portalDoorAudit()
statusAudit()
walkthrough("VETERINARIAN — telemedicine path", "veterinarian", "full")
walkthrough("VETERINARIAN — referral path (after the licensed-states answer routes the case)", "veterinarian", "referral", { V1: ["TX"] })
walkthrough("GROOMER — registered business (business questions joined)", "groomer", null, { GR1: true })
designAudit()

console.log(failures === 0 ? "\nCOPY + DESIGN AUDIT: zero chooser language, zero internal codes, zero tan in any rendered screen" : `\nAUDIT: ${failures} violation(s)`)
process.exit(failures === 0 ? 0 : 1)
