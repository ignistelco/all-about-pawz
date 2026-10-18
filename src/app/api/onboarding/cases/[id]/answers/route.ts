import { NextRequest, NextResponse } from "next/server"
import { pgQuery } from "@/lib/pg"
import {
  EngineUnavailable,
  authorizeCase,
  caseQuestions,
  ensureAuthUser,
  findRawSecret,
  isVendorEnvelope,
  issueOtp,
  linkAndMaybeVerifyAccount,
  runVetEligibility,
  secretsAvailable,
  setGate,
  storeAnswer,
  transition,
  validateWithEngine,
  vendorConfigured,
  vendorName,
  vetBranch,
  type QuestionDef,
} from "../../../_lib"

// POST /api/onboarding/cases/[id]/answers — applicant answers, backend only.
// Body: { questionId, value } | { answers: [{questionId, value}] } |
//       { answers: { [questionId]: value } }.
// Every value is validated via the engine's validateAnswer and stored on
// the owning gate's data.answers map. Deterministic drivers:
//   U3 DOB    → age gate (≥18: G1 passed, →AGE_CLEARED; <18: →REJECTED)
//   U5 email  → email OTP issued (hash-stored, sent via house sendEmail)
//   U6 phone  → SMS OTP via the codebase's Twilio leg when configured,
//               otherwise the channel is recorded pending_vendor honestly
//   U7 pass   → NEVER stored; creates the Supabase auth user (unconfirmed
//               until email OTP verifies, then confirmed + linked)
//   vendor qs → accept ONLY a {vendor, token, result} envelope; with no
//               vendor configured the gate records pending_vendor. Raw
//               ssn/routing/account_number keys are refused anywhere.
//   V1        → one capabilities row per licensed state (UNVERIFIED);
//               engine eligibility (E4) rules the branch, never intake.
export const dynamic = "force-dynamic"

const TERMINAL = new Set(["REJECTED", "OFFBOARDED", "APPROVED", "ACTIVE", "SUSPENDED"])

/** The question-flow machine (fsm.ts), loaded defensively like the vet
 *  module: FSM bookkeeping must never break answer intake. */
async function fsmModule(): Promise<typeof import("@/lib/onboarding/fsm") | null> {
  try {
    return await import("@/lib/onboarding/fsm")
  } catch {
    return null
  }
}

function ageOn(dob: Date, now = new Date()): number {
  let age = now.getFullYear() - dob.getFullYear()
  const m = now.getMonth() - dob.getMonth()
  if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) age--
  return age
}

async function ensureVetCapabilities(caseId: string, states: unknown): Promise<number> {
  if (!Array.isArray(states)) return 0
  const exists = await pgQuery<{ n: number }>(
    `select count(*)::int as n from information_schema.tables where table_schema='public' and table_name='capabilities'`,
  )
  if ((exists[0]?.n ?? 0) === 0) return 0
  let made = 0
  for (const s of states) {
    const jurisdiction = typeof s === "string" ? s.trim().toUpperCase() : ""
    if (!/^[A-Z]{2}$/.test(jurisdiction)) continue
    const r = await pgQuery(
      `insert into public.capabilities (case_id, capability, jurisdiction, status)
       values ($1::uuid, 'telemedicine', $2, 'UNVERIFIED')
       on conflict do nothing returning id`,
      [caseId, jurisdiction],
    ).catch(() => [])
    made += r.length
  }
  return made
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params
  const b = await req.json().catch(() => null)
  if (!b) return NextResponse.json({ error: "Invalid request" }, { status: 400 })

  // Raw-secret refusal runs before anything is stored — anywhere in the
  // payload, outside a vendor envelope.
  const secretKey = findRawSecret(b)
  if (secretKey) {
    return NextResponse.json(
      { error: `Refused: "${secretKey}" carries a raw secret value. Sensitive values are collected only through the vendor's hosted fields — submit a vendor token/result envelope instead.` },
      { status: 400 },
    )
  }

  const list: { questionId: string; value: unknown }[] = []
  if (typeof b.questionId === "string") list.push({ questionId: b.questionId, value: b.value })
  if (Array.isArray(b.answers)) for (const a of b.answers) if (a && typeof a.questionId === "string") list.push({ questionId: a.questionId, value: a.value })
  if (b.answers && typeof b.answers === "object" && !Array.isArray(b.answers)) {
    for (const [k, v] of Object.entries(b.answers as Record<string, unknown>)) list.push({ questionId: k, value: v })
  }
  if (!list.length) return NextResponse.json({ error: "Provide { questionId, value } or { answers }." }, { status: 400 })

  try {
    const auth = await authorizeCase(req, id)
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
    const { kase, gates } = auth
    if (TERMINAL.has(kase.state)) {
      return NextResponse.json({ error: `This application is ${kase.state.toLowerCase()} and no longer accepts answers.` }, { status: 409 })
    }
    // The case's question universe is CLOSED: exactly the questions in this
    // case's step plan (its own type + vet branch, src/lib/onboarding/
    // steps.ts). There is no global-registry fallback — a question from
    // another path's blocks can never be answered onto this case.
    let branch = kase.type === "veterinarian" ? await vetBranch(id).catch(() => null) : null
    let byId = new Map<string, QuestionDef>()
    const refreshUniverse = async () => {
      byId = new Map(caseQuestions(kase, branch).map((q) => [q.id, q]))
    }
    await refreshUniverse()
    // Spec gate order made structural: before the account is verified
    // (email confirmed + password set), only the classification, age and
    // account questions may be answered — no path/document answers yet.
    const preVerification = kase.state === "DRAFT" || kase.state === "CLASSIFIED" || kase.state === "AGE_CLEARED"
    const FRONT_DOOR_GATES = new Set(["G0", "G1", "G2"])
    const results: Record<string, unknown>[] = []
    let caseState = kase.state
    let rejected = false

    for (const { questionId, value } of list) {
      const q = byId.get(questionId)
      if (!q) {
        results.push({ questionId, ok: false, error: "That question isn't part of your application." })
        continue
      }
      // The veterinarian branch driver (V1, licensed states) is the one
      // exception: the branch must resolve FIRST — before the age gate
      // and before any sensitive collection — so it is answerable from
      // the moment the case exists (it carries state codes only).
      if (preVerification && !FRONT_DOOR_GATES.has(q.gate) && questionId !== "V1") {
        results.push({ questionId, ok: false, error: "Please verify your email and set your password first — those steps come before this part of the application." })
        continue
      }
      // V31 is a platform determination (recordDetermination), never an
      // applicant answer — refuse it here so it can never become a checkbox.
      if (questionId === "V31" || q.type === "determination") {
        results.push({ questionId, ok: false, error: "V31 is recorded by the platform from the facts of the relationship — it is not an applicant answer." })
        continue
      }

      // --- U7 password: transits to Supabase admin createUser, never stored.
      if (questionId === "U7" || q.type === "password") {
        if (typeof value !== "string" || value.length < 12) {
          results.push({ questionId, ok: false, error: "Password must be at least 12 characters." })
          continue
        }
        const acct = await ensureAuthUser(id, kase, value)
        if (!acct.userId) {
          results.push({ questionId, ok: false, error: acct.error ?? "Account creation failed." })
          continue
        }
        kase.userId = acct.userId
        const linked = await linkAndMaybeVerifyAccount(id, kase, gates, acct.userId)
        if (linked.verified) caseState = "ACCOUNT_VERIFIED"
        await storeAnswer(id, gates, q.gate, questionId, { set: true, accountCreated: acct.created, accountVerified: linked.verified })
        results.push({ questionId, ok: true, gate: q.gate, accountCreated: acct.created, accountVerified: linked.verified })
        continue
      }

      // --- Vendor-hosted questions: envelope or honest pending_vendor.
      if (q.vendor) {
        if (isVendorEnvelope(value)) {
          await storeAnswer(id, gates, q.gate, questionId, { vendor: value.vendor, token: value.token, result: value.result ?? null })
          results.push({ questionId, ok: true, gate: q.gate, vendorRecorded: value.vendor })
        } else if (!vendorConfigured()) {
          await storeAnswer(id, gates, q.gate, questionId, { pendingVendor: true }, { status: "pending_vendor" })
          results.push({ questionId, ok: true, gate: q.gate, status: "pending_vendor", vendorConfigured: false, note: "No vendor is configured for hosted collection yet — this step is recorded as pending_vendor and nothing was collected." })
        } else {
          results.push({ questionId, ok: false, error: "This step is collected through the vendor's hosted fields — submit a { vendor, token, result } envelope, not a raw value." })
        }
        continue
      }

      // --- Everything else: engine validation first.
      const v = validateWithEngine(q, value)
      if (!v.ok) {
        results.push({ questionId, ok: false, error: v.error })
        continue
      }

      // --- U3 DOB → the age gate. The threshold is the age of majority
      // for the case's jurisdiction from jurisdiction_rules (18 in most
      // states; AL/NE 19, MS 21) — the same fact the FSM's age guard
      // reads, so the lifecycle decision and the machine never disagree.
      if (questionId === "U3") {
        const dob = new Date(String(value))
        if (Number.isNaN(dob.getTime())) {
          results.push({ questionId, ok: false, error: "Date of birth must be a valid date." })
          continue
        }
        await storeAnswer(id, gates, q.gate, questionId, value)
        const flat: Record<string, unknown> = {}
        for (const g of gates) Object.assign(flat, (g.data?.answers ?? {}) as Record<string, unknown>)
        const v1States = Array.isArray(flat.V1) ? flat.V1.map(String) : []
        const jurisdiction =
          (typeof flat.V5 === "string" ? flat.V5 : null) ??
          v1States[0] ??
          (typeof kase.raw?.fsm_jurisdiction === "string" ? (kase.raw.fsm_jurisdiction as string) : null)
        const f = await fsmModule()
        const majority = f
          ? await f.majorityFor(kase.type as never, jurisdiction).catch(() => 18)
          : 18
        if (ageOn(dob) < majority) {
          await setGate(id, "G1", "failed").catch(() => {})
          await transition(id, "REJECTED", `Under the age of majority (${majority}) for ${jurisdiction ?? "the case jurisdiction"} (U3 age gate)`).catch(() => {})
          if (f) await f.advanceFsm(id, "age_rejected", { actor: "system:applicant_answers" }).catch(() => {})
          caseState = "REJECTED"
          rejected = true
          results.push({ questionId, ok: true, gate: "G1", result: "rejected_under_18" })
          break
        }
        await setGate(id, "G1", "passed").catch(() => {})
        if (f) await f.advanceFsm(id, "age_confirmed", { actor: "system:applicant_answers" }).catch(() => {})
        if (caseState === "CLASSIFIED" || caseState === "DRAFT") {
          await transition(id, "AGE_CLEARED", "Age gate passed (U3)").catch(() => {})
          caseState = "AGE_CLEARED"
          // Door-born case: the account already exists and its email was
          // verified by the sign-in, so the age leg landing completes G2
          // exactly as the code-verification path does — the case moves
          // to ACCOUNT_VERIFIED and the remaining steps unlock.
          if (kase.userId) {
            const linked = await linkAndMaybeVerifyAccount(id, kase, gates, kase.userId).catch(() => null)
            if (linked?.verified) caseState = "ACCOUNT_VERIFIED"
          }
        }
        results.push({ questionId, ok: true, gate: "G1", result: "age_cleared" })
        continue
      }

      // --- U5 email → OTP issue. The OTP target IS the case email.
      if (questionId === "U5") {
        if (typeof value !== "string" || !kase.email || value.trim().toLowerCase() !== kase.email.toLowerCase()) {
          results.push({ questionId, ok: false, error: "Email must match the address this application was started with." })
          continue
        }
        if (!(await secretsAvailable())) {
          results.push({ questionId, ok: false, error: "Verification storage is not configured yet (migration 20261137 pending)." })
          continue
        }
        await storeAnswer(id, gates, q.gate, questionId, value)
        const otp = await issueOtp(id, "email", kase.email)
        await setGate(id, "G2", "in_progress").catch(() => {})
        results.push({ questionId, ok: true, gate: q.gate, otpSent: otp.sent, channel: "email" })
        continue
      }

      // --- U6 phone → SMS OTP (Twilio leg when configured, else pending_vendor).
      if (questionId === "U6") {
        if (!(await secretsAvailable())) {
          results.push({ questionId, ok: false, error: "Verification storage is not configured yet (migration 20261137 pending)." })
          continue
        }
        await storeAnswer(id, gates, q.gate, questionId, value)
        const otp = await issueOtp(id, "phone", String(value))
        results.push({ questionId, ok: true, gate: q.gate, otpSent: otp.sent, pendingVendor: otp.pendingVendor, channel: "phone" })
        continue
      }

      // --- V1 vet states → E4 eligibility (ensures one capabilities row
      // per licensed state + routes full vs referral-only from state_rules).
      // The fallback row creation runs only when E4's module is unavailable;
      // rows stay UNVERIFIED there — eligibility is never decided here.
      if (questionId === "V1" && kase.type === "veterinarian") {
        await storeAnswer(id, gates, q.gate, questionId, value)
        const elig = await runVetEligibility(id)
        if (elig) {
          results.push({ questionId, ok: true, gate: q.gate, eligibility: elig })
        } else {
          const made = await ensureVetCapabilities(id, value).catch(() => 0)
          results.push({ questionId, ok: true, gate: q.gate, capabilitiesCreated: made, eligibility: "pending_e4" })
        }
        // The branch may have just been decided — replan the universe so
        // the rest of this batch is judged against the case's new path.
        branch = await vetBranch(id).catch(() => branch)
        await refreshUniverse()
        // Drive the question-flow machine: the licensed-states answer IS
        // the machine's routing event. select_state loads the rules for
        // the primary state, states_submitted routes the case (the
        // engine auto-chases ROUTED into the tele or referral chain).
        const f = await fsmModule()
        if (f) {
          const actor = "system:applicant_answers"
          let fsmState = kase.fsmState
          if (!fsmState) {
            const init = await f.initializeFsm(id, { actor }).catch(() => null)
            if (init?.ok) fsmState = "TYPE_SET"
          }
          if (fsmState === "TYPE_SET") {
            const primary = Array.isArray(value) && typeof value[0] === "string" ? value[0] : undefined
            const moved = await f.advanceFsm(id, "select_state", { actor, ...(primary ? { jurisdiction: primary } : {}) }).catch(() => null)
            if (moved?.ok) fsmState = "RULES_LOADED"
          }
          if (fsmState === "RULES_LOADED") {
            await f.advanceFsm(id, "states_submitted", { actor }).catch(() => {})
          }
        }
        continue
      }

      // --- File questions answered with an evidence ref (see documents route).
      if (q.type === "file" && typeof value === "string") {
        await storeAnswer(id, gates, q.gate, questionId, value, { evidenceRef: value })
        results.push({ questionId, ok: true, gate: q.gate, evidenceRef: value })
        continue
      }

      await storeAnswer(id, gates, q.gate, questionId, value)
      results.push({ questionId, ok: true, gate: q.gate })
    }

    // Question-flow machine bookkeeping for the batch (best-effort —
    // FSM position never fails an answer): a pharmacy that just gave
    // its operating/ship-to states fires its rules-loaded event, and
    // every case gets a decision tick so guarded decision states
    // (entity form, mobile, category, permit, locality) resolve the
    // moment their deciding answer lands.
    if (!rejected) {
      const f = await fsmModule()
      if (f) {
        const actor = "system:applicant_answers"
        if (kase.type === "pharmacy" && results.some((r) => r.ok && (r.questionId === "P5" || r.questionId === "P6"))) {
          await f.advanceFsm(id, "ops_states_submitted", { actor }).catch(() => {})
        }
        await f.tickFsm(id, { actor }).catch(() => {})
      }
    }

    const fresh = await authorizeCase(req, id).catch(() => null)
    return NextResponse.json({
      ok: results.every((r) => r.ok),
      caseId: id,
      state: fresh && fresh.ok ? fresh.kase.state : caseState,
      rejected,
      results,
      ...(vendorName() ? { vendor: vendorName() } : {}),
    })
  } catch (e) {
    if (e instanceof EngineUnavailable) return NextResponse.json({ error: e.message }, { status: 503 })
    console.error("[onboarding/cases/[id]/answers POST]", e)
    return NextResponse.json({ error: "Could not save your answer right now. Please try again later." }, { status: 500 })
  }
}
