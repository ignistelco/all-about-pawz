// ============================================================================
// Support Desk REWIRE — end-to-end proof against the LIVE database.
// ----------------------------------------------------------------------------
// Exercises the rewire exactly as production runs it, through the same
// library functions the routes call (createTicket / getOrCreateCustomer-
// Ticket / appendTicketMessage from tickets.ts — the intake seam every
// door shares), with the step-5 engines live behind them:
//
//   P0  baselines (support-table snapshot, CRM/journal baselines)
//   P1  probe config seed (business hours, SLA policy, team, skills,
//       routing rules, automations incl. a dry-run one, macro, canned
//       reply, templates incl. a LOCKED master + tenant shadow attempt,
//       signature, escalation rule)
//   P2  intake paths — customer / employee / seller / DMCA / webhook —
//       each asserting routing assignment + SLA due stamps + events
//   P3  message_received hook direction gate (inbound fires, outbound
//       does not) + automation dry-run purity + unassigned-draft rule
//   P4  macro + canned + template composer proofs (drafts, never sends;
//       locked master template unshadowable)
//   P5  §16 requester exposure — internal note invisible to the customer
//       read (the route's verbatim query) and to listTicketMessages
//   P6  escalation sweep over probe fixtures (fire + dedupe on re-run)
//   P7  kill switch — ticket_created automations halt, routing intact
//   P8  reporting rollups from the probe day
//   P9  cleanup + baseline re-verification (SUP- counter movement is
//       disclosed, not restored — refs are unique-not-gapless by design)
//
// Run:  bun scripts/support-rewire/proof.ts
// Auth: SUPPORT_STEP6_TOKEN env, else the token in AAPAWZ_CREDS_PATH
//       (same convention as the step-6 suite).
// ============================================================================

import { readFileSync } from "node:fs"
import {
  createTicket, getOrCreateCustomerTicket, appendTicketMessage, listTicketMessages,
} from "../../src/lib/support/tickets"
import { getRawTicketRow } from "../../src/lib/support/intake"
import { computeDueDates, parseBusinessHours, type SlaPolicyRow } from "../../src/lib/support/sla"
import { applyMacro, expandCannedReply } from "../../src/lib/support/macros"
import { resolveTemplate, renderTemplate, buildRenderContext } from "../../src/lib/support/templates"
import { evaluateEscalations } from "../../src/lib/support/escalation"
import { buildDailyRollups, getSupportMetrics } from "../../src/lib/support/reporting"
import type { SupportDb } from "../../src/lib/support/engine-shared"

// ── Management-API db shim (same pattern as the step-6 suite) ───────
function loadToken(): string {
  if (process.env.SUPPORT_STEP6_TOKEN) return process.env.SUPPORT_STEP6_TOKEN
  const path =
    process.env.AAPAWZ_CREDS_PATH ??
    `${process.env.HOME}/workspace/user/files/AAPAWZ_CREDS.md`
  const raw = readFileSync(path, "utf8").replace(/\\_/g, "_")
  const m = raw.match(/SU[PB]ABASE_ACCESS_TOKEN=\s*(\S+)/)
  if (!m) throw new Error("SUPABASE_ACCESS_TOKEN not found in creds file")
  return m[1]
}
const PROJECT_REF = "qdgfkxbkqcnuhckhvhzd"
const MGMT_URL = `https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`
const TOKEN = loadToken()

function literal(v: unknown): string {
  if (v === null || v === undefined) return "NULL"
  if (typeof v === "number") return String(v)
  if (typeof v === "boolean") return v ? "true" : "false"
  if (v instanceof Date) return `'${v.toISOString()}'`
  // Arrays bind natively under pg; the shim must render an ARRAY[...]
  // literal (the SQL carries the element cast, e.g. ANY($2::uuid[])).
  if (Array.isArray(v)) return `ARRAY[${v.map((x) => literal(x)).join(",")}]`
  return `'${String(v).replace(/'/g, "''")}'`
}

async function rawQuery(sql: string): Promise<Record<string, unknown>[]> {
  let lastErr: unknown = null
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      const res = await fetch(MGMT_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({ query: sql }),
      })
      const text = await res.text()
      // A 400 is a SQL error — deterministic; retrying only burns minutes.
      // Throw at once so the failing query surfaces immediately.
      if (res.status === 400) throw new Error(`Mgmt API 400: ${text.slice(0, 600)}`)
      if (!res.ok) throw new Error(`Mgmt API ${res.status}: ${text.slice(0, 600)}`)
      if (!text.trim()) return []
      const parsed = JSON.parse(text)
      return Array.isArray(parsed) ? parsed : []
    } catch (e) {
      lastErr = e
      if (e instanceof Error && e.message.startsWith("Mgmt API 400")) throw e
      // The Management API throttles in windows (429); ride them out.
      await new Promise((r) => setTimeout(r, Math.min(2500 * (attempt + 1), 15000)))
    }
  }
  throw lastErr
}

const db: SupportDb = {
  async query(sql: string, params: unknown[] = []) {
    const rendered = sql.replace(/\$(\d+)/g, (_m, n) =>
      literal(params[Number(n) - 1]),
    )
    return { rows: await rawQuery(rendered) } as unknown as Promise<never>
  },
}
const q = async (sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> =>
  (await db.query(sql, params)).rows as Record<string, unknown>[]

// ── Harness ──────────────────────────────────────────────────────────
let pass = 0
let fail = 0
const failures: string[] = []
function check(name: string, cond: boolean, detail = "") {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; failures.push(name); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`) }
}
function section(title: string) { console.log(`\n══ ${title}`) }

// ── Fixtures ─────────────────────────────────────────────────────────
const TENANT = "b2a3b20c-9816-5518-92db-f9395c063acd" // master — All About Pawz
const STAFF_HI = "6c0e8316-7a4c-46ee-af9b-9ad9c4d525c4" // Brea Stewart
const STAFF_LO = "aeef5556-7aaa-4ee6-b62d-74686ceaa95c" // E2E Staff Pass
const CUSTOMER_A = "9c26f182-c4b1-4c7e-92e9-5252f747c54c" // a master crm_customers row
const U = (s: string) => `a9000000-0000-4000-8000-${s}`
const BH = U("00000000b001"), POLICY = U("00000000b002"), TEAM = U("00000000b003")
const RULE1 = U("00000000b011"), RULE2 = U("00000000b012"), RULE3 = U("00000000b013"), RULE4 = U("00000000b014")
const AUTO_TAG = U("00000000b021"), AUTO_MSG = U("00000000b022"), AUTO_DRY = U("00000000b023"), AUTO_KILL = U("00000000b024")
const MACRO = U("00000000b031"), CANNED = U("00000000b032"), ESC_RULE = U("00000000b041")
const ESC_TICKET = U("00000000e001"), ESC_CONV = U("00000000e002")

const probeTickets: string[] = []
const probeConvs: string[] = []

async function baselines(): Promise<Record<string, number>> {
  const [r] = await rawQuery(`
    SELECT (SELECT count(*)::int FROM public.crm_customers) AS customers,
           (SELECT count(*)::int FROM public.crm_messages) AS messages,
           (SELECT count(*)::int FROM public.acct_journal_entries) AS journal_entries,
           (SELECT COALESCE(sum(debit),0)::float FROM public.acct_journal_lines) AS journal_dr,
           (SELECT last_ref::int FROM public.support_ticket_counters WHERE tenant_id = '${TENANT}') AS sup_ref`)
  return {
    customers: Number(r.customers), messages: Number(r.messages),
    journalEntries: Number(r.journal_entries), journalDr: Number(r.journal_dr),
    supRef: Number(r.sup_ref),
  }
}

async function supportSnapshot(): Promise<Map<string, number>> {
  const tables = (await rawQuery(`
    SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r'
      AND (relname LIKE 'support\\_%' OR relname LIKE 'dmca\\_%') ORDER BY 1`)).map((r) => String(r.relname))
  const union = tables.map((t) => `SELECT '${t}' AS tbl, count(*)::int AS n FROM public.${t}`).join(" UNION ALL ")
  const rows = await rawQuery(union)
  return new Map(rows.map((r) => [String(r.tbl), Number(r.n)]))
}

async function eventsOf(ticketId: string): Promise<{ event_type: string; detail: any }[]> {
  return (await q(
    `SELECT event_type, detail FROM public.support_ticket_events WHERE ticket_id = $1::uuid ORDER BY created_at ASC`,
    [ticketId],
  )) as any[]
}

// ── Main ─────────────────────────────────────────────────────────────
const base0 = await baselines()
const snap0 = await supportSnapshot()
console.log(`baselines: customers=${base0.customers} messages=${base0.messages} journal=${base0.journalEntries}@${base0.journalDr} SUP last_ref=${base0.supRef}`)

// Fixture sanity — the staff/customer rows the suite also pins.
const fx = await q(
  `SELECT (SELECT count(*)::int FROM public.crm_staff WHERE id IN ($1::uuid, $2::uuid)) AS staff,
          (SELECT count(*)::int FROM public.crm_customers WHERE id = $3::uuid) AS cust,
          (SELECT id::text AS id FROM public.sellers LIMIT 1) AS seller`,
  [STAFF_HI, STAFF_LO, CUSTOMER_A],
)
check("P0 fixtures present (2 staff, 1 customer)", Number(fx[0].staff) === 2 && Number(fx[0].cust) === 1)
const SELLER_A = String((fx[0] as any).seller ?? "")
check("P0 a sellers row exists for the seller path", SELLER_A.length === 36)
const custRow = await q(`SELECT first_name, last_name, email FROM public.crm_customers WHERE id = $1::uuid`, [CUSTOMER_A])
const custName = [custRow[0]?.first_name, custRow[0]?.last_name].filter(Boolean).join(" ") || "RW Probe Customer"
const custEmail = String(custRow[0]?.email ?? "rw-probe@example.com")

// ── P1: probe config ─────────────────────────────────────────────────
section("P1 — probe config seed")
const schedule = { mon: [[0, 24]], tue: [[0, 24]], wed: [[0, 24]], thu: [[0, 24]], fri: [[0, 24]], sat: [[0, 24]], sun: [[0, 24]] }
await q(`INSERT INTO public.support_business_hours (id, scope, tenant_id, name, timezone, schedule, is_active)
         VALUES ($1::uuid, 'tenant', $2::uuid, 'RW-PROBE hours', 'UTC', $3::jsonb, true)`,
  [BH, TENANT, JSON.stringify(schedule)])
await q(`INSERT INTO public.support_sla_policies (id, scope, tenant_id, name, first_response_minutes, next_reply_minutes, resolution_minutes, uses_business_hours, business_hours_id, is_active)
         VALUES ($1::uuid, 'tenant', $2::uuid, 'RW-PROBE SLA', 60, 240, 480, true, $3::uuid, true)`,
  [POLICY, TENANT, BH])
await q(`INSERT INTO public.support_teams (id, scope, tenant_id, code, name, is_active)
         VALUES ($1::uuid, 'tenant', $2::uuid, 'rw-probe', 'RW Probe Team', true)`, [TEAM, TENANT])
await q(`INSERT INTO public.support_team_members (tenant_id, team_id, staff_id, role, is_available) VALUES
           ($1::uuid, $2::uuid, $3::uuid, 'member', true), ($1::uuid, $2::uuid, $4::uuid, 'member', true)`,
  [TENANT, TEAM, STAFF_HI, STAFF_LO])
await q(`INSERT INTO public.support_staff_skills (tenant_id, staff_id, skill_code, level) VALUES
           ($1::uuid, $2::uuid, 'general', 3), ($1::uuid, $3::uuid, 'general', 1)`,
  [TENANT, STAFF_HI, STAFF_LO])
const rule = async (id: string, order: number, category: string, strategy: string, tags: string[] = []) => {
  await q(`INSERT INTO public.support_routing_rules
             (id, scope, tenant_id, name, rule_order, conditions, strategy, target_team_id, sla_policy_id, set_tags, is_active)
           VALUES ($1::uuid, 'tenant', $2::uuid, $3, $4, $5::jsonb, $6, $7::uuid, $8::uuid, $9::text[], true)`,
    [id, TENANT, `RW-PROBE route ${category}`, order,
     JSON.stringify({ field: "category", op: "eq", value: category }), strategy, TEAM, POLICY,
     tags])
}
await rule(RULE1, 1, "general", "skills_based", ["rw-probe"])
await rule(RULE2, 2, "seller_support", "least_loaded")
await rule(RULE3, 3, "dmca", "manual")
await rule(RULE4, 4, "payments", "manual")
await q(`INSERT INTO public.support_automations
           (id, scope, tenant_id, name, trigger_event, conditions, actions, dry_run, kill_switch, is_active)
         VALUES ($1::uuid, 'tenant', $2::uuid, 'RW-PROBE auto tag', 'ticket_created', '{}'::jsonb,
                 $3::jsonb, false, false, true)`,
  [AUTO_TAG, TENANT, JSON.stringify([
    { type: "add_tags", tags: ["rw-auto"] },
    { type: "reply", body: "RW-PROBE auto draft for {{ticket.ref}}" },
  ])])
await q(`INSERT INTO public.support_automations
           (id, scope, tenant_id, name, trigger_event, conditions, actions, dry_run, kill_switch, is_active)
         VALUES ($1::uuid, 'tenant', $2::uuid, 'RW-PROBE msg hook', 'message_received', '{}'::jsonb,
                 $3::jsonb, false, false, true)`,
  [AUTO_MSG, TENANT, JSON.stringify([{ type: "add_tags", tags: ["rw-msg"] }])])
await q(`INSERT INTO public.support_automations
           (id, scope, tenant_id, name, trigger_event, conditions, actions, dry_run, kill_switch, is_active)
         VALUES ($1::uuid, 'tenant', $2::uuid, 'RW-PROBE dry', 'ticket_created',
                 $3::jsonb, $4::jsonb, true, false, true)`,
  [AUTO_DRY, TENANT,
   JSON.stringify({ field: "category", op: "eq", value: "technical" }),
   JSON.stringify([{ type: "set_priority", value: "urgent" }])])
await q(`INSERT INTO public.support_canned_replies (id, scope, tenant_id, title, body, locale, is_active)
         VALUES ($1::uuid, 'tenant', $2::uuid, 'RW-PROBE canned',
                 'RW-PROBE canned body for {{requester.name}} on {{ticket.ref}}', 'en-US', true)`,
  [CANNED, TENANT])
await q(`INSERT INTO public.support_macros (id, scope, tenant_id, name, description, actions, is_active)
         VALUES ($1::uuid, 'tenant', $2::uuid, 'RW-PROBE macro', 'proof macro',
                 $3::jsonb, true)`,
  [MACRO, TENANT, JSON.stringify([
    { type: "reply", canned_reply_id: CANNED },
    { type: "set_priority", value: "high" },
  ])])
await q(`INSERT INTO public.support_templates (scope, tenant_id, code, name, channel, subject, body, locale, locked, is_active)
         VALUES ('master', NULL, 'rw_probe_template', 'RW Probe Template', 'email',
                 'Re: {{ticket.subject}}', 'RW-PROBE MASTER template body {{ticket.ref}}', 'en-US', true, true),
                ('tenant', $1::uuid, 'rw_probe_template', 'RW Probe Shadow', 'email',
                 'Re: shadow', 'RW-PROBE TENANT SHADOW body', 'en-US', false, true)`,
  [TENANT])
await q(`INSERT INTO public.support_signatures (tenant_id, staff_id, body, is_default)
         VALUES ($1::uuid, $2::uuid, '— RW Probe Signature', true)`, [TENANT, STAFF_HI])
await q(`INSERT INTO public.support_escalation_rules
           (id, scope, tenant_id, name, trigger_type, condition, action, action_config, is_active)
         VALUES ($1::uuid, 'tenant', $2::uuid, 'RW-PROBE unassigned age', 'unassigned_age',
                 '{"age_minutes": 5}'::jsonb, 'raise_priority', '{"steps": 1}'::jsonb, true)`,
  [ESC_RULE, TENANT])
check("P1 config seeded", true)

// ── P2: intake paths ─────────────────────────────────────────────────
section("P2 — intake paths run routing + SLA at creation")
const policyRows = await q(`SELECT * FROM public.support_sla_policies WHERE id = $1::uuid`, [POLICY])
const policy = policyRows[0] as unknown as SlaPolicyRow
const bhDef = parseBusinessHours({ id: BH, timezone: "UTC", schedule } as any)

async function assertRouted(label: string, ticketId: string, expectAssignee: string | null) {
  const row = await getRawTicketRow(db, TENANT, ticketId)
  check(`${label}: team assigned by routing`, row?.assigned_team_id === TEAM, `team=${row?.assigned_team_id}`)
  check(`${label}: assignee`, row?.assigned_staff_id === expectAssignee,
    `expected ${expectAssignee}, got ${row?.assigned_staff_id}`)
  check(`${label}: SLA policy stamped`, row?.sla_policy_id === POLICY)
  const dues = computeDueDates(policy, new Date(String(row?.created_at)), bhDef, new Set())
  const sameInstant = (a: unknown, b: string | null) =>
    a != null && b != null && new Date(String(a)).getTime() === new Date(b).getTime()
  check(`${label}: first-response due = created+60 business min`,
    sameInstant(row?.first_response_due_at, dues.firstResponseDueAt),
    `row=${row?.first_response_due_at} expected=${dues.firstResponseDueAt}`)
  check(`${label}: resolution due = created+480 business min`,
    sameInstant(row?.resolution_due_at, dues.resolutionDueAt),
    `row=${row?.resolution_due_at} expected=${dues.resolutionDueAt}`)
  const evts = await eventsOf(ticketId)
  const types = evts.map((e) => e.event_type)
  check(`${label}: sla_assigned event`, types.includes("sla_assigned"))
  return row
}

// Customer path — the exact calls /api/customer/messages POST makes.
const { ticket: custTicket, created: custCreated } = await getOrCreateCustomerTicket(
  db, TENANT, { id: CUSTOMER_A, name: custName, email: custEmail }, "RW-PROBE customer subject line",
)
probeTickets.push(custTicket.id); probeConvs.push(custTicket.conversationId)
check("customer: ticket created via getOrCreateCustomerTicket", custCreated === true)
const custTicketRow = await assertRouted("customer", custTicket.id, STAFF_HI)
check("customer: skills_based picked the higher-skilled member (level 3 over 1)",
  custTicketRow?.assigned_staff_id === STAFF_HI)
check("customer: routing tag applied", (custTicketRow?.tags ?? []).includes("rw-probe"))
check("customer: ticket_created automation tag applied", (custTicketRow?.tags ?? []).includes("rw-auto"))
const custDrafts = await q(`SELECT body FROM public.support_drafts WHERE ticket_id = $1::uuid`, [custTicket.id])
check("customer: automation reply draft persisted to support_drafts under the assignee",
  custDrafts.length === 1 && String(custDrafts[0].body).includes("RW-PROBE auto draft for"),
  `drafts=${custDrafts.length}`)

// Employee path — createTicket exactly as /api/employee/support POST.
const empTicket = await createTicket(db, TENANT, {
  requesterType: "employee", requesterStaffId: STAFF_LO,
  requesterName: "E2E Staff Pass", requesterEmail: "e2e-staff@example.org",
  subject: "RW-PROBE employee ticket", category: "general", priority: "normal",
  metadata: { source: "employee_support" },
})
probeTickets.push(empTicket.id); probeConvs.push(empTicket.conversationId)
await appendTicketMessage(db, TENANT, empTicket, {
  customerId: null, channel: "chat", direction: "inbound", status: "received",
  fromAddress: "e2e-staff@example.org", body: "RW-PROBE employee body",
  metadata: { source: "employee_support" },
})
await assertRouted("employee", empTicket.id, STAFF_HI)

// Seller path — createTicket exactly as /api/seller/support POST.
const selTicket = await createTicket(db, TENANT, {
  requesterType: "seller", requesterSellerId: SELLER_A,
  requesterName: "RW Probe Seller", requesterEmail: "seller-probe@example.com",
  subject: "RW-PROBE seller ticket", category: "seller_support", priority: "normal",
  metadata: { source: "seller_support" },
})
probeTickets.push(selTicket.id); probeConvs.push(selTicket.conversationId)
await appendTicketMessage(db, TENANT, selTicket, {
  customerId: null, channel: "chat", direction: "inbound", status: "received",
  fromAddress: "seller-probe@example.com", body: "RW-PROBE seller body",
  metadata: { source: "seller_support" },
})
// least_loaded: STAFF_HI already holds the customer + employee tickets.
await assertRouted("seller", selTicket.id, STAFF_LO)

// DMCA path — createTicket + dmca_details exactly as /api/support/dmca.
const dmcaTicket = await createTicket(db, TENANT, {
  requesterType: "external", requesterName: "RW Probe Rights Holder",
  requesterEmail: "rights-probe@example.com",
  subject: "DMCA notice — RW probe work", category: "dmca", priority: "high",
  channel: "other", metadata: { source: "dmca_form" },
})
probeTickets.push(dmcaTicket.id); probeConvs.push(dmcaTicket.conversationId)
await appendTicketMessage(db, TENANT, dmcaTicket, {
  customerId: null, channel: "other", direction: "inbound", status: "received",
  fromAddress: "rights-probe@example.com", body: "RW-PROBE DMCA notice body",
  metadata: { source: "dmca_form" },
})
await q(`INSERT INTO public.dmca_details
           (tenant_id, ticket_id, notice_kind, received_via, complainant_name, complainant_email,
            signature_text, signed_at, copyrighted_work_description, infringing_urls,
            good_faith_attested, perjury_attested, elements_complete, missing_elements,
            workflow_status, acknowledged_at)
         VALUES ($1, $2::uuid, 'takedown', 'form', 'RW Probe Rights Holder', 'rights-probe@example.com',
                 'RW Probe', now(), 'RW probe work', '[]'::jsonb, true, true, true, '[]'::jsonb,
                 'under_review', now())`,
  [TENANT, dmcaTicket.id])
// Engine contract (routing.ts pickTeamMember): a rule WITH a target team
// picks a member for every strategy — 'manual' included, which lands on
// the least-loaded eligible member. At this point STAFF_HI holds 2 open
// tickets and STAFF_LO holds 1, so the DMCA ticket goes to STAFF_LO.
const dmcaRow = await assertRouted("dmca", dmcaTicket.id, STAFF_LO)
check("dmca: intake priority preserved (high, rule sets none)", dmcaRow?.priority === "high")

// Webhook path — the createTicket call fileDisputeTicket builds.
const whTicket = await createTicket(db, TENANT, {
  requesterType: "external", requesterName: null, requesterEmail: null,
  subject: "Chargeback / dispute dp_rwprobe", category: "payments", priority: "urgent",
  channel: "other",
  metadata: { source: "webhook", event: "charge.dispute.created", stripe_dispute_id: "dp_rwprobe" },
})
probeTickets.push(whTicket.id); probeConvs.push(whTicket.conversationId)
await appendTicketMessage(db, TENANT, whTicket, {
  customerId: null, channel: "other", direction: "inbound", status: "received",
  body: "RW-PROBE dispute body", metadata: { source: "webhook", event: "charge.dispute.created" },
})
// Manual + team again: loads are now tied 2-2, and pickTeamMember's
// tie-break is staff_id order — STAFF_HI ('6c0e…') precedes STAFF_LO.
await assertRouted("webhook", whTicket.id, STAFF_HI)

// ── P3: automation hooks — direction gate, dry-run, unassigned drafts ─
section("P3 — automation trigger hooks")
const firedBefore = (await eventsOf(custTicket.id)).filter((e) => e.event_type === "automation_fired").length
await appendTicketMessage(db, TENANT, custTicket, {
  customerId: CUSTOMER_A, channel: "chat", direction: "inbound", status: "received",
  fromAddress: custEmail, body: "RW-PROBE customer follow-up",
  metadata: { source: "customer_support" },
})
const afterInbound = await getRawTicketRow(db, TENANT, custTicket.id)
check("message_received: inbound message ran the hook (rw-msg tag)",
  (afterInbound?.tags ?? []).includes("rw-msg"))
const firedAfterInbound = (await eventsOf(custTicket.id)).filter((e) => e.event_type === "automation_fired").length
check("message_received: automation_fired count grew on inbound", firedAfterInbound > firedBefore,
  `${firedBefore} -> ${firedAfterInbound}`)
await appendTicketMessage(db, TENANT, custTicket, {
  customerId: CUSTOMER_A, channel: "chat", direction: "outbound", status: "sent",
  fromAddress: "brea@aapawz.com", body: "RW-PROBE public reply",
  metadata: { source: "support_desk" },
})
const firedAfterOutbound = (await eventsOf(custTicket.id)).filter((e) => e.event_type === "automation_fired").length
check("message_received: outbound staff reply does NOT fire the hook",
  firedAfterOutbound === firedAfterInbound, `${firedAfterInbound} -> ${firedAfterOutbound}`)

// Dry-run purity + the unassigned-draft rule ride on a technical ticket.
const techTicket = await createTicket(db, TENANT, {
  requesterType: "customer", requesterCustomerId: CUSTOMER_A,
  requesterName: custName, requesterEmail: custEmail,
  subject: "RW-PROBE technical ticket", category: "technical", priority: "normal",
  metadata: { source: "rw_probe" },
})
probeTickets.push(techTicket.id); probeConvs.push(techTicket.conversationId)
const techRow = await getRawTicketRow(db, TENANT, techTicket.id)
check("dry-run: priority untouched by the dry automation (still normal)",
  techRow?.priority === "normal", `priority=${techRow?.priority}`)
const techEvents = await eventsOf(techTicket.id)
const dryFiring = techEvents.find((e) => e.event_type === "automation_fired" && e.detail?.dry_run === true)
check("dry-run: the dry firing is logged as dry_run", !!dryFiring)
check("dry-run: no routing rule matched technical (unassigned, no SLA)",
  techRow?.assigned_staff_id === null && techRow?.sla_policy_id === null)
check("unassigned drafts: real automation fired (rw-auto tag) but no draft persisted without an assignee",
  (techRow?.tags ?? []).includes("rw-auto"))
const techDrafts = await q(`SELECT count(*)::int AS n FROM public.support_drafts WHERE ticket_id = $1::uuid`, [techTicket.id])
check("unassigned drafts: support_drafts holds none for the unassigned ticket", Number(techDrafts[0].n) === 0)

// ── P4: composer engines — macros / canned / templates draft, never send ─
section("P4 — composer: macros, canned replies, templates")
const custRaw = await getRawTicketRow(db, TENANT, custTicket.id)
const macroResult = await applyMacro(db, TENANT, MACRO, custRaw!, { staffId: STAFF_HI })
check("macro: resolves and names itself", macroResult.macro.name === "RW-PROBE macro")
check("macro: reply action produced exactly one draft", macroResult.drafts.length === 1,
  `drafts=${macroResult.drafts.length}`)
check("macro: draft is the canned body rendered against the ticket",
  macroResult.drafts[0]?.body.includes("RW-PROBE canned body for") &&
  macroResult.drafts[0]?.body.includes(custTicket.ticketRef),
  macroResult.drafts[0]?.body)
const afterMacro = await getRawTicketRow(db, TENANT, custTicket.id)
check("macro: field action applied (priority -> high)", afterMacro?.priority === "high",
  `priority=${afterMacro?.priority}`)
const macroEvents = (await eventsOf(custTicket.id)).map((e) => e.event_type)
check("macro: macro_applied event logged", macroEvents.includes("macro_applied"))
const msgsAfterMacro = await q(
  `SELECT count(*)::int AS n FROM public.crm_messages WHERE conversation_id = $1::uuid AND body LIKE 'RW-PROBE canned body%'`,
  [custTicket.conversationId])
check("macro: the draft was NEVER sent (no canned body in the conversation)",
  Number(msgsAfterMacro[0].n) === 0)

const canned = await expandCannedReply(db, TENANT, CANNED, custRaw!, { staffId: STAFF_HI })
check("canned: expands with the acting staffer's signature appended",
  !!canned && canned.signatureApplied && canned.body.includes("— RW Probe Signature"))

const resolved = await resolveTemplate(db, TENANT, "rw_probe_template", "en-US")
check("template: LOCKED master wins over the tenant shadow row",
  !!resolved && resolved.resolvedScope === "master" && resolved.locked === true,
  `scope=${resolved?.resolvedScope} locked=${resolved?.locked}`)
const rendered = resolved ? renderTemplate(resolved, buildRenderContext(custRaw!)) : null
check("template: renders against the ticket (master body, ref substituted)",
  !!rendered && rendered.body.includes("RW-PROBE MASTER template body") &&
  rendered.body.includes(custTicket.ticketRef) && !rendered.body.includes("SHADOW"),
  rendered?.body)

// ── P5: §16 requester exposure ────────────────────────────────────────
section("P5 — §16: the customer never sees internal notes or events")
await appendTicketMessage(db, TENANT, custTicket, {
  customerId: null, channel: "chat", direction: "outbound", status: "sent",
  fromAddress: "brea@aapawz.com", body: "RW-PROBE INTERNAL NOTE SECRET",
  createdBy: STAFF_HI, metadata: { source: "support_desk", internal_note: true },
})
// The customer route's read, verbatim (tenant + session customer + the
// internal_note exclusion the rewire added).
const custView = await q(
  `SELECT body FROM public.crm_messages
    WHERE tenant_id = $1 AND customer_id = $2::uuid
      AND NOT (metadata @> '{"internal_note":true}'::jsonb)
    ORDER BY COALESCE(sent_at, created_at) ASC LIMIT 200`,
  [TENANT, CUSTOMER_A],
)
const custBodies = custView.map((r) => String(r.body))
check("§16: customer read contains NO internal note",
  !custBodies.some((b) => b.includes("RW-PROBE INTERNAL NOTE SECRET")))
check("§16: customer read DOES contain their own message",
  custBodies.some((b) => b.includes("RW-PROBE customer follow-up")))
check("§16: customer read DOES contain the public staff reply",
  custBodies.some((b) => b.includes("RW-PROBE public reply")))
// listTicketMessages (the employee/seller requester reads) without the
// staff flag must exclude the note; with it (the desk) must include it.
const mappedCust = { ...(custTicket as any), conversationId: custTicket.conversationId }
const requesterView = await listTicketMessages(db, mappedCust as any, {})
check("§16: listTicketMessages (requester mode) excludes the internal note",
  !requesterView.some((m) => m.text.includes("RW-PROBE INTERNAL NOTE SECRET")))
const staffView = await listTicketMessages(db, mappedCust as any, { includeInternal: true })
check("§16: listTicketMessages (staff mode) includes the internal note, flagged internal",
  staffView.some((m) => m.text.includes("RW-PROBE INTERNAL NOTE SECRET") && m.internal === true))

// ── P6: escalation sweep over probe fixtures ──────────────────────────
section("P6 — escalation sweep (probe fixtures only; production has no live tickets)")
await q(`INSERT INTO public.crm_conversations (id, tenant_id, channel, status, subject, created_at, updated_at)
         VALUES ($1::uuid, $2::uuid, 'other', 'open', 'RW-PROBE escalation', now(), now())`,
  [ESC_CONV, TENANT])
// created_at is backdated 10 minutes against the rule's 5-minute
// threshold: the DB clock runs ~1s ahead of this host's, and an
// inserted-just-now ticket against a 0-minute threshold is a coin flip.
await q(`INSERT INTO public.support_tickets
           (id, tenant_id, requester_type, requester_email, subject, category, priority, conversation_id, created_at, updated_at)
         VALUES ($1::uuid, $2::uuid, 'external', 'esc-probe@example.com', 'RW-PROBE escalation ticket',
                 'general', 'normal', $3::uuid, now() - interval '10 minutes', now())`,
  [ESC_TICKET, TENANT, ESC_CONV])
probeTickets.push(ESC_TICKET); probeConvs.push(ESC_CONV)
const sweep1 = await evaluateEscalations(db, TENANT, new Date())
const firing = sweep1.firings.find((f) => f.ruleId === ESC_RULE && f.ticketId === ESC_TICKET)
check("escalation: unassigned_age rule fired on the unrouted probe ticket", !!firing)
const escRow = await getRawTicketRow(db, TENANT, ESC_TICKET)
check("escalation: raise_priority applied (normal -> high)", escRow?.priority === "high",
  `priority=${escRow?.priority}`)
const escEvents = (await eventsOf(ESC_TICKET)).map((e) => e.event_type)
check("escalation: 'escalated' event written", escEvents.includes("escalated"))
const sweep2 = await evaluateEscalations(db, TENANT, new Date())
check("escalation: re-run dedupes (no second firing for the same rule + ticket)",
  !sweep2.firings.some((f) => f.ruleId === ESC_RULE && f.ticketId === ESC_TICKET))

// ── P7: kill switch ───────────────────────────────────────────────────
section("P7 — automation kill switch")
await q(`INSERT INTO public.support_automations
           (id, scope, tenant_id, name, trigger_event, conditions, actions, dry_run, kill_switch, is_active)
         VALUES ($1::uuid, 'tenant', $2::uuid, 'RW-PROBE KILL SWITCH', 'ticket_created', '{}'::jsonb,
                 '[]'::jsonb, false, true, true)`,
  [AUTO_KILL, TENANT])
const killTicket = await createTicket(db, TENANT, {
  requesterType: "customer", requesterCustomerId: CUSTOMER_A,
  requesterName: custName, requesterEmail: custEmail,
  subject: "RW-PROBE kill switch ticket", category: "general", priority: "normal",
  metadata: { source: "rw_probe" },
})
probeTickets.push(killTicket.id); probeConvs.push(killTicket.conversationId)
const killRow = await getRawTicketRow(db, TENANT, killTicket.id)
check("kill switch: routing still applied (assignment intact)", killRow?.assigned_staff_id === STAFF_HI)
check("kill switch: ticket_created automations halted (no rw-auto tag)",
  !(killRow?.tags ?? []).includes("rw-auto"))
const killEvents = (await eventsOf(killTicket.id)).map((e) => e.event_type)
check("kill switch: zero automation_fired events on the ticket",
  !killEvents.includes("automation_fired"))

// ── P8: reporting rollups ─────────────────────────────────────────────
section("P8 — reporting rollups read the probe day")
const today = new Date().toISOString().slice(0, 10)
const built = await buildDailyRollups(db, TENANT, today)
check("reporting: rollup rows written for today", built.rowsWritten >= 1, `rows=${built.rowsWritten}`)
const liveCount = await q(
  `SELECT count(*)::int AS n FROM public.support_tickets WHERE tenant_id = $1::uuid AND deleted_at IS NULL`, [TENANT])
const metrics = await getSupportMetrics(db, TENANT, { from: today, to: today })
check("reporting: ticketsCreated in rollups == live probe ticket count",
  metrics.ticketsCreated === Number(liveCount[0].n),
  `rollup=${metrics.ticketsCreated} live=${liveCount[0].n}`)
check("reporting: public replies counted (the desk reply; internal notes excluded per the recount mechanism)",
  metrics.publicReplies >= 1, `publicReplies=${metrics.publicReplies}`)

// ── P9: cleanup + baselines ───────────────────────────────────────────
section("P9 — cleanup and baseline re-verification")
const inList = (ids: string[]) => ids.map((i) => `'${i}'`).join(",")
if (probeTickets.length > 0) {
  await rawQuery(`DELETE FROM public.support_drafts WHERE ticket_id IN (${inList(probeTickets)})`)
  await rawQuery(`DELETE FROM public.support_notifications WHERE ticket_id IN (${inList(probeTickets)})`)
  await rawQuery(`DELETE FROM public.dmca_details WHERE ticket_id IN (${inList(probeTickets)})`)
  // Events are append-only; the retention hatch is the designed exit.
  await rawQuery(`
    DO $rw$ BEGIN PERFORM set_config('app.allow_event_mutation','on',true); END $rw$;
    DELETE FROM public.support_ticket_events WHERE ticket_id IN (${inList(probeTickets)});
    DO $rw$ BEGIN PERFORM set_config('app.allow_event_mutation','off',true); END $rw$;`)
  await rawQuery(`DELETE FROM public.support_tickets WHERE id IN (${inList(probeTickets)})`)
}
if (probeConvs.length > 0) {
  await rawQuery(`DELETE FROM public.crm_messages WHERE conversation_id IN (${inList(probeConvs)})`)
  await rawQuery(`DELETE FROM public.crm_conversations WHERE id IN (${inList(probeConvs)})`)
}
await rawQuery(`DELETE FROM public.support_report_daily WHERE tenant_id = '${TENANT}' AND rollup_date = '${today}'`)
await rawQuery(`DELETE FROM public.support_staff_skills WHERE tenant_id = '${TENANT}' AND skill_code = 'general' AND staff_id IN ('${STAFF_HI}','${STAFF_LO}')`)
await rawQuery(`DELETE FROM public.support_team_members WHERE team_id = '${TEAM}'`)
await rawQuery(`DELETE FROM public.support_routing_rules WHERE id IN ('${RULE1}','${RULE2}','${RULE3}','${RULE4}')`)
await rawQuery(`DELETE FROM public.support_automations WHERE id IN ('${AUTO_TAG}','${AUTO_MSG}','${AUTO_DRY}','${AUTO_KILL}')`)
await rawQuery(`DELETE FROM public.support_escalation_rules WHERE id = '${ESC_RULE}'`)
await rawQuery(`DELETE FROM public.support_macros WHERE id = '${MACRO}'`)
await rawQuery(`DELETE FROM public.support_canned_replies WHERE id = '${CANNED}'`)
await rawQuery(`DELETE FROM public.support_templates WHERE code = 'rw_probe_template'`)
await rawQuery(`DELETE FROM public.support_signatures WHERE tenant_id = '${TENANT}' AND staff_id = '${STAFF_HI}' AND body = '— RW Probe Signature'`)
await rawQuery(`DELETE FROM public.support_teams WHERE id = '${TEAM}'`)
await rawQuery(`DELETE FROM public.support_sla_policies WHERE id = '${POLICY}'`)
await rawQuery(`DELETE FROM public.support_business_hours WHERE id = '${BH}'`)

const base1 = await baselines()
const snap1 = await supportSnapshot()
check("baselines: crm_customers back to 23", base1.customers === 23 && base0.customers === 23,
  `${base0.customers} -> ${base1.customers}`)
check("baselines: crm_messages restored", base1.messages === base0.messages,
  `${base0.messages} -> ${base1.messages}`)
check("baselines: journal untouched (18 @ 598.93)",
  base1.journalEntries === 18 && Math.abs(base1.journalDr - 598.93) < 0.005,
  `${base1.journalEntries} @ ${base1.journalDr}`)
let snapDiffs: string[] = []
for (const [t, n] of snap0) {
  const after = snap1.get(t) ?? 0
  if (after !== n) snapDiffs.push(`${t}: ${n} -> ${after}`)
}
check("baselines: every support_* / dmca_* table back to its pre-proof row count",
  snapDiffs.length === 0, snapDiffs.join("; "))
console.log(`\nSUP- counter: last_ref ${base0.supRef} -> ${base1.supRef} (probe tickets consumed ${base1.supRef - base0.supRef} refs — unique-not-gapless by design, disclosed not restored)`)
console.log(`\n══ PROOF RESULT: ${pass} passed, ${fail} failed`)
if (failures.length) { console.log("failures:", failures.join(" | ")); process.exit(1) }
