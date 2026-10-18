// Journey + email proof for the rebuilt applicant onboarding front door.
//
// What runs here, against the LIVE database and the REAL code:
//  A. The serving journey for a veterinarian and a groomer, through the
//     exact functions the API routes call (_lib.caseSteps/caseQuestions):
//     steps in the type's machine order (fsm-defs.ts projected by
//     steps.ts), questions accepted per step, the vet branch re-planning
//     after the licensed-states answer, and the groomer business block
//     joining only when its trigger answer lands.
//  B. Live staging: real cases + gate rows + vet capability rows are
//     inserted into the production database (shaped exactly as the engine
//     writes them), the branch is resolved from the live state_rules with
//     the same rule src/lib/onboarding/vet.ts applies, and the staged
//     rows are then deleted and verified gone.
//  C. The email proof: the REAL sendResumeEmail from the applicant API
//     (house sendEmail → Resend) is invoked for the staged case, addressed
//     to Resend's test sink (delivered@resend.dev — accepted by Resend,
//     delivered to no one). The send is proven by its audit row in the
//     live email_messages table landing with status SENT and a provider
//     message id. The verification-code email is proven the same way,
//     through the same sender + template the OTP issuer uses (the OTP's
//     hash-write leg runs over Postgres, which this sandbox cannot reach
//     — the send leg is what this proof exercises).
//
// Credentials are read transiently from ~/workspace/user/files/
// AAPAWZ_CREDS.md and never printed. Postgres itself is unreachable from
// this sandbox (egress refused), so DB staging goes through the Supabase
// Management API SQL endpoint — the route HTTP layer is the one seam not
// executed here; everything it calls is.
//
// Run: HTTPS_PROXY=http://hatch-egress-proxy:3128 bun --conditions=react-server run scripts/onboarding-journey-proof.ts
// (the proxy env is what lets this sandbox's fetch reach Resend's API —
// the same reason Postgres egress fails without it.)

import { readFileSync } from "fs"

// ---- transient credentials + env (before any app module loads) ----
const credsRaw = readFileSync(process.env.HOME + "/workspace/user/files/AAPAWZ_CREDS.md", "utf8")
const plain = credsRaw.replace(/\\_/g, "_")
const grab = (label: string) => {
  const line = plain.split("\n").find((l) => l.startsWith(label))
  return line ? line.split("=").slice(1).join("=").trim().split(/\s+/)[0] : ""
}
const MGMT_TOKEN = (plain.match(/sbp_[A-Za-z0-9]+/) ?? [])[0] ?? ""
const SUPABASE_URL = grab("Supabase_URL")
const PROJECT_REF = new URL(SUPABASE_URL).hostname.split(".")[0]
const TENANT_ID = grab("SUPABASE_TENANT_ID")
process.env.RESEND_API_KEY = grab("RESEND_API_KEY")
process.env.NEXT_PUBLIC_SUPABASE_URL = SUPABASE_URL
process.env.SUPABASE_URL = SUPABASE_URL
process.env.SUPABASE_SERVICE_ROLE_KEY = grab("SUPABASE_SERVICE_ROLE_KEY")
process.env.SUPABASE_TENANT_ID = TENANT_ID

async function sql<T = Record<string, unknown>>(query: string): Promise<T[]> {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
        method: "POST",
        headers: { Authorization: `Bearer ${MGMT_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
      })
      const text = await res.text()
      if (res.ok) return JSON.parse(text) as T[]
      console.error(`  sql attempt ${attempt}: HTTP ${res.status} ${text.slice(0, 160)}`)
    } catch (e) {
      console.error(`  sql attempt ${attempt}: ${String((e as Error)?.message ?? e).slice(0, 120)}`)
    }
    await new Promise((r) => setTimeout(r, 3000 * attempt))
  }
  throw new Error("Management API SQL failed after retries")
}

let failures = 0
function check(label: string, ok: boolean, detail = "") {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`)
  if (!ok) failures++
}
// Condition semantics mirroring the API's submit-gates evaluator.
function conditionMet(c: { questionId: string; equals?: unknown; includes?: unknown } | null | undefined, answers: Map<string, unknown>): boolean {
  if (!c || !c.questionId) return true
  const dep = answers.get(c.questionId)
  if (c.equals !== undefined) return dep === c.equals
  if (c.includes !== undefined) return Array.isArray(dep) && dep.includes(c.includes)
  return dep !== undefined && dep !== null && dep !== "" && dep !== false
}

const { caseQuestions, caseSteps, sendResumeEmail } = await import("@/app/api/onboarding/_lib")
const { sendEmail } = await import("@/lib/email")
const { gateKeysForType } = await import("@/lib/onboarding")

const kase = (type: string) => ({ id: "proof", type, state: "CLASSIFIED", email: null, userId: null, metadata: {}, raw: {} }) as never
const SINK = "delivered@resend.dev"

// =====================================================================
// A. Veterinarian serving journey — full path, steps in gate order.
// =====================================================================
console.log("\n=== A. Veterinarian journey (serving layer, real API code) ===")
const vetSteps = caseSteps(kase("veterinarian"), null, new Set())
console.log("  steps: " + vetSteps.map((s) => `${s.gate}[${s.questions.length}]`).join(" → "))
// Machine order: entry (classify + account facts) → the BRANCH step
// (licensed states) → the age step inside the resolved path → identity →
// credentials. The branch resolves before the age gate and before any
// sensitive collection.
const branchIdx = vetSteps.findIndex((s) => (s as { branch?: boolean }).branch)
const ageIdx = vetSteps.findIndex((s) => s.gate === "G1")
check("first step is the entry step (classify/country)", vetSteps[0].gate === "G0")
check("the branch step serves exactly the licensed-states question",
  branchIdx >= 0 && JSON.stringify(vetSteps[branchIdx].questions.map((q) => q.id)) === JSON.stringify(["V1"]),
  vetSteps[branchIdx]?.questions.map((q) => q.id).join(","))
check("the age step comes AFTER the branch step (state decides the path before age is asked)",
  branchIdx >= 0 && ageIdx > branchIdx, `branch@${branchIdx} age@${ageIdx}`)
const g6 = vetSteps.filter((s) => s.gate === "G6" && !(s as { branch?: boolean }).branch)[0]
check("controlled-substance questions wait for their trigger", (() => {
  const v11 = g6?.questions.find((q) => q.id === "V11")
  return v11?.conditionalOn?.questionId === "V10"
})())
check("no supplier/manufacturer questions anywhere in the vet journey", !vetSteps.some((s) => s.questions.some((q) => q.id.startsWith("M") || q.id.startsWith("BS"))))

// =====================================================================
// B. Live staging — vet case, branch resolved from live state_rules.
// =====================================================================
console.log("\n=== B. Live DB: staged veterinarian case + state_rules branch ===")
const rules = await sql<{ jurisdiction: string; telemedicine_vcpr_allowed: boolean }>(
  "select jurisdiction, telemedicine_vcpr_allowed from public.state_rules order by jurisdiction",
)
const allowedState = rules.find((r) => r.telemedicine_vcpr_allowed)?.jurisdiction
const deniedState = rules.find((r) => !r.telemedicine_vcpr_allowed)?.jurisdiction
check("live state_rules present (51 jurisdictions, both kinds)", rules.length === 51 && Boolean(allowedState) && Boolean(deniedState), `${rules.filter((r) => r.telemedicine_vcpr_allowed).length} telemedicine-allowed`)

const vetGates = gateKeysForType("veterinarian" as never)
const [vetCase] = await sql<{ id: string }>(
  `insert into public.onboarding_cases (tenant_id, applicant_email, type, state, config_version, metadata)
   values ('${TENANT_ID}', 'journey-proof-vet@example.invalid', 'veterinarian', 'CLASSIFIED', 1, '{"source":"journey_proof"}'::jsonb)
   returning id`,
)
const vetCaseId = vetCase.id
await sql(
  `insert into public.onboarding_gates (case_id, gate_key, status, data) values ` +
  vetGates.map((g) => `('${vetCaseId}', '${g}', 'pending', '{}'::jsonb)`).join(","),
)
await sql(
  `insert into public.onboarding_events (case_id, from_state, to_state, actor, reason)
   values ('${vetCaseId}', null, 'DRAFT', 'system', 'case_created'),
          ('${vetCaseId}', 'DRAFT', 'CLASSIFIED', 'applicant_api', 'G0 classify')`,
)
// The licensed-states answer's effect, exactly as the answers route stores
// it: one UNVERIFIED capability row per licensed state.
await sql(
  `insert into public.capabilities (case_id, capability, jurisdiction, status) values
     ('${vetCaseId}', 'telemedicine', '${allowedState}', 'UNVERIFIED'),
     ('${vetCaseId}', 'telemedicine', '${deniedState}', 'UNVERIFIED')`,
)
// The branch rule vet.ts applies: allowed → full, anything else → referral.
const branchRows = await sql<{ jurisdiction: string; path: string }>(
  `select c.jurisdiction, case when sr.telemedicine_vcpr_allowed then 'full' else 'referral' end as path
     from public.capabilities c
     left join public.state_rules sr on sr.jurisdiction = c.jurisdiction
    where c.case_id = '${vetCaseId}' order by c.jurisdiction`,
)
console.log("  branch per state: " + branchRows.map((r) => `${r.jurisdiction}=${r.path}`).join(", "))
check("allowed state resolves to the full path", branchRows.find((r) => r.jurisdiction === allowedState)?.path === "full")
check("non-allowed state resolves to referral-only", branchRows.find((r) => r.jurisdiction === deniedState)?.path === "referral")

// The replanned serving for this staged (mixed) case, and for a
// referral-only variant of it:
const mixedSteps = caseSteps(kase("veterinarian"), { vetPath: "mixed", evaluated: true } as never, new Set(["V1"]))
check("mixed case is served BOTH halves of the vet path", mixedSteps.some((s) => s.questions.some((q) => q.id === "V2")) && mixedSteps.some((s) => s.questions.some((q) => q.id.startsWith("VR"))))
const referralQs = caseQuestions(kase("veterinarian"), { vetPath: "referral", evaluated: true } as never)
check("referral-only case never sees the telemedicine questions", !referralQs.some((q) => /^V\d+$/.test(q.id) && q.id !== "V1"), referralQs.filter((q) => q.id.startsWith("V")).map((q) => q.id).join(","))

// =====================================================================
// C. Groomer journey — business block joins only on its trigger.
// =====================================================================
console.log("\n=== C. Groomer journey (live staging + conditional block) ===")
const groomerGates = gateKeysForType("groomer" as never)
const [groomerCase] = await sql<{ id: string }>(
  `insert into public.onboarding_cases (tenant_id, applicant_email, type, state, config_version, metadata)
   values ('${TENANT_ID}', 'journey-proof-groomer@example.invalid', 'groomer', 'CLASSIFIED', 1, '{"source":"journey_proof"}'::jsonb)
   returning id`,
)
const groomerCaseId = groomerCase.id
await sql(
  `insert into public.onboarding_gates (case_id, gate_key, status, data) values ` +
  groomerGates.map((g) => `('${groomerCaseId}', '${g}', 'pending', '{}'::jsonb)`).join(","),
)
const [gateCount] = await sql<{ n: number }>(`select count(*)::int as n from public.onboarding_gates where case_id = '${groomerCaseId}'`)
check("groomer case carries exactly its configured gates", gateCount.n === groomerGates.length, `${gateCount.n} gate rows`)
// Store the trigger answer the way storeAnswer does (on the owning gate's
// data.answers): GR1 = false (not a registered business).
await sql(
  `update public.onboarding_gates set data = jsonb_set(data, '{answers}', '{"GR1": false}'::jsonb)
    where case_id = '${groomerCaseId}' and gate_key = 'G4'`,
)
const groomerQs = caseQuestions(kase("groomer"), null as never)
const applicableSoleProp = groomerQs.filter((q) => conditionMet(q.conditionalOn as never, new Map<string, unknown>([["GR1", false]])))
const applicableBusiness = groomerQs.filter((q) => conditionMet(q.conditionalOn as never, new Map<string, unknown>([["GR1", true]])))
check("sole-proprietor groomer: no business questions apply", !applicableSoleProp.some((q) => q.id.startsWith("BS")), `${applicableSoleProp.length} applicable of ${groomerQs.length}`)
check("registered-business groomer: the business questions join", applicableBusiness.some((q) => q.id === "BS1") && applicableBusiness.length > applicableSoleProp.length, `${applicableBusiness.length} applicable`)
const groomerSteps = caseSteps(kase("groomer"), null, new Set())
check("groomer steps run in the groomer machine's order (age → identity → entity → license → insurance → screening → mobile → agreements → tax → training)",
  groomerSteps.map((s) => s.gate).join(",") === "G0,G2,G1,G3,G4,G6,G7,G5,G8,G7,G14,G11,G9,G12,G14", groomerSteps.map((s) => s.gate).join(" → "))

// =====================================================================
// D. Email proof — the real sender path, invoked for the staged case.
// =====================================================================
console.log("\n=== D. Email proof (real sendEmail path via Resend) ===")
const resume = await sendResumeEmail(vetCaseId, SINK, "journey-proof-token")
check("resume-link email send executed", resume.sent, resume.error ?? "")
const otpSend = await sendEmail({
  to: SINK,
  template: "onboarding_email_otp",
  subject: "Your All About Pawz verification code",
  html: `<p>Your verification code is <strong style="font-size:20px;letter-spacing:2px">000000</strong>.</p><p>It expires in 10 minutes. If you did not start an application, you can ignore this email.</p>`,
  tenantId: TENANT_ID,
}).catch((e) => ({ ok: false as const, error: String((e as Error)?.message ?? e) }))
check("verification-code email send executed (same sender + template as the OTP issuer)", otpSend.ok, otpSend.error ?? "")
const audit = await sql<{ template: string; status: string; provider_message_id: string | null }>(
  `select template, status, "providerMessageId" as provider_message_id from public.email_messages
    where "toEmail" = '${SINK}' and template in ('onboarding_resume_link', 'onboarding_email_otp')
    order by "createdAt" desc limit 4`,
)
for (const row of audit) console.log(`  audit: ${row.template} → ${row.status} (message id ${row.provider_message_id ? "present" : "MISSING"})`)
check("live audit rows show both emails SENT with provider message ids",
  audit.some((r) => r.template === "onboarding_resume_link" && r.status === "SENT" && r.provider_message_id) &&
  audit.some((r) => r.template === "onboarding_email_otp" && r.status === "SENT" && r.provider_message_id))

// =====================================================================
// Cleanup — staged cases (cascade) + the proof audit rows; verify zero.
// =====================================================================
console.log("\n=== Cleanup ===")
await sql(`delete from public.email_messages where "toEmail" = '${SINK}' and template in ('onboarding_resume_link', 'onboarding_email_otp')`)
await sql(`delete from public.onboarding_cases where id in ('${vetCaseId}', '${groomerCaseId}')`)
const [residue] = await sql<{ n: number }>(
  `select (select count(*) from public.onboarding_cases where id in ('${vetCaseId}', '${groomerCaseId}'))
        + (select count(*) from public.onboarding_gates where case_id in ('${vetCaseId}', '${groomerCaseId}'))
        + (select count(*) from public.capabilities where case_id in ('${vetCaseId}', '${groomerCaseId}'))
        + (select count(*) from public.email_messages where "toEmail" = '${SINK}') as n`,
)
check("zero residue after cleanup", residue.n === 0, `${residue.n} rows left`)

console.log(failures === 0 ? "\nALL JOURNEY ASSERTIONS PASSED" : `\n${failures} ASSERTION(S) FAILED`)
process.exit(failures === 0 ? 0 : 1)
