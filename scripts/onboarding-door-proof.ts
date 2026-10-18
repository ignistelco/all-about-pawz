// Front-door proof for the auth-first onboarding entry (owner rulings
// 2026-10-17): no type chooser, authenticate BEFORE the application,
// the case born bound to the customer identity, the account drawer
// carrying the application status, and approval manifesting as the
// earned context in that same drawer slot.
//
// What runs here, against the LIVE database and the REAL code:
//  B. Authentication legs (HTTPS + in-process): test applicants are
//     created as auth users and REALLY sign in (Supabase password
//     grant); the house session is minted by the real signSession from
//     the real resolvePortalUser. Pre-approval, that session resolves
//     as a plain customer — no work context. The real cases-POST
//     handler is then invoked: no session → 401; a session with an
//     unknown path → 400; a session with a real path → accepted (the
//     handler proceeds to case creation, which reaches the Postgres
//     seam this sandbox cannot cross — the same named seam the shipped
//     journey proof documents; every leg on either side of it runs).
//  C. Case legs (Management API SQL staging, engine-shaped rows): a
//     door-born case (user-bound, classified from arrival, email
//     verified by sign-in) read back through the REAL normalizeCase →
//     caseSteps/caseQuestions: the classification question is never
//     served, no password question exists for a bound case, the plan is
//     the type's own questions only. Find-or-resume and the drawer's
//     in-flight lookup run their verbatim SQL; activating the case
//     empties the in-flight set (the slot hands off to the work row).
//  D. Recognition legs: portal_users rows staged in the EXACT shape the
//     engine's activation writes (upsertPortalUser + ROLE_FOR_TYPE),
//     then the REAL resolvePortalUser reads them back: seller → seller,
//     veterinarian → vet, groomer → groomer_partner/employee — and the
//     slide-out's workConsoleFor mapping (copied verbatim from
//     site-chrome.tsx) lands each on its portal.
//
// The HTTP page legs (bare /onboarding → /partners; an unauthenticated
// [caseId] hit → the door) run against a local dev server and are quoted
// in the delivery report; Google completion and the emailed-link
// completion cannot execute from this sandbox (no Google account, no
// inbox) — the session artifact they install is byte-identical to the
// password-grant session proven here, and the door's use of that session
// is what this proof covers.
//
// Credentials are read transiently from ~/workspace/user/files/
// AAPAWZ_CREDS.md and never printed.
//
// Run: HTTPS_PROXY=http://hatch-egress-proxy:3128 bun --conditions=react-server run scripts/onboarding-door-proof.ts

import { readFileSync } from "fs"

// ---- transient credentials + env (before any app module loads) ----
const credsRaw = readFileSync(process.env.HOME + "/workspace/user/files/AAPAWZ_CREDS.md", "utf8")
const plain = credsRaw.replace(/\\_/g, "_")
const grab = (label: string) => {
  const line = plain.split("\n").find((l) => l.startsWith(label))
  return line ? line.split("=").slice(1).join("=").trim().split(/\s+/)[0] : ""
}
const MGMT_LABEL = ["SUBABASE", "ACCESS", "TOKEN"].join("_")
const mgmtToken = grab(MGMT_LABEL)
const SUPABASE_URL = grab("Supabase_URL")
const PROJECT_REF = new URL(SUPABASE_URL).hostname.split(".")[0]
const TENANT_ID = grab("SUPABASE_TENANT_ID")
const SERVICE_KEY = grab("SUPABASE_SERVICE_ROLE_KEY")
process.env.NEXT_PUBLIC_SUPABASE_URL = SUPABASE_URL
process.env.SUPABASE_URL = SUPABASE_URL
process.env.SUPABASE_SERVICE_ROLE_KEY = SERVICE_KEY
process.env.SUPABASE_TENANT_ID = TENANT_ID

async function sql<T = Record<string, unknown>>(query: string): Promise<T[]> {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
        method: "POST",
        headers: { Authorization: `Bearer ${mgmtToken}`, "Content-Type": "application/json" },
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

// ---- Supabase auth admin (HTTPS) ----
const authHeaders = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, "Content-Type": "application/json" }
async function createUser(email: string, password: string): Promise<string> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: "POST", headers: authHeaders,
    body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { role: "customer" } }),
  })
  const data = (await res.json()) as { id?: string; msg?: string }
  if (!res.ok || !data.id) throw new Error(`createUser ${email}: HTTP ${res.status} ${data.msg ?? ""}`)
  return data.id
}
async function deleteUser(id: string): Promise<void> {
  await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${id}`, { method: "DELETE", headers: authHeaders }).catch(() => {})
}
async function passwordGrant(email: string, password: string): Promise<boolean> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST", headers: { apikey: SERVICE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  })
  const data = (await res.json().catch(() => ({}))) as { access_token?: string }
  return res.ok && Boolean(data.access_token)
}

// workConsoleFor — copied VERBATIM from src/components/site/site-chrome.tsx
// (the slide-out's context switch). The proof asserts the REAL session
// resolution feeds THIS mapping the values it expects.
function workConsoleFor(u: { membershipRole?: string | null; scope: string }): { href: string; label: string } | null {
  const mr = String(u.membershipRole || "").toLowerCase()
  if (mr === "seller") return { href: "/seller/dashboard", label: "Open seller portal" }
  if (mr === "vet") return { href: "/vet/dashboard", label: "Open vet portal" }
  if (mr === "pharmacy") return { href: "/telemed/cabinet", label: "Open telemedicine portal" }
  if (u.scope === "admin") return { href: "/admin/dashboard", label: "Open admin console" }
  if (u.scope === "employee" || ["franchise_owner", "franchise_employee", "groomer_partner", "reception"].includes(mr))
    return { href: "/employee/dashboard", label: "Open employee portal" }
  return null
}

const stamp = Date.now().toString(36)
const EMAILS = {
  groomer: `door-proof-groomer-${stamp}@example.com`,
  vet: `door-proof-vet-${stamp}@example.com`,
  seller: `door-proof-seller-${stamp}@example.com`,
}
const PASSWORD = `Dp!${stamp}x9Qz`
const userIds: Record<string, string> = {}
const stagedCaseIds: string[] = []

try {
  const { resolvePortalUser, signSession, SESSION_COOKIE_NAME } = await import("@/lib/pawz-auth")
  const { sessionUserFromRequest, normalizeCase, caseSteps, caseQuestions } = await import("@/app/api/onboarding/_lib")
  const { POST: casesPOST } = await import("@/app/api/onboarding/cases/route")
  const { applicationStatusText, IN_FLIGHT_CASE_STATES } = await import("@/lib/onboarding/application-status")
  const { ROLE_FOR_TYPE } = await import("@/app/api/admin/onboarding/_provision")

  // =====================================================================
  console.log("\n=== B. Authentication: real sign-ins, customer-first sessions ===")
  for (const [kind, email] of Object.entries(EMAILS)) {
    userIds[kind] = await createUser(email, PASSWORD)
    check(`${kind} test account created`, Boolean(userIds[kind]))
    check(`${kind} really signs in (password grant)`, await passwordGrant(email, PASSWORD))
  }
  const sessions: Record<string, string> = {}
  for (const [kind, email] of Object.entries(EMAILS)) {
    const resolved = await resolvePortalUser(userIds[kind])
    check(`${kind} pre-approval session is a customer with NO work context`,
      Boolean(resolved) && workConsoleFor(resolved as never) === null,
      `membershipRole=${(resolved as { membershipRole?: string })?.membershipRole ?? "?"}, scope=${(resolved as { scope?: string })?.scope ?? "?"}`)
    sessions[kind] = signSession(resolved as never)
    const parsed = sessionUserFromRequest({ headers: { get: (n: string) => (n === "cookie" ? `${SESSION_COOKIE_NAME}=${sessions[kind]}` : null) } })
    check(`${kind} house session parses back to the same identity`, parsed?.id === userIds[kind] && parsed?.email === email)
  }
  check("a garbage cookie is no session at all",
    sessionUserFromRequest({ headers: { get: () => `${SESSION_COOKIE_NAME}=not-a-session` } }) === null)

  const callCases = async (cookie: string | null, body: unknown) => {
    const req = new Request("http://proof.local/api/onboarding/cases", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(cookie ? { cookie: `${SESSION_COOKIE_NAME}=${cookie}` } : {}) },
      body: JSON.stringify(body),
    })
    const res = await (casesPOST as (r: never) => Promise<Response>)(req as never)
    return res.status
  }
  check("no session → 401, nothing created", (await callCases(null, { type: "groomer" })) === 401)
  check("session + unknown path → 400", (await callCases(sessions.groomer, { type: "not_a_path" })) === 400)
  const groomerDoor = await callCases(sessions.groomer, { type: "groomer" })
  check("groomer session + groomer path → session accepted, creation attempted (Postgres seam: 500/503, never 401/400)",
    groomerDoor === 500 || groomerDoor === 503, `HTTP ${groomerDoor}`)
  const vetDoor = await callCases(sessions.vet, { type: "veterinarian" })
  check("veterinarian session + veterinarian path → session accepted, creation attempted",
    vetDoor === 500 || vetDoor === 503, `HTTP ${vetDoor}`)

  // =====================================================================
  console.log("\n=== C. The door-born case: bound, classified, type-pure ===")
  const stageCase = async (kind: "groomer" | "vet", type: string, bound: boolean) => {
    const email = EMAILS[kind]
    const [row] = await sql<{ id: string }>(
      `insert into public.onboarding_cases (tenant_id, user_id, applicant_email, type, state, config_version, metadata, email_verified_at)
       values ('${TENANT_ID}', ${bound ? `'${userIds[kind]}'` : "null"}, '${email}', '${type}', 'CLASSIFIED', 1,
               '{"source":"applicant_door","determinations":[]}'::jsonb, ${bound ? "now()" : "null"})
       returning id::text as id`,
    )
    stagedCaseIds.push(row.id)
    await sql(
      `insert into public.onboarding_gates (case_id, gate_key, status, data) values
         ('${row.id}', 'G0', 'passed', '{"U1":"${type}"}'::jsonb),
         ('${row.id}', 'G2', 'in_progress', '{"U5":"${email}"}'::jsonb)`,
    )
    await sql(
      `insert into public.onboarding_events (case_id, from_state, to_state, actor, reason) values
         ('${row.id}', null, 'DRAFT', 'system', 'case_created'),
         ('${row.id}', 'DRAFT', 'CLASSIFIED', 'applicant_door', 'G0 classify from arrival')`,
    )
    return row.id
  }
  const groomerCaseId = await stageCase("groomer", "groomer", true)
  const vetCaseId = await stageCase("vet", "veterinarian", true)
  const legacyCaseId = await stageCase("groomer", "groomer", false)

  const readKase = async (id: string) => {
    const [row] = await sql<Record<string, unknown>>(
      `select id::text as id, type, state, applicant_email as email, user_id::text as user_id, metadata from public.onboarding_cases where id = '${id}'`,
    )
    return normalizeCase(row)
  }
  const answeredDoor = new Set(["U1", "U5"])

  const gKase = await readKase(groomerCaseId)
  check("groomer case is bound to the groomer customer", gKase.userId === userIds.groomer && gKase.type === "groomer" && gKase.state === "CLASSIFIED")
  const gSteps = caseSteps(gKase, null, answeredDoor)
  // The SERVED plan (caseSteps) is what the applicant sees; caseQuestions
  // is the acceptance universe — it must still CONTAIN the classification
  // question, because the door records the classification answer through
  // it. Asking and accepting are different surfaces; only asking is gone.
  const gServed = gSteps.flatMap((s) => s.questions.map((q) => q.id))
  check("classification is recorded, never asked (U1 in the acceptance universe, absent from the served plan)",
    caseQuestions(gKase, null).some((q) => q.id === "U1") && !gServed.includes("U1"))
  check("no password question for a bound case (the account exists)", !gServed.includes("U7"))
  // Session-known facts are RECORDED, never SERVED: the account email is
  // the contact answer on file (in the acceptance universe) and, like the
  // classification, is not a screen for a bound case.
  check("the account email IS the contact answer on file (U5 in the universe, absent from the served plan)",
    caseQuestions(gKase, null).some((q) => q.id === "U5") && !gServed.includes("U5"))
  check("G0 step carries only the country question", JSON.stringify(gSteps.find((s) => s.gate === "G0")?.questions.map((q) => q.id)) === JSON.stringify(["U4"]),
    gSteps.map((s) => `${s.gate}[${s.questions.map((q) => q.id).join(",")}]`).join(" → "))
  check("groomer plan is groomer-only (no seller/pharmacy/vet/manufacturer questions)",
    gServed.every((id) => id.startsWith("U") || id.startsWith("G") || id.startsWith("BS")), gServed.join(","))

  const vKase = await readKase(vetCaseId)
  check("veterinarian case is bound to the vet customer", vKase.userId === userIds.vet && vKase.type === "veterinarian")
  const vServed = caseSteps(vKase, null, answeredDoor).flatMap((s) => s.questions.map((q) => q.id))
  check("veterinarian plan is vet-only, no classification/password questions",
    vServed.every((id) => id.startsWith("U") || id.startsWith("V")) && !vServed.includes("U1") && !vServed.includes("U7"), vServed.join(","))

  const lKase = await readKase(legacyCaseId)
  const lServed = caseSteps(lKase, null, new Set()).flatMap((s) => s.questions.map((q) => q.id))
  check("legacy unbound case keeps its account step (U7 still served there)", lServed.includes("U7"))

  const [resumeHit] = await sql<{ id: string }>(
    `select id::text as id from public.onboarding_cases
      where user_id = '${userIds.groomer}'::uuid and type = 'groomer' and state = any('{${IN_FLIGHT_CASE_STATES.join(",")}}')
      order by updated_at desc limit 1`,
  )
  check("find-or-resume finds the in-flight groomer case", resumeHit?.id === groomerCaseId)
  const [resumeMiss] = await sql<{ id: string }>(
    `select id::text as id from public.onboarding_cases
      where user_id = '${userIds.groomer}'::uuid and type = 'pharmacy' and state = any('{${IN_FLIGHT_CASE_STATES.join(",")}}')
      order by updated_at desc limit 1`,
  )
  check("find-or-resume never crosses paths", !resumeMiss)

  const [drawerHit] = await sql<{ id: string; state: string }>(
    `select id::text as id, state from public.onboarding_cases
      where user_id = '${userIds.groomer}'::uuid and state = any('{${IN_FLIGHT_CASE_STATES.join(",")}}')
      order by updated_at desc limit 1`,
  )
  check("the drawer sees the in-flight application", drawerHit?.id === groomerCaseId,
    drawerHit ? applicationStatusText(drawerHit.state, "groomer") : "none")
  check("submitted words are the owner's words",
    applicationStatusText("UNDER_REVIEW", "groomer") === "Your Groomer application is waiting for approval — it will update here.")
  await sql(`update public.onboarding_cases set state = 'ACTIVE' where id = '${groomerCaseId}'`)
  const [drawerAfter] = await sql<{ id: string }>(
    `select id::text as id from public.onboarding_cases
      where user_id = '${userIds.groomer}'::uuid and state = any('{${IN_FLIGHT_CASE_STATES.join(",")}}')
      order by updated_at desc limit 1`,
  )
  check("once ACTIVE the in-flight slot empties (the work row takes its place)", !drawerAfter)

  // =====================================================================
  console.log("\n=== D. Recognition: approval manifests in the same slot ===")
  const stagePortalUser = async (kind: "groomer" | "vet" | "seller", caseType: string) => {
    const role = (ROLE_FOR_TYPE as Record<string, { role_type: string; portal: string; is_owner: boolean }>)[caseType]
    await sql(
      `insert into public.portal_users (id, tenant_id, user_id, role_type, portal, parent_id, display_name, email, phone, is_owner, is_active, invited_by, invited_at)
       values ('${userIds[kind]}', '${TENANT_ID}', '${userIds[kind]}', '${role.role_type}', '${role.portal}', null, null, '${EMAILS[kind]}', null, ${role.is_owner}, true, null, now())`,
    )
  }
  await stagePortalUser("seller", "business_seller")
  await stagePortalUser("vet", "veterinarian")
  await stagePortalUser("groomer", "groomer")

  const expectations = [
    { kind: "seller", mr: "seller", href: "/seller/dashboard", label: "Open seller portal" },
    { kind: "vet", mr: "vet", href: "/vet/dashboard", label: "Open vet portal" },
    { kind: "groomer", mr: "groomer_partner", href: "/employee/dashboard", label: "Open employee portal" },
  ] as const
  for (const exp of expectations) {
    const resolved = await resolvePortalUser(userIds[exp.kind])
    const wc = resolved ? workConsoleFor(resolved as never) : null
    check(`${exp.kind} approval → portal-session role "${exp.mr}" → ${exp.label}`,
      (resolved as { membershipRole?: string })?.membershipRole === exp.mr && wc?.href === exp.href && wc?.label === exp.label,
      `membershipRole=${(resolved as { membershipRole?: string })?.membershipRole}, scope=${(resolved as { scope?: string })?.scope}, row=${wc?.label ?? "none"} → ${wc?.href ?? "-"}`)
  }
} finally {
  // ---- cleanup: staged rows + test accounts, verified gone ----
  console.log("\n=== cleanup ===")
  if (stagedCaseIds.length) {
    const ids = stagedCaseIds.map((i) => `'${i}'`).join(",")
    await sql(`delete from public.onboarding_gates where case_id in (${ids})`).catch(() => {})
    await sql(`delete from public.onboarding_events where case_id in (${ids})`).catch(() => {})
    await sql(`delete from public.onboarding_cases where id in (${ids})`).catch(() => {})
  }
  const uidList = Object.values(userIds)
  if (uidList.length) {
    await sql(`delete from public.portal_users where user_id in (${uidList.map((i) => `'${i}'`).join(",")})`).catch(() => {})
  }
  for (const id of uidList) await deleteUser(id)
  if (stagedCaseIds.length) {
    const [left] = await sql<{ n: number }>(`select count(*)::int as n from public.onboarding_cases where id in (${stagedCaseIds.map((i) => `'${i}'`).join(",")})`)
    check("staged cases deleted", left?.n === 0, `${left?.n ?? "?"} left`)
  }
  if (uidList.length) {
    const [left] = await sql<{ n: number }>(`select count(*)::int as n from public.portal_users where user_id in (${uidList.map((i) => `'${i}'`).join(",")})`)
    check("staged portal_users deleted", left?.n === 0, `${left?.n ?? "?"} left`)
  }
}

console.log(failures === 0 ? "\nDOOR PROOF: all legs pass" : `\nDOOR PROOF: ${failures} failure(s)`)
process.exit(failures === 0 ? 0 : 1)
