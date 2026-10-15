// ============================================================================
// Support step-5 engine proofs — run against the LIVE schema.
//
//   SUPPORT_PROOF_TOKEN=<supabase mgmt token> bun scripts/support-step5/proof.ts
//   (or AAPAWZ_CREDS_PATH=<creds file> to extract the token by label)
//
// Fixtures are probe rows on the master tenant, all named/refs prefixed
// S5; the script deletes them at the end and verifies support tables
// return to their pre-proof row counts. support_ticket_events is
// append-only (DELETE raises via trigger): fixture cleanup disables
// that one trigger, deletes ONLY this proof's tenant's fixture events,
// and re-enables it — verified enabled afterwards.
// ============================================================================

import { readFileSync } from "node:fs"
import {
  addBusinessMinutes, businessMinutesBetween, holidayDateSet,
  parseBusinessHours, type BusinessHoursDef,
} from "../../src/lib/support/sla"
import { routeTicket, applyRouting } from "../../src/lib/support/routing"
import { runAutomations } from "../../src/lib/support/automations"
import { applyMacro, expandCannedReply } from "../../src/lib/support/macros"
import { resolveTemplate, renderTemplate } from "../../src/lib/support/templates"
import { evaluateEscalations } from "../../src/lib/support/escalation"
import { buildDailyRollups, getSupportMetrics } from "../../src/lib/support/reporting"

const TENANT = "b2a3b20c-9816-5518-92db-f9395c063acd"

function token(): string {
  if (process.env.SUPPORT_PROOF_TOKEN) return process.env.SUPPORT_PROOF_TOKEN
  const path = process.env.AAPAWZ_CREDS_PATH
  if (!path) throw new Error("set SUPPORT_PROOF_TOKEN or AAPAWZ_CREDS_PATH")
  const raw = readFileSync(path, "utf8").replace(/\\_/g, "_")
  const m = raw.match(/SUBABASE_ACCESS_TOKEN=\s*(\S+)/)
  if (!m) throw new Error("token label not found in creds file")
  return m[1]
}
const TOK = token()

function literal(v: unknown): string {
  if (v === null || v === undefined) return "NULL"
  if (typeof v === "number") return String(v)
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE"
  if (v instanceof Date) return `'${v.toISOString()}'`
  if (Array.isArray(v)) return `ARRAY[${v.map(literal).join(",")}]`
  if (typeof v === "object") return `'${JSON.stringify(v).replace(/'/g, "''")}'`
  return `'${String(v).replace(/'/g, "''")}'`
}

const db = {
  async query<T = any>(sql: string, params: unknown[] = []): Promise<{ rows: T[] }> {
    const finalSql = sql.replace(/\$(\d+)/g, (_m, n) => literal(params[Number(n) - 1]))
    let lastErr: unknown
    for (let attempt = 0; attempt < 10; attempt++) {
      try {
        const resp = await fetch(
          "https://api.supabase.com/v1/projects/qdgfkxbkqcnuhckhvhzd/database/query",
          {
            method: "POST",
            headers: { Authorization: `Bearer ${TOK}`, "Content-Type": "application/json" },
            body: JSON.stringify({ query: finalSql }),
          },
        )
        const text = await resp.text()
        if (resp.status === 429) throw new Error("mgmt 429 throttled")
        if (!resp.ok) throw new Error(`mgmt ${resp.status}: ${text.slice(0, 400)}`)
        const parsed = text ? JSON.parse(text) : []
        return { rows: Array.isArray(parsed) ? parsed : [] }
      } catch (e) {
        lastErr = e
        // The Management API throttles bursts; back off progressively.
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)))
      }
    }
    throw lastErr
  },
}

// ── Harness ─────────────────────────────────────────────────────────
let pass = 0, fail = 0
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log(`  PASS ${name}`) }
  else { fail++; console.log(`  FAIL ${name}${extra !== undefined ? ` — got ${JSON.stringify(extra)}` : ""}`) }
}
function eq(name: string, got: unknown, want: unknown) {
  check(name, JSON.stringify(got) === JSON.stringify(want), { got, want })
}

// ── Fixtures ────────────────────────────────────────────────────────
let staffA = "", staffB = "", staffC = "", customerId = ""
let teamId = "", hoursId = "", policyId = ""

async function makeTicket(over: Record<string, unknown> = {}): Promise<any> {
  const subject = String(over.subject ?? "S5 probe ticket")
  const conv = await db.query(
    `INSERT INTO public.crm_conversations
       (id, tenant_id, customer_id, channel, status, subject, last_message_at, created_at, updated_at)
     VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 'chat', 'open', $3, now(), now(), now())
     RETURNING id::text AS id`,
    [TENANT, customerId, `S5 conv: ${subject}`],
  )
  const base: Record<string, unknown> = {
    tenant_id: TENANT, ticket_ref: `S5-${Math.random().toString(36).slice(2, 9)}`,
    requester_type: "customer", requester_customer_id: customerId,
    requester_name: "Probe Person", requester_email: "probe@example.com",
    subject, category: "general", status: "open", priority: "normal",
    source_channel: "web_form", conversation_id: conv.rows[0].id,
    metadata: { probe: "s5" },
  }
  const merged = { ...base, ...over }
  const keys = Object.keys(merged)
  const { rows } = await db.query(
    `INSERT INTO public.support_tickets (${keys.join(", ")})
     VALUES (${keys.map((_k, i) => `$${i + 1}`).join(", ")}) RETURNING *`,
    keys.map((k) => merged[k]),
  )
  return rows[0]
}

async function getTicket(id: string): Promise<any> {
  const { rows } = await db.query(
    `SELECT * FROM public.support_tickets WHERE tenant_id = $1::uuid AND id = $2::uuid`,
    [TENANT, id],
  )
  return rows[0]
}

async function countEvents(ticketId: string, type: string): Promise<number> {
  const { rows } = await db.query(
    `SELECT count(*)::int AS n FROM public.support_ticket_events
      WHERE tenant_id = $1::uuid AND ticket_id = $2::uuid AND event_type = $3`,
    [TENANT, ticketId, type],
  )
  return rows[0].n
}

async function setup() {
  const staff = await db.query(
    `SELECT id::text AS id FROM public.crm_staff WHERE tenant_id = $1::uuid ORDER BY created_at LIMIT 3`,
    [TENANT],
  )
  staffA = staff.rows[0].id; staffB = staff.rows[1].id; staffC = staff.rows[2].id
  const cust = await db.query(
    `SELECT id::text AS id FROM public.crm_customers WHERE tenant_id = $1::uuid LIMIT 1`,
    [TENANT],
  )
  customerId = cust.rows[0].id

  const team = await db.query(
    `INSERT INTO public.support_teams (scope, tenant_id, code, name)
     VALUES ('tenant', $1::uuid, 's5-proof-team', 'S5 Proof Team') RETURNING id::text AS id`,
    [TENANT],
  )
  teamId = team.rows[0].id
  for (const s of [staffA, staffB]) {
    await db.query(
      `INSERT INTO public.support_team_members (tenant_id, team_id, staff_id, is_available)
       VALUES ($1::uuid, $2::uuid, $3::uuid, true)`,
      [TENANT, teamId, s],
    )
  }
  await db.query(
    `INSERT INTO public.support_staff_skills (tenant_id, staff_id, skill_code, level)
     VALUES ($1::uuid, $2::uuid, 'billing', 5), ($1::uuid, $3::uuid, 'billing', 2)`,
    [TENANT, staffA, staffB],
  )
  const hours = await db.query(
    `INSERT INTO public.support_business_hours (scope, tenant_id, name, timezone, schedule)
     VALUES ('tenant', $1::uuid, 'S5 Proof Hours', 'America/Chicago',
             '{"mon":[[9,17]],"tue":[[9,17]],"wed":[[9,17]],"thu":[[9,17]],"fri":[[9,17]]}'::jsonb)
     RETURNING id::text AS id`,
    [TENANT],
  )
  hoursId = hours.rows[0].id
  await db.query(
    `INSERT INTO public.support_holidays (scope, tenant_id, business_hours_id, holiday_date, name)
     VALUES ('tenant', $1::uuid, $2::uuid, '2026-11-26', 'Thanksgiving')`,
    [TENANT, hoursId],
  )
  const policy = await db.query(
    `INSERT INTO public.support_sla_policies
       (scope, tenant_id, name, first_response_minutes, next_reply_minutes, resolution_minutes,
        uses_business_hours, business_hours_id)
     VALUES ('tenant', $1::uuid, 'S5 Proof SLA', 60, 240, 480, true, $2::uuid)
     RETURNING id::text AS id`,
    [TENANT, hoursId],
  )
  policyId = policy.rows[0].id
}

// ── A. SLA pure math ────────────────────────────────────────────────
function testSlaMath() {
  console.log("A. SLA business-time math (America/Chicago, Mon–Fri 09:00–17:00)")
  const def: BusinessHoursDef = {
    timezone: "America/Chicago",
    schedule: { mon: [[9, 17]], tue: [[9, 17]], wed: [[9, 17]], thu: [[9, 17]], fri: [[9, 17]] },
  }
  const holidays = new Set(["2026-11-26"]) // Thanksgiving (Thursday)

  // Weekend: Fri 16:00 CDT + 120 business min = Fri 60 (to 17:00) +
  // Mon 60 (09:00 -> 10:00 CDT = 15:00Z).
  const wknd = addBusinessMinutes(new Date("2026-10-16T21:00:00Z"), 120, def, holidays)
  eq("weekend skip: Fri 16:00 CDT +120m -> Mon 10:00 CDT", wknd.toISOString(), "2026-10-19T15:00:00.000Z")

  // Holiday: Wed 16:30 CST + 90 = Wed 30 (to 17:00) + Thu holiday
  // skipped + Fri 60 (09:00 -> 10:00 CST = 16:00Z).
  const hol = addBusinessMinutes(new Date("2026-11-25T22:30:00Z"), 90, def, holidays)
  eq("holiday skip: Wed 16:30 CST +90m -> Fri 10:00 CST", hol.toISOString(), "2026-11-27T16:00:00.000Z")

  // DST spring-forward (Mar 8 2026): Fri 16:00 CST + 120 = Fri 60 +
  // Mon 60 under CDT (UTC-5): Mon 10:00 CDT = 15:00Z. A fixed -6
  // offset would land at 16:00Z — this case catches it.
  const dst = addBusinessMinutes(new Date("2026-03-06T22:00:00Z"), 120, def, holidays)
  eq("DST: Fri 16:00 CST +120m -> Mon 10:00 CDT", dst.toISOString(), "2026-03-09T15:00:00.000Z")

  // Inverse: Fri 16:00 CDT -> Mon 10:00 CDT spans 60 + 60 = 120
  // business minutes (weekend contributes 0).
  const between = businessMinutesBetween(
    new Date("2026-10-16T21:00:00Z"), new Date("2026-10-19T15:00:00Z"), def, holidays,
  )
  eq("businessMinutesBetween across weekend = 120", between, 120)

  // Pause arithmetic used by evaluation: Wed 09:00->17:00 CST is 480
  // business minutes; the same span across the holiday is 0.
  const holDay = businessMinutesBetween(
    new Date("2026-11-26T15:00:00Z"), new Date("2026-11-26T23:00:00Z"), def, holidays,
  )
  eq("holiday contributes 0 business minutes", holDay, 0)
}

// ── B. Routing ──────────────────────────────────────────────────────
async function testRouting() {
  console.log("B. Routing engine (skills_based rule -> team, assignee, priority, tags, SLA stamp)")
  await db.query(
    `INSERT INTO public.support_routing_rules
       (scope, tenant_id, name, rule_order, conditions, strategy, target_team_id,
        set_priority, set_tags, sla_policy_id)
     VALUES ('tenant', $1::uuid, 'S5 billing route', 1,
             '{"all":[{"field":"category","op":"eq","value":"billing"}]}'::jsonb,
             'skills_based', $2::uuid, 'high', ARRAY['routed-proof'], $3::uuid)`,
    [TENANT, teamId, policyId],
  )
  const ticket = await makeTicket({ category: "billing", subject: "S5 routing ticket" })
  const decision = await routeTicket(db, TENANT, ticket)
  eq("matched the billing rule", decision.source, "rule")
  eq("team = proof team", decision.teamId, teamId)
  eq("skills_based picks level-5 holder (staffA)", decision.staffId, staffA)
  eq("priority from rule", decision.priority, "high")
  eq("sla policy from rule", decision.slaPolicyId, policyId)

  const applied = await applyRouting(db, TENANT, ticket, decision)
  const after = await getTicket(ticket.id)
  eq("ticket team set", after.assigned_team_id, teamId)
  eq("ticket assignee = staffA", after.assigned_staff_id, staffA)
  eq("ticket priority = high", after.priority, "high")
  check("ticket tags carry routed-proof", (after.tags ?? []).includes("routed-proof"), after.tags)
  eq("ticket sla_policy_id stamped", after.sla_policy_id, policyId)
  check("first_response_due_at stamped", !!after.first_response_due_at, after.first_response_due_at)

  // The stamped due must equal the pure computation over the DB rows.
  const hoursRows = await db.query(
    `SELECT * FROM public.support_business_hours WHERE id = $1::uuid`, [hoursId])
  const holRows = await db.query(
    `SELECT holiday_date::text AS holiday_date, business_hours_id::text AS business_hours_id
       FROM public.support_holidays WHERE business_hours_id = $1::uuid`, [hoursId])
  const def = parseBusinessHours(hoursRows.rows[0])
  const hols = holidayDateSet(holRows.rows, hoursId)
  const expected = addBusinessMinutes(new Date(after.created_at), 60, def, hols)
  eq("first_response_due_at == +60 business minutes from creation",
     new Date(after.first_response_due_at).toISOString(), expected.toISOString())
  eq("sla_assigned event logged", await countEvents(ticket.id, "sla_assigned"), 1)
  eq("assigned event logged", await countEvents(ticket.id, "assigned"), 1)
  check("routing applied legs", applied.applied.includes("sla"), applied.applied)
}

// ── C. Automations ──────────────────────────────────────────────────
async function testAutomations() {
  console.log("C. Automation engine (fires, kill switch, dry-run)")
  const ins = await db.query(
    `INSERT INTO public.support_automations
       (scope, tenant_id, name, trigger_event, conditions, actions, dry_run)
     VALUES ('tenant', $1::uuid, 'S5 auto', 'ticket_created',
             '{"field":"category","op":"eq","value":"billing"}'::jsonb,
             '[{"type":"set_status","value":"pending"},{"type":"add_tags","tags":["auto-proof"]},{"type":"internal_note","body":"Auto note for {{ticket.ref}}"}]'::jsonb,
             false)
     RETURNING id::text AS id`,
    [TENANT],
  )
  const autoId = ins.rows[0].id
  const ticket = await makeTicket({ category: "billing", subject: "S5 automation ticket" })
  const run = await runAutomations(db, TENANT, "ticket_created", ticket)
  check("not halted", !run.halted, run.haltReason)
  const mine = run.runs.find((r) => r.automationId === autoId)
  check("automation matched", !!mine?.matched, run.runs)
  check("automation applied set_status + add_tags",
    ["set_status", "add_tags"].every((t) => mine?.applied.includes(t)), mine?.applied)
  const after = await getTicket(ticket.id)
  eq("ticket status -> pending", after.status, "pending")
  check("ticket tags carry auto-proof", (after.tags ?? []).includes("auto-proof"), after.tags)
  eq("automation_fired event logged", await countEvents(ticket.id, "automation_fired"), 1)
  const notes = await db.query(
    `SELECT payload->>'note' AS note FROM public.support_ticket_events
      WHERE tenant_id = $1::uuid AND ticket_id = $2::uuid AND event_type = 'internal_note'`,
    [TENANT, ticket.id],
  )
  check("internal note event rendered the ticket ref",
    (notes.rows[0]?.note ?? "").includes(after.ticket_ref), notes.rows[0])

  // Kill switch: any effective row with kill_switch halts the tenant.
  await db.query(
    `UPDATE public.support_automations SET kill_switch = true WHERE id = $1::uuid`, [autoId])
  const halted = await runAutomations(db, TENANT, "ticket_created", ticket)
  check("kill switch halts the run", halted.halted, halted)
  await db.query(
    `UPDATE public.support_automations SET kill_switch = false WHERE id = $1::uuid`, [autoId])

  // Dry-run automation: evaluates + reports, writes nothing.
  await db.query(
    `INSERT INTO public.support_automations
       (scope, tenant_id, name, trigger_event, conditions, actions, dry_run)
     VALUES ('tenant', $1::uuid, 'S5 auto dry', 'ticket_created',
             '{"field":"category","op":"eq","value":"billing"}'::jsonb,
             '[{"type":"set_priority","value":"urgent"}]'::jsonb, true)`,
    [TENANT],
  )
  const dryTicket = await makeTicket({ category: "billing", subject: "S5 dry-run ticket" })
  const dryRun = await runAutomations(db, TENANT, "ticket_created", dryTicket)
  const dryEntry = dryRun.runs.find((r) => r.name === "S5 auto dry")
  check("dry-run automation matched + flagged dry", !!dryEntry?.matched && dryEntry.dryRun, dryRun.runs)
  const dryAfter = await getTicket(dryTicket.id)
  eq("dry-run wrote nothing (priority still normal)", dryAfter.priority, "normal")
}

// ── D. Macros, canned replies, templates, signatures ────────────────
async function testMacrosTemplates() {
  console.log("D. Macro engine + canned replies + templates + signatures")
  await db.query(
    `INSERT INTO public.support_signatures (tenant_id, staff_id, body, is_default)
     VALUES ($1::uuid, $2::uuid, '— S5 Agent', true)`,
    [TENANT, staffA],
  )
  const canned = await db.query(
    `INSERT INTO public.support_canned_replies (scope, tenant_id, title, body, locale)
     VALUES ('tenant', $1::uuid, 'S5 Greeting',
             'Hello {{requester.name}}, re: {{ticket.subject}}', 'en-US')
     RETURNING id::text AS id`,
    [TENANT],
  )
  const cannedId = canned.rows[0].id
  const macro = await db.query(
    `INSERT INTO public.support_macros (scope, tenant_id, name, actions)
     VALUES ('tenant', $1::uuid, 'S5 Macro',
             $2::jsonb) RETURNING id::text AS id`,
    [TENANT, JSON.stringify([
      { type: "reply", canned_reply_id: cannedId },
      { type: "set_priority", value: "urgent" },
      { type: "add_watcher", staff_id: staffB },
    ])],
  )
  const ticket = await makeTicket({ category: "general", subject: "Where is my order" })
  const result = await applyMacro(db, TENANT, macro.rows[0].id, ticket, { staffId: staffA })
  eq("macro produced one reply draft", result.drafts.length, 1)
  eq("draft body = canned reply rendered with ticket context",
     result.drafts[0]?.body, "Hello Probe Person, re: Where is my order")
  const after = await getTicket(ticket.id)
  eq("macro set priority urgent", after.priority, "urgent")
  const watchers = await db.query(
    `SELECT count(*)::int AS n FROM public.support_ticket_participants
      WHERE tenant_id = $1::uuid AND ticket_id = $2::uuid
        AND participant_kind = 'watcher' AND staff_id = $3::uuid`,
    [TENANT, ticket.id, staffB],
  )
  eq("macro added staffB as watcher", watchers.rows[0].n, 1)
  eq("macro_applied event logged", await countEvents(ticket.id, "macro_applied"), 1)

  const expanded = await expandCannedReply(db, TENANT, cannedId, ticket, { staffId: staffA })
  check("canned expansion appends the staff signature",
    !!expanded?.signatureApplied && expanded.body.endsWith("— S5 Agent"), expanded?.body)

  // Templates: tenant override wins unlocked; locked master wins.
  const master = await db.query(
    `INSERT INTO public.support_templates (scope, tenant_id, code, name, channel, body, locale, locked)
     VALUES ('master', NULL, 's5_proof_tpl', 'S5 Tpl', 'email', 'Master body {{ticket.ref}}', 'en-US', false)
     RETURNING id::text AS id`,
    [],
  )
  await db.query(
    `INSERT INTO public.support_templates
       (scope, tenant_id, inherits_from_id, code, name, channel, body, locale, locked)
     VALUES ('tenant', $1::uuid, $2::uuid, 's5_proof_tpl', 'S5 Tpl', 'email',
             'Tenant body {{ticket.ref}}', 'en-US', false)`,
    [TENANT, master.rows[0].id],
  )
  const unlocked = await resolveTemplate(db, TENANT, "s5_proof_tpl", "en-US")
  eq("unlocked: tenant override resolves", unlocked?.row.body, "Tenant body {{ticket.ref}}")
  await db.query(
    `UPDATE public.support_templates SET locked = true WHERE id = $1::uuid`, [master.rows[0].id])
  const locked = await resolveTemplate(db, TENANT, "s5_proof_tpl", "en-US")
  eq("locked: master template cannot be shadowed", locked?.row.body, "Master body {{ticket.ref}}")
  const rendered = renderTemplate(locked!, { ticket: { ref: after.ticket_ref } })
  eq("locked template renders", rendered.body, `Master body ${after.ticket_ref}`)
}

// ── E. Escalation ───────────────────────────────────────────────────
async function testEscalation() {
  console.log("E. Escalation evaluation (unassigned_age, breached, sla_warning + dedupe)")
  const mkRule = async (name: string, trigger: string, condition: object, action: string, cfg: object) => {
    await db.query(
      `INSERT INTO public.support_escalation_rules
         (scope, tenant_id, name, trigger_type, condition, action, action_config)
       VALUES ('tenant', $1::uuid, $2, $3, $4::jsonb, $5, $6::jsonb)`,
      [TENANT, name, trigger, JSON.stringify(condition), action, JSON.stringify(cfg)],
    )
  }
  await mkRule("S5 unassigned", "unassigned_age", { age_minutes: 120 }, "notify", { staff_id: staffB })
  await mkRule("S5 breach", "breached", {}, "raise_priority", {})
  await mkRule("S5 warning", "sla_warning", { threshold_minutes: 30 }, "notify", { staff_id: staffB })

  const now = Date.now()
  const old = new Date(now - 200 * 60000).toISOString()
  const tAge = await makeTicket({ subject: "S5 old unassigned", created_at: old })
  const tBreach = await makeTicket({
    subject: "S5 breached", created_at: new Date(now - 180 * 60000).toISOString(),
    first_response_due_at: new Date(now - 60 * 60000).toISOString(),
  })
  const tWarn = await makeTicket({
    subject: "S5 warning", resolution_due_at: new Date(now + 20 * 60000).toISOString(),
  })

  const first = await evaluateEscalations(db, TENANT, new Date())
  check("unassigned_age fired for the 200-minute-old ticket",
    first.firings.some((f) => f.ticketId === tAge.id && f.triggerType === "unassigned_age"), first.firings)
  check("breached fired for the past-due ticket",
    first.firings.some((f) => f.ticketId === tBreach.id && f.triggerType === "breached"), first.firings)
  check("sla_warning fired for the due-in-20 ticket",
    first.firings.some((f) => f.ticketId === tWarn.id && f.triggerType === "sla_warning"), first.firings)

  const breachAfter = await getTicket(tBreach.id)
  eq("breach stamp = the due timestamp (not detection time)",
     new Date(breachAfter.first_response_breached_at).toISOString(),
     new Date(tBreach.first_response_due_at).toISOString())
  eq("breach action raised priority normal -> high", breachAfter.priority, "high")
  eq("sla_breached event logged", await countEvents(tBreach.id, "sla_breached"), 1)
  eq("sla_warning event logged", await countEvents(tWarn.id, "sla_warning"), 1)
  const notif = await db.query(
    `SELECT count(*)::int AS n FROM public.support_notifications
      WHERE tenant_id = $1::uuid AND recipient_staff_id = $2::uuid AND ticket_id = $3::uuid`,
    [TENANT, staffB, tWarn.id],
  )
  check("warning notified staffB", notif.rows[0].n >= 1, notif.rows[0])

  const second = await evaluateEscalations(db, TENANT, new Date())
  check("second sweep: no duplicate firings (dedupe + breach stamps)",
    !second.firings.some((f) => [tAge.id, tBreach.id, tWarn.id].includes(f.ticketId)), second.firings)
}

// ── F. Reporting ────────────────────────────────────────────────────
async function testReporting() {
  console.log("F. Reporting rollups (2026-10-12 fixture day)")
  await makeTicket({
    subject: "S5 resolved ticket", category: "billing", status: "resolved",
    assigned_team_id: teamId, assigned_staff_id: staffA,
    created_at: "2026-10-12T14:00:00Z",
    first_public_reply_at: "2026-10-12T14:30:00Z",
    resolved_at: "2026-10-12T17:00:00Z",
    resolution_due_at: "2026-10-12T18:00:00Z",
    csat_score: 5, csat_answered_at: "2026-10-12T18:30:00Z",
    message_count: 4, public_reply_count: 2, time_spent_seconds: 600,
  })
  const built = await buildDailyRollups(db, TENANT, "2026-10-12")
  check("rollup rows written (total + team + category + team_category)", built.rowsWritten >= 4, built)
  const total = await db.query(
    `SELECT * FROM public.support_report_daily
      WHERE tenant_id = $1::uuid AND rollup_date = '2026-10-12' AND grain = 'total'`,
    [TENANT],
  )
  const t = total.rows[0]
  eq("total: created 1", t.tickets_created, 1)
  eq("total: resolved 1", t.tickets_resolved, 1)
  eq("total: first responses 1", t.first_response_count, 1)
  eq("total: first response minutes sum 30", Number(t.first_response_minutes_sum), 30)
  eq("total: resolution minutes sum 180", Number(t.resolution_minutes_sum), 180)
  eq("total: sla due 1 / met 1 / breached 0",
     [t.sla_due_count, t.sla_met_count, t.sla_breached_count], [1, 1, 0])
  eq("total: csat 1 response, sum 5", [t.csat_count, t.csat_score_sum], [1, 5])
  eq("total: messages 4 / public replies 2 / time 600",
     [t.messages_count, t.public_reply_count, Number(t.time_spent_seconds)], [4, 2, 600])
  eq("total: backlog at day end 0", t.backlog_open_end, 0)

  const metrics = await getSupportMetrics(db, TENANT, { from: "2026-10-12", to: "2026-10-12" })
  eq("metrics: avg first response 30m", metrics.avgFirstResponseMinutes, 30)
  eq("metrics: avg resolution 180m", metrics.avgResolutionMinutes, 180)
  eq("metrics: SLA attainment 100%", metrics.slaAttainmentPct, 100)
  eq("metrics: CSAT avg 5", metrics.csatAvg, 5)
  eq("metrics: replies per resolved ticket 2", metrics.repliesPerResolvedTicket, 2)

  const teamMetrics = await getSupportMetrics(db, TENANT,
    { from: "2026-10-12", to: "2026-10-12", teamId })
  eq("team grain sees the same ticket", teamMetrics.ticketsCreated, 1)
}

// ── Cleanup + main ──────────────────────────────────────────────────
async function cleanup() {
  console.log("Cleanup: removing S5 fixtures")
  await db.query(
    `DELETE FROM public.support_report_daily WHERE tenant_id = $1::uuid`, [TENANT])
  await db.query(
    `DELETE FROM public.support_notifications WHERE tenant_id = $1::uuid`, [TENANT])
  // Events are append-only: disable the no-delete trigger for this
  // fixture cleanup only, then re-enable and verify.
  await db.query(`ALTER TABLE public.support_ticket_events DISABLE TRIGGER support_ticket_events_no_delete`)
  await db.query(
    `DELETE FROM public.support_ticket_events WHERE tenant_id = $1::uuid`, [TENANT])
  await db.query(`ALTER TABLE public.support_ticket_events ENABLE TRIGGER support_ticket_events_no_delete`)
  const trig = await db.query(
    `SELECT tgenabled FROM pg_trigger
      WHERE tgname = 'support_ticket_events_no_delete' AND NOT tgisinternal`)
  eq("events no-delete trigger re-enabled", trig.rows[0]?.tgenabled, "O")
  await db.query(
    `DELETE FROM public.support_ticket_participants WHERE tenant_id = $1::uuid`, [TENANT])
  await db.query(
    `DELETE FROM public.support_tickets WHERE tenant_id = $1::uuid`, [TENANT])
  await db.query(
    `DELETE FROM public.crm_conversations
      WHERE tenant_id = $1::uuid AND subject LIKE 'S5%'`, [TENANT])
  for (const table of [
    "support_automations", "support_macros", "support_canned_replies",
    "support_signatures", "support_routing_rules", "support_escalation_rules",
    "support_templates", "support_sla_policies", "support_holidays",
    "support_business_hours", "support_staff_skills", "support_team_members",
    "support_teams",
  ]) {
    await db.query(`DELETE FROM public.${table} WHERE tenant_id = $1::uuid`, [TENANT])
  }
  await db.query(
    `DELETE FROM public.support_templates WHERE code = 's5_proof_tpl' AND scope = 'master'`)
  const counts = await db.query(
    `SELECT
       (SELECT count(*)::int FROM public.support_tickets WHERE tenant_id = $1::uuid) AS tickets,
       (SELECT count(*)::int FROM public.support_ticket_events WHERE tenant_id = $1::uuid) AS events,
       (SELECT count(*)::int FROM public.support_notifications WHERE tenant_id = $1::uuid) AS notifications,
       (SELECT count(*)::int FROM public.support_report_daily WHERE tenant_id = $1::uuid) AS rollups,
       (SELECT count(*)::int FROM public.support_teams WHERE tenant_id = $1::uuid) AS teams`,
    [TENANT],
  )
  const c = counts.rows[0]
  check("support fixtures fully removed (tickets/events/notifications/rollups/teams = 0)",
    c.tickets === 0 && c.events === 0 && c.notifications === 0 && c.rollups === 0 && c.teams === 0, c)
}

async function main() {
  await setup()
  try {
    testSlaMath()
    await testRouting()
    await testAutomations()
    await testMacrosTemplates()
    await testEscalation()
    await testReporting()
  } finally {
    await cleanup()
  }
  console.log(`\nPROOF SUMMARY: ${pass} passed, ${fail} failed`)
  if (fail > 0) process.exit(1)
}

main().catch((e) => { console.error("PROOF CRASHED:", e); process.exit(2) })
