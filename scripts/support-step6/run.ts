// ============================================================================
// Support Desk Enterprise — §20 step 6: RLS + constraint GATE suite.
// ----------------------------------------------------------------------------
// Independent verification of steps 1–5 against the LIVE database:
//   S0  inventory + baselines (schema surface the suite holds constant)
//   S1  RLS fixtures per requester type (staff, other-tenant member /
//       franchisee, platform admin, authenticated-no-membership, anonymous)
//       via `set local role` + JWT claims fixtures in ROLLED-BACK txns
//   S2  tenant relations — composite-FK cross-tenant rejection across the
//       program + cross-tenant child-write probes at the RLS layer
//   S3  permission vocabulary (§5 codes as DATA + registry RLS + the §18
//       support.dmca / support.privacy gate, tested as specified)
//   S4  visibility levels (event/message separation mechanisms + the §18
//       visibility_level policy, tested as specified)
//   S5  constraint battery — the steps 1–4 CHECK/FK/UNIQUE/trigger set
//       re-run as one suite
//   S6  SLA fixtures — business-hours math across timezones, DST spring +
//       fall, holiday, pause intervals; expected values hand-computed in
//       this file, the sla.ts engine checked against them
//   S7  engine smoke — routing / automations / macros+templates /
//       escalation / reporting from step 5, exercised once each against
//       probe fixtures with THIS suite's own assertions
//   S8  cleanup + baseline re-verification
//
// Discipline: SQL fixtures live in rolled-back transactions; engine-smoke
// fixtures are probe+delete (refs prefixed 'S6-') with verified cleanup.
// The suite prints a per-section pass/fail tally and exits non-zero when
// any check fails. A failing gate is a valid result: defects are reported,
// never fixed, by this suite.
//
// Run:  bun scripts/support-step6/run.ts
// Auth: SUPPORT_STEP6_TOKEN env, else SUPABASE_ACCESS_TOKEN= extracted from
//       the file at AAPAWZ_CREDS_PATH (same convention as step 5's proof).
// ============================================================================

import { readFileSync } from "node:fs"
import {
  businessMinutesBetween,
  addBusinessMinutes,
  isWithinBusinessHours,
  computeDueDates,
  evaluateTicketSla,
  derivePauseIntervals,
  type BusinessHoursDef,
  type SlaPolicyRow,
} from "../../src/lib/support/sla"
import { routeTicket } from "../../src/lib/support/routing"
import { runAutomations } from "../../src/lib/support/automations"
import { expandCannedReply } from "../../src/lib/support/macros"
import {
  buildRenderContext,
  renderTemplateString,
  resolveTemplate,
} from "../../src/lib/support/templates"
import { evaluateEscalations } from "../../src/lib/support/escalation"
import { buildDailyRollups, getSupportMetrics } from "../../src/lib/support/reporting"
import type { SupportDb, SupportTicketRow } from "../../src/lib/support/engine-shared"

// ── Management-API db shim (repo pattern: literal interpolation) ──────
function loadToken(): string {
  if (process.env.SUPPORT_STEP6_TOKEN) return process.env.SUPPORT_STEP6_TOKEN
  const path =
    process.env.AAPAWZ_CREDS_PATH ??
    `${process.env.HOME}/workspace/user/files/AAPAWZ_CREDS.md`
  const raw = readFileSync(path, "utf8").replace(/\\_/g, "_")
  // NB: the creds file's label is misspelled "SUBABASE_ACCESS_TOKEN" —
  // accept both spellings.
  const m = raw.match(/SU[PB]ABASE_ACCESS_TOKEN=\s*(\S+)/)
  if (!m) throw new Error(`SUPABASE_ACCESS_TOKEN= not found in ${path}`)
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
  return `'${String(v).replace(/'/g, "''")}'`
}

async function rawQuery(sql: string): Promise<Record<string, unknown>[]> {
  let lastErr: unknown = null
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      const res = await fetch(MGMT_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ query: sql }),
      })
      const text = await res.text()
      if (!res.ok) throw new Error(`Mgmt API ${res.status}: ${text.slice(0, 600)}`)
      if (!text.trim()) return []
      const parsed = JSON.parse(text)
      return Array.isArray(parsed) ? parsed : []
    } catch (e) {
      lastErr = e
      await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)))
    }
  }
  throw lastErr
}

const db: SupportDb = {
  async query<T = any>(sql: string, params: unknown[] = []): Promise<{ rows: T[] }> {
    const rendered = sql.replace(/\$(\d+)/g, (_m, n) =>
      literal(params[Number(n) - 1]),
    )
    return { rows: (await rawQuery(rendered)) as T[] }
  },
}
// Suite-side convenience: engine-style { rows } unwrapped to a bare array.
const q = async (sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> =>
  (await db.query(sql, params)).rows as Record<string, unknown>[]

// ── Harness ────────────────────────────────────────────────────────────
interface Failure { section: string; name: string; detail: string }
const failures: Failure[] = []
const tallies = new Map<string, { pass: number; fail: number }>()
let currentSection = "S0"

function section(id: string, title: string) {
  currentSection = id
  if (!tallies.has(id)) tallies.set(id, { pass: 0, fail: 0 })
  console.log(`\n══ ${id} — ${title}`)
}
function record(name: string, ok: boolean, detail = "") {
  const t = tallies.get(currentSection)!
  if (ok) {
    t.pass++
    console.log(`  ✓ ${name}`)
  } else {
    t.fail++
    failures.push({ section: currentSection, name, detail })
    console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`)
  }
}
function check(name: string, cond: boolean, detail = "") {
  record(name, !!cond, detail)
}
function eq(name: string, actual: unknown, expected: unknown) {
  record(
    name,
    String(actual) === String(expected),
    `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
  )
}
function info(msg: string) {
  console.log(`  · info: ${msg}`)
}

// ── Constants (live-verified 2026-10-14) ───────────────────────────────
const TENANT_A = "b2a3b20c-9816-5518-92db-f9395c063acd" // master — All About Pawz
const TENANT_B = "ffa61e73-099a-4e57-9a9c-0741796371e2" // Acme Operations
const CUSTOMER_A = "9c26f182-c4b1-4c7e-92e9-5252f747c54c" // a master crm_customers row
const STAFF_A = "8c4d1ea2-150c-4e55-b219-78ecfb7d12d8" // a master crm_staff row
const SELLER_A = "b0a0ef00-7028-53ba-9ea0-3470eced86ae" // a sellers row
const U_ADMIN = "a6000000-0000-4000-8000-0000000000ad"
const U_STAFF = "a6000000-0000-4000-8000-0000000000e1"
const U_BMEM = "a6000000-0000-4000-8000-0000000000e2"
const U_NONE = "a6000000-0000-4000-8000-0000000000e3"
const TICKET_A = "a6000000-0000-4000-8000-0000000000a1"
const TICKET_B = "a6000000-0000-4000-8000-0000000000b1"
const CONV_A = "a6000000-0000-4000-8000-000000000ca1"
const CONV_B = "a6000000-0000-4000-8000-000000000cb1"

// ── Snapshots (S0 / S8) ────────────────────────────────────────────────
const SUPPORT_TABLES_SQL = `
  SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r'
    AND (relname LIKE 'support\\_%' OR relname LIKE 'dmca\\_%') ORDER BY 1`

async function supportSnapshot(): Promise<Map<string, number>> {
  const tables = (await rawQuery(SUPPORT_TABLES_SQL)).map((r) => String(r.relname))
  const union = tables
    .map((t) => `SELECT '${t}' AS tbl, count(*)::int AS n FROM public.${t}`)
    .join(" UNION ALL ")
  const rows = await rawQuery(union)
  return new Map(rows.map((r) => [String(r.tbl), Number(r.n)]))
}

async function baselines(): Promise<Record<string, number>> {
  const [r] = await rawQuery(`
    SELECT (SELECT count(*)::int FROM public.crm_customers) AS customers,
           (SELECT count(*)::int FROM public.crm_messages) AS messages,
           (SELECT count(*)::int FROM public.acct_journal_entries) AS je,
           (SELECT coalesce(sum(debit),0)::float FROM public.acct_journal_lines) AS dr`)
  return {
    customers: Number(r.customers),
    messages: Number(r.messages),
    je: Number(r.je),
    dr: Number(r.dr),
  }
}

// ── SQL payload machinery ──────────────────────────────────────────────
// Each payload runs in ONE rolled-back transaction. Fixtures are inserted
// as postgres; assertions run under `set local role` + JWT claims via the
// pg_temp helpers, which trap errors and record (name, ok, detail) rows.
const PRELUDE = `
CREATE OR REPLACE FUNCTION pg_temp.s6_try(p_name text, p_stmt text, p_expect text)
RETURNS void AS $f$
BEGIN
  EXECUTE p_stmt;
  INSERT INTO s6_out VALUES (p_name, p_expect = 'ok',
    'statement succeeded (expected ' || p_expect || ')');
EXCEPTION WHEN others THEN
  INSERT INTO s6_out VALUES (p_name, p_expect = SQLSTATE,
    'raised ' || SQLSTATE || ': ' || left(SQLERRM, 140));
END $f$ LANGUAGE plpgsql;
CREATE OR REPLACE FUNCTION pg_temp.s6_try_rows(p_name text, p_stmt text, p_expect_rows int)
RETURNS void AS $f$
DECLARE n int;
BEGIN
  EXECUTE p_stmt;
  GET DIAGNOSTICS n = ROW_COUNT;
  INSERT INTO s6_out VALUES (p_name, n = p_expect_rows,
    'rows affected = ' || n || ' (expected ' || p_expect_rows || ')');
EXCEPTION WHEN others THEN
  INSERT INTO s6_out VALUES (p_name, false,
    'raised ' || SQLSTATE || ': ' || left(SQLERRM, 140));
END $f$ LANGUAGE plpgsql;
CREATE OR REPLACE FUNCTION pg_temp.s6_count(p_name text, p_query text, p_expect int)
RETURNS void AS $f$
DECLARE n bigint;
BEGIN
  EXECUTE p_query INTO n;
  INSERT INTO s6_out VALUES (p_name, n = p_expect,
    'count = ' || n || ' (expected ' || p_expect || ')');
EXCEPTION WHEN others THEN
  INSERT INTO s6_out VALUES (p_name, false,
    'raised ' || SQLSTATE || ': ' || left(SQLERRM, 140));
END $f$ LANGUAGE plpgsql;
CREATE OR REPLACE FUNCTION pg_temp.s6_as(p_uid text, p_role text)
RETURNS void AS $f$
BEGIN
  PERFORM set_config('role', p_role, true);
  PERFORM set_config('request.jwt.claims',
    CASE WHEN p_uid IS NULL THEN ''
         ELSE json_build_object('sub', p_uid, 'role', p_role)::text END, true);
END $f$ LANGUAGE plpgsql;`

const qs = (s: string) => s.replace(/'/g, "''")
const cnt = (name: string, query: string, expect: number) =>
  `PERFORM pg_temp.s6_count('${qs(name)}', '${qs(query)}', ${expect});`
const tryOk = (name: string, stmt: string) =>
  `PERFORM pg_temp.s6_try('${qs(name)}', '${qs(stmt)}', 'ok');`
const tryErr = (name: string, stmt: string, state: string) =>
  `PERFORM pg_temp.s6_try('${qs(name)}', '${qs(stmt)}', '${state}');`
const tryRows = (name: string, stmt: string, rows: number) =>
  `PERFORM pg_temp.s6_try_rows('${qs(name)}', '${qs(stmt)}', ${rows});`
const asBlock = (uid: string | null, role: string, lines: string[]) =>
  `DO $s6$\nBEGIN\n  PERFORM pg_temp.s6_as(${uid ? `'${uid}'` : "NULL"}, '${role}');\n  ${lines.join("\n  ")}\n  PERFORM set_config('role','none',true);\nEND $s6$;`
const plain = (sql: string) => sql

const CONV_A2 = "a6000000-0000-4000-8000-000000000ca2"
const CONV_A3 = "a6000000-0000-4000-8000-000000000ca3"
const CONV_B2 = "a6000000-0000-4000-8000-000000000cb2"
const CONV_B3 = "a6000000-0000-4000-8000-000000000cb3"
const HOURS_M = "a6000000-0000-4000-8000-000000000016"
const HOURS_A = "a6000000-0000-4000-8000-000000000017"
const HOURS_B = "a6000000-0000-4000-8000-000000000018"
const JOB_A = "a6000000-0000-4000-8000-000000000019"
const JOB_P = "a6000000-0000-4000-8000-000000000020"

function fixturesSql(): string {
  return `
INSERT INTO auth.users (id, aud, role, email) VALUES
 ('${U_ADMIN}','authenticated','authenticated','s6-admin@example.com'),
 ('${U_STAFF}','authenticated','authenticated','s6-staff@example.com'),
 ('${U_BMEM}','authenticated','authenticated','s6-bmem@example.com'),
 ('${U_NONE}','authenticated','authenticated','s6-none@example.com');
INSERT INTO public.platform_admins (user_id, reason) VALUES ('${U_ADMIN}','s6 fixture');
INSERT INTO public.tenant_memberships (tenant_id, user_id, role, active, status, mfa_enabled) VALUES
 ('${TENANT_A}','${U_STAFF}','staff', true, 'active', false),
 ('${TENANT_B}','${U_BMEM}','owner', true, 'active', false);
INSERT INTO public.crm_conversations (id, tenant_id, customer_id, channel, status, subject) VALUES
 ('${CONV_A}','${TENANT_A}','${CUSTOMER_A}','chat','open','S6 conv A'),
 ('${CONV_A2}','${TENANT_A}',NULL,'chat','open','S6 conv A2'),
 ('${CONV_A3}','${TENANT_A}',NULL,'chat','open','S6 conv A3'),
 ('${CONV_B}','${TENANT_B}',NULL,'chat','open','S6 conv B'),
 ('${CONV_B2}','${TENANT_B}',NULL,'chat','open','S6 conv B2'),
 ('${CONV_B3}','${TENANT_B}',NULL,'chat','open','S6 conv B3');
INSERT INTO public.support_tickets (id, tenant_id, ticket_ref, requester_type, requester_customer_id, subject, conversation_id) VALUES
 ('${TICKET_A}','${TENANT_A}','S6-A1','customer','${CUSTOMER_A}','S6 ticket A','${CONV_A}'),
 ('${TICKET_B}','${TENANT_B}','S6-B1','customer','${CUSTOMER_A}','S6 ticket B','${CONV_B}');
INSERT INTO public.support_ticket_events (id, tenant_id, ticket_id, event_type, visibility) VALUES
 ('a6000000-0000-4000-8000-000000000011','${TENANT_A}','${TICKET_A}','reply','public'),
 ('a6000000-0000-4000-8000-000000000012','${TENANT_A}','${TICKET_A}','internal_note','internal');
INSERT INTO public.support_attachments (id, tenant_id, ticket_id, storage_key) VALUES
 ('a6000000-0000-4000-8000-000000000013','${TENANT_A}','${TICKET_A}','s6/a.txt');
INSERT INTO public.privacy_request_details (id, tenant_id, ticket_id, request_type) VALUES
 ('a6000000-0000-4000-8000-000000000014','${TENANT_A}','${TICKET_A}','access');
INSERT INTO public.crm_messages (id, tenant_id, conversation_id, channel, direction, status) VALUES
 ('a6000000-0000-4000-8000-000000000015','${TENANT_A}','${CONV_A}','email','inbound','received');
INSERT INTO public.support_business_hours (id, tenant_id, scope, name) VALUES
 ('${HOURS_M}',NULL,'master','S6 master hours'),
 ('${HOURS_A}','${TENANT_A}','tenant','S6 A hours'),
 ('${HOURS_B}','${TENANT_B}','tenant','S6 B hours');
INSERT INTO public.support_jobs (id, tenant_id, type) VALUES
 ('${JOB_A}','${TENANT_A}','sla_sweep'),
 ('${JOB_P}',NULL,'retention');`
}

const insTicket = (tenant: string, conv: string, ref: string) =>
  `INSERT INTO public.support_tickets (tenant_id, ticket_ref, requester_type, requester_customer_id, subject, conversation_id) VALUES ('${tenant}','${ref}','customer','${CUSTOMER_A}','S6 probe ticket','${conv}')`

async function txChecks(bodySql: string) {
  const sql = `BEGIN;
CREATE TEMP TABLE s6_out(name text, ok boolean, detail text) ON COMMIT DROP;
GRANT ALL ON s6_out TO PUBLIC;
${PRELUDE}
${bodySql}
SELECT name, ok, detail FROM s6_out;
ROLLBACK;`
  const rows = await rawQuery(sql)
  if (rows.length === 0) throw new Error("txChecks payload returned no result rows")
  for (const r of rows) record(String(r.name), r.ok === true, String(r.detail ?? ""))
}

// ── S1: RLS requester matrix ───────────────────────────────────────────
async function section1() {
  section("S1", "RLS fixtures per requester type (rolled-back transactions)")
  const staff = asBlock(U_STAFF, "authenticated", [
    cnt("staff member: sees own-tenant ticket", `SELECT count(*) FROM public.support_tickets WHERE id = '${TICKET_A}'`, 1),
    cnt("staff member: other-tenant ticket invisible", `SELECT count(*) FROM public.support_tickets WHERE id = '${TICKET_B}'`, 0),
    tryOk("staff member: insert ticket in own tenant", insTicket(TENANT_A, CONV_A2, "S6-A2")),
    tryErr("staff member: insert ticket in other tenant denied (42501)", insTicket(TENANT_B, CONV_B2, "S6-B2"), "42501"),
    tryRows("staff member: update own-tenant ticket", `UPDATE public.support_tickets SET subject = 'S6 upd' WHERE id = '${TICKET_A}'`, 1),
    tryRows("staff member: update other-tenant ticket affects 0 rows", `UPDATE public.support_tickets SET subject = 'S6 upd' WHERE id = '${TICKET_B}'`, 0),
    tryRows("staff member: delete other-tenant ticket affects 0 rows", `DELETE FROM public.support_tickets WHERE id = '${TICKET_B}'`, 0),
    cnt("staff member: sees ticket events incl. internal", `SELECT count(*) FROM public.support_ticket_events WHERE ticket_id = '${TICKET_A}'`, 2),
    tryOk("staff member: insert event on own-tenant ticket", `INSERT INTO public.support_ticket_events (tenant_id, ticket_id, event_type) VALUES ('${TENANT_A}','${TICKET_A}','system')`),
    tryRows("staff member: event update blocked (no UPDATE policy)", `UPDATE public.support_ticket_events SET detail = '{}'::jsonb WHERE ticket_id = '${TICKET_A}'`, 0),
    cnt("staff member: sees ticket attachment", `SELECT count(*) FROM public.support_attachments WHERE ticket_id = '${TICKET_A}'`, 1),
    cnt("staff member: sees §6 privacy row on own-tenant ticket", `SELECT count(*) FROM public.privacy_request_details WHERE ticket_id = '${TICKET_A}'`, 1),
    tryOk("staff member: insert §6 chargeback row on own-tenant ticket", `INSERT INTO public.chargeback_details (tenant_id, ticket_id) VALUES ('${TENANT_A}','${TICKET_A}')`),
    cnt("staff member: sees own-tenant conversation messages", `SELECT count(*) FROM public.crm_messages WHERE conversation_id = '${CONV_A}'`, 1),
    tryErr("staff member: insert message into other tenant denied (42501)", `INSERT INTO public.crm_messages (tenant_id, conversation_id, channel, direction) VALUES ('${TENANT_B}','${CONV_B}','email','inbound')`, "42501"),
    cnt("staff member: master-scope config readable", `SELECT count(*) FROM public.support_business_hours WHERE id = '${HOURS_M}'`, 1),
    cnt("staff member: own-tenant config readable", `SELECT count(*) FROM public.support_business_hours WHERE id = '${HOURS_A}'`, 1),
    cnt("staff member: other-tenant config invisible", `SELECT count(*) FROM public.support_business_hours WHERE id = '${HOURS_B}'`, 0),
    tryOk("staff member: insert own-tenant config row", `INSERT INTO public.support_business_hours (tenant_id, scope, name) VALUES ('${TENANT_A}','tenant','S6 staff hours')`),
    tryErr("staff member: insert master-scope config denied (42501)", `INSERT INTO public.support_business_hours (tenant_id, scope, name) VALUES (NULL,'master','S6 forged master')`, "42501"),
    tryErr("staff member: insert other-tenant config denied (42501)", `INSERT INTO public.support_business_hours (tenant_id, scope, name) VALUES ('${TENANT_B}','tenant','S6 forged B')`, "42501"),
    cnt("staff member: sees own-tenant jobs", `SELECT count(*) FROM public.support_jobs WHERE id = '${JOB_A}'`, 1),
    cnt("staff member: platform (NULL-tenant) jobs invisible", `SELECT count(*) FROM public.support_jobs WHERE id = '${JOB_P}'`, 0),
    tryOk("staff member: insert own-tenant job", `INSERT INTO public.support_jobs (tenant_id, type) VALUES ('${TENANT_A}','retention')`),
    tryErr("staff member: insert platform job denied (42501)", `INSERT INTO public.support_jobs (tenant_id, type) VALUES (NULL,'retention')`, "42501"),
  ])
  const bmem = asBlock(U_BMEM, "authenticated", [
    cnt("other-tenant member: sees own (tenant B) ticket", `SELECT count(*) FROM public.support_tickets WHERE id = '${TICKET_B}'`, 1),
    cnt("other-tenant member: tenant A ticket invisible (no grant)", `SELECT count(*) FROM public.support_tickets WHERE id = '${TICKET_A}'`, 0),
    tryErr("other-tenant member: insert ticket into tenant A denied (42501)", insTicket(TENANT_A, CONV_A3, "S6-A3"), "42501"),
    tryOk("other-tenant member: insert ticket into own tenant", insTicket(TENANT_B, CONV_B3, "S6-B3")),
    cnt("other-tenant member: tenant A events invisible", `SELECT count(*) FROM public.support_ticket_events WHERE ticket_id = '${TICKET_A}'`, 0),
    cnt("other-tenant member: tenant A attachment invisible", `SELECT count(*) FROM public.support_attachments WHERE ticket_id = '${TICKET_A}'`, 0),
    cnt("other-tenant member: tenant A §6 privacy row invisible", `SELECT count(*) FROM public.privacy_request_details WHERE ticket_id = '${TICKET_A}'`, 0),
    cnt("other-tenant member: tenant A messages invisible", `SELECT count(*) FROM public.crm_messages WHERE conversation_id = '${CONV_A}'`, 0),
    tryRows("other-tenant member: update tenant A ticket affects 0 rows", `UPDATE public.support_tickets SET subject = 'S6 upd' WHERE id = '${TICKET_A}'`, 0),
  ])
  const nomem = asBlock(U_NONE, "authenticated", [
    cnt("no-membership: fixture tickets invisible", `SELECT count(*) FROM public.support_tickets WHERE id IN ('${TICKET_A}','${TICKET_B}')`, 0),
    tryErr("no-membership: insert ticket denied (42501)", insTicket(TENANT_A, CONV_A2, "S6-A9"), "42501"),
    cnt("no-membership: permission registry readable (USING true)", `SELECT count(*) FROM public.support_permissions`, 13),
    cnt("no-membership: master-scope config readable", `SELECT count(*) FROM public.support_business_hours WHERE id = '${HOURS_M}'`, 1),
    cnt("no-membership: tenant config invisible", `SELECT count(*) FROM public.support_business_hours WHERE id IN ('${HOURS_A}','${HOURS_B}')`, 0),
    cnt("no-membership: jobs invisible", `SELECT count(*) FROM public.support_jobs WHERE id IN ('${JOB_A}','${JOB_P}')`, 0),
  ])
  const anon = asBlock(null, "anon", [
    cnt("anonymous: fixture tickets invisible", `SELECT count(*) FROM public.support_tickets WHERE id IN ('${TICKET_A}','${TICKET_B}')`, 0),
    tryErr("anonymous: insert ticket denied (42501)", insTicket(TENANT_A, CONV_A2, "S6-A8"), "42501"),
    cnt("anonymous: permission registry readable", `SELECT count(*) FROM public.support_permissions`, 13),
    cnt("anonymous: master-scope config readable", `SELECT count(*) FROM public.support_business_hours WHERE id = '${HOURS_M}'`, 1),
    cnt("anonymous: messages invisible", `SELECT count(*) FROM public.crm_messages WHERE conversation_id = '${CONV_A}'`, 0),
  ])
  await txChecks([fixturesSql(), staff, bmem, nomem, anon].join("\n"))
}

// ── S2a: access-grant lifecycle ────────────────────────────────────────
async function section2Grants() {
  const grantInsert = plain(
    `INSERT INTO public.support_ticket_access_grants (ticket_id, grantee_tenant_id, level) VALUES ('${TICKET_A}','${TENANT_B}','view');`,
  )
  const bView = asBlock(U_BMEM, "authenticated", [
    cnt("grant view: ticket becomes visible", `SELECT count(*) FROM public.support_tickets WHERE id = '${TICKET_A}'`, 1),
    cnt("grant view: ticket events visible", `SELECT count(*) FROM public.support_ticket_events WHERE ticket_id = '${TICKET_A}'`, 2),
    cnt("grant view: ticket attachments visible", `SELECT count(*) FROM public.support_attachments WHERE ticket_id = '${TICKET_A}'`, 1),
    cnt("grant view: §6 privacy row visible", `SELECT count(*) FROM public.privacy_request_details WHERE ticket_id = '${TICKET_A}'`, 1),
    tryRows("grant view: ticket update still affects 0 rows", `UPDATE public.support_tickets SET subject = 'S6 upd' WHERE id = '${TICKET_A}'`, 0),
    tryErr("grant view: event insert still denied (42501)", `INSERT INTO public.support_ticket_events (tenant_id, ticket_id, event_type) VALUES ('${TENANT_A}','${TICKET_A}','system')`, "42501"),
    cnt("grant view: grantee sees the grant row", `SELECT count(*) FROM public.support_ticket_access_grants WHERE ticket_id = '${TICKET_A}'`, 1),
    tryErr("grant view: grantee cannot write grants on the ticket (42501)", `INSERT INTO public.support_ticket_access_grants (ticket_id, grantee_tenant_id, level) VALUES ('${TICKET_A}','${TENANT_A}','view')`, "42501"),
  ])
  const staffGrants = asBlock(U_STAFF, "authenticated", [
    cnt("grant admin side: ticket tenant sees grants on its ticket", `SELECT count(*) FROM public.support_ticket_access_grants WHERE ticket_id = '${TICKET_A}'`, 1),
    tryOk("grant admin side: ticket tenant can create grants", `INSERT INTO public.support_ticket_access_grants (ticket_id, grantee_tenant_id, level) VALUES ('${TICKET_A}','00000000-0000-0000-0000-000000000001','view')`),
  ])
  const promote = plain(
    `UPDATE public.support_ticket_access_grants SET level = 'collaborate' WHERE ticket_id = '${TICKET_A}' AND grantee_tenant_id = '${TENANT_B}';`,
  )
  const bCollab = asBlock(U_BMEM, "authenticated", [
    tryRows("grant collaborate: ticket update allowed", `UPDATE public.support_tickets SET subject = 'S6 collab upd' WHERE id = '${TICKET_A}'`, 1),
    tryRows("grant collaborate: ticket delete still affects 0 rows", `DELETE FROM public.support_tickets WHERE id = '${TICKET_A}'`, 0),
  ])
  const revoke = plain(
    `UPDATE public.support_ticket_access_grants SET revoked_at = now() WHERE ticket_id = '${TICKET_A}' AND grantee_tenant_id = '${TENANT_B}';`,
  )
  const bRevoked = asBlock(U_BMEM, "authenticated", [
    cnt("grant revoked: ticket invisible again", `SELECT count(*) FROM public.support_tickets WHERE id = '${TICKET_A}'`, 0),
  ])
  await txChecks(
    [fixturesSql(), grantInsert, bView, staffGrants, promote, bCollab, revoke, bRevoked].join("\n"),
  )
}

// ── S3a: platform admin + permission-registry RLS ──────────────────────
async function section3Admin() {
  const admin = asBlock(U_ADMIN, "authenticated", [
    cnt("platform admin: sees tenant A ticket", `SELECT count(*) FROM public.support_tickets WHERE id = '${TICKET_A}'`, 1),
    cnt("platform admin: sees tenant B ticket", `SELECT count(*) FROM public.support_tickets WHERE id = '${TICKET_B}'`, 1),
    tryOk("platform admin: insert ticket into tenant B", insTicket(TENANT_B, CONV_B2, "S6-B2")),
    cnt("platform admin: platform jobs visible", `SELECT count(*) FROM public.support_jobs WHERE id = '${JOB_P}'`, 1),
    tryOk("platform admin: insert platform job", `INSERT INTO public.support_jobs (tenant_id, type) VALUES (NULL,'retention')`),
    tryOk("platform admin: insert permission code", `INSERT INTO public.support_permissions (code, description) VALUES ('support.s6_probe','S6 probe permission')`),
    tryOk("platform admin: delete permission code", `DELETE FROM public.support_permissions WHERE code = 'support.s6_probe'`),
  ])
  const staff = asBlock(U_STAFF, "authenticated", [
    tryErr("staff: insert permission code denied (42501)", `INSERT INTO public.support_permissions (code, description) VALUES ('support.s6_forged','S6 forged permission')`, "42501"),
    tryRows("staff: update permission registry affects 0 rows", `UPDATE public.support_permissions SET code = code WHERE code = 'support.view'`, 0),
  ])
  const nomem = asBlock(U_NONE, "authenticated", [
    tryRows("no-membership: delete permission rows affects 0 rows", `DELETE FROM public.support_permissions WHERE code = 'support.view'`, 0),
  ])
  await txChecks([fixturesSql(), admin, staff, nomem].join("\n"))
}

// ── S2b: tenant relations — composite FKs + cross-tenant child writes ──
const topTry = (name: string, stmt: string, expect: string) =>
  `DO $s6$ BEGIN PERFORM pg_temp.s6_try('${qs(name)}', '${qs(stmt)}', '${expect}'); END $s6$;`
const topCnt = (name: string, query: string, expect: number) =>
  `DO $s6$ BEGIN PERFORM pg_temp.s6_count('${qs(name)}', '${qs(query)}', ${expect}); END $s6$;`
const topRows = (name: string, stmt: string, rows: number) =>
  `DO $s6$ BEGIN PERFORM pg_temp.s6_try_rows('${qs(name)}', '${qs(stmt)}', ${rows}); END $s6$;`

async function section2Relations() {
  const fkProbes = [
    // A second tenant-A ticket with NO §6 rows: the cross-tenant privacy
    // probe needs a ticket whose 1:1 slot is empty, or the unique index
    // (23505) fires before the composite FK (23503) can be observed.
    plain(`INSERT INTO public.support_tickets (id, tenant_id, ticket_ref, requester_type, requester_customer_id, subject, conversation_id) VALUES ('a6000000-0000-4000-8000-0000000000a2','${TENANT_A}','S6-A2X','customer','${CUSTOMER_A}','S6 ticket A2','${CONV_A3}');`),
    topTry("composite FK: privacy row with tenant B on tenant A ticket rejected (23503)",
      `INSERT INTO public.privacy_request_details (tenant_id, ticket_id, request_type) VALUES ('${TENANT_B}','a6000000-0000-4000-8000-0000000000a2','access')`, "23503"),
    topTry("composite FK: chargeback row cross-tenant rejected (23503)",
      `INSERT INTO public.chargeback_details (tenant_id, ticket_id) VALUES ('${TENANT_B}','${TICKET_A}')`, "23503"),
    topTry("composite FK: case-details row cross-tenant rejected (23503)",
      `INSERT INTO public.support_case_details (tenant_id, ticket_id, case_type) VALUES ('${TENANT_B}','${TICKET_A}','legal')`, "23503"),
    topTry("composite FK: DMCA strike cross-tenant rejected (23503)",
      `INSERT INTO public.dmca_strikes (tenant_id, ticket_id) VALUES ('${TENANT_B}','${TICKET_A}')`, "23503"),
    topTry("composite FK: support action cross-tenant rejected (23503)",
      `INSERT INTO public.support_actions (tenant_id, ticket_id, action_type) VALUES ('${TENANT_B}','${TICKET_A}','refund')`, "23503"),
    topTry("composite FK: support notification cross-tenant rejected (23503)",
      `INSERT INTO public.support_notifications (tenant_id, ticket_id, kind) VALUES ('${TENANT_B}','${TICKET_A}','ticket_assigned')`, "23503"),
    topTry("composite FK: channel thread bound to other tenant's conversation rejected (23503)",
      `INSERT INTO public.support_channel_threads (tenant_id, channel, thread_key, conversation_id) VALUES ('${TENANT_B}','email','s6-x-thread','${CONV_A}')`, "23503"),
    topTry("same-tenant control: privacy row on tenant B ticket accepted",
      `INSERT INTO public.privacy_request_details (tenant_id, ticket_id, request_type) VALUES ('${TENANT_B}','${TICKET_B}','deletion')`, "ok"),
    topTry("same-tenant control: channel thread on own conversation accepted",
      `INSERT INTO public.support_channel_threads (tenant_id, channel, thread_key, conversation_id) VALUES ('${TENANT_A}','email','s6-a-thread','${CONV_A2}')`, "ok"),
    // dmca_details is the documented exception: step 3 kept its plain ticket
    // FK (20261033 header), so a mismatched tenant_id is NOT FK-rejected.
    // This check pins the documented behavior; a future composite-FK fix
    // must update it deliberately.
    topTry("dmca_details: cross-tenant tenant_id NOT FK-rejected (documented plain-FK shim, 20261033)",
      `INSERT INTO public.dmca_details (tenant_id, ticket_id) VALUES ('${TENANT_B}','${TICKET_A}')`, "ok"),
    plain(`DELETE FROM public.dmca_details WHERE tenant_id = '${TENANT_B}' AND ticket_id = '${TICKET_A}';`),
    plain(`INSERT INTO public.dmca_details (id, tenant_id, ticket_id) VALUES ('a6000000-0000-4000-8000-0000000000d1','${TENANT_A}','${TICKET_A}');`),
    topTry("composite FK: counter-notice cross-tenant rejected (23503)",
      `INSERT INTO public.dmca_counter_notices (tenant_id, ticket_id, dmca_details_id) VALUES ('${TENANT_B}','${TICKET_A}','a6000000-0000-4000-8000-0000000000d1')`, "23503"),
  ]
  const holeProbes = asBlock(U_BMEM, "authenticated", [
    tryRows("control: tenant B member updates own-tenant ticket", `UPDATE public.support_tickets SET subject = 'S6 ctl' WHERE id = '${TICKET_B}'`, 1),
    tryErr("cross-tenant child write: attachment (tenant B) onto tenant A ticket denied (42501)",
      `INSERT INTO public.support_attachments (tenant_id, ticket_id, storage_key) VALUES ('${TENANT_B}','${TICKET_A}','s6/forged.txt')`, "42501"),
    tryErr("cross-tenant child write: event (tenant B) onto tenant A ticket denied (42501)",
      `INSERT INTO public.support_ticket_events (tenant_id, ticket_id, event_type) VALUES ('${TENANT_B}','${TICKET_A}','system')`, "42501"),
    tryErr("cross-tenant child write: participant (tenant B) onto tenant A ticket denied (42501)",
      `INSERT INTO public.support_ticket_participants (tenant_id, ticket_id, participant_kind) VALUES ('${TENANT_B}','${TICKET_A}','watcher')`, "42501"),
    tryErr("cross-tenant child write: link (tenant B) onto tenant A ticket denied (42501)",
      `INSERT INTO public.support_links (tenant_id, ticket_id, link_type, order_id) VALUES ('${TENANT_B}','${TICKET_A}','order',(SELECT id FROM public.commerce_orders LIMIT 1))`, "42501"),
  ])
  const control = asBlock(U_STAFF, "authenticated", [
    tryOk("control: same-tenant attachment insert allowed",
      `INSERT INTO public.support_attachments (tenant_id, ticket_id, storage_key) VALUES ('${TENANT_A}','${TICKET_A}','s6/ok.txt')`),
  ])
  await txChecks([fixturesSql(), ...fkProbes, holeProbes, control].join("\n"))
}

// ── S3b: permission vocabulary as data ─────────────────────────────────
const SECTION5_CODES = [
  "support.view", "support.reply", "support.internal_note", "support.assign",
  "support.merge", "support.delete", "support.admin", "support.dmca",
  "support.privacy", "support.export", "support.macros_manage",
  "support.confidential", "support.actions_approve",
]
async function section3Vocabulary() {
  const rows = await rawQuery(`SELECT code FROM public.support_permissions ORDER BY code`)
  const codes = rows.map((r) => String(r.code))
  eq("§5 vocabulary: exactly the 13 support.* codes are seeded",
    codes.join(","), [...SECTION5_CODES].sort().join(","))
  const [chk] = await rawQuery(
    `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'platform_module_permissions_module_code_check'`)
  const def = String(chk?.def ?? "")
  const moduleCodes: string[] = def.match(/'[a-z_]+'/g) ?? []
  check("module system: 'support' module code present in platform_module_permissions CHECK",
    moduleCodes.includes("'support'"), def.slice(0, 120))
  const STEP2_MODULE_CODES = [
    "accounting", "administration", "ai_ops", "analytics", "appointments",
    "cms", "communications", "customers", "deposits", "docs",
    "gift_cards_credits", "inventory", "invoices", "lms", "marketing",
    "orders", "payments", "policies", "products_services", "purchasing",
    "refunds_disputes", "reports", "sellers", "shipping",
    "staff_groomer_management", "support", "trust_safety",
  ]
  const missingModules = STEP2_MODULE_CODES.filter((c) => !moduleCodes.includes(`'${c}'`))
  check("module system: all 27 step-2-era module codes still present (vocabulary only grows)",
    missingModules.length === 0, `missing: ${missingModules.join(",") || "none"}`)
  info(`module vocabulary currently holds ${moduleCodes.length} codes: ${moduleCodes.join(" ")}`)
  // §18: "The §6 regulated tables additionally require support.dmca /
  // support.privacy (§5) for read AND write" — as RLS. Inspect the live
  // policies on the §6 tables for any permission term.
  const pols = await rawQuery(
    `SELECT tablename, policyname, coalesce(qual,'') AS qual, coalesce(with_check,'') AS chk
     FROM pg_policies WHERE schemaname = 'public' AND tablename IN
     ('privacy_request_details','chargeback_details','support_case_details','dmca_details','dmca_counter_notices','dmca_strikes')`)
  const gated = pols.filter((p) => /permission/i.test(`${p.qual} ${p.chk}`))
  check("§18: §6 regulated tables gated by support.dmca/support.privacy in RLS",
    gated.length > 0,
    `${pols.length} policies inspected on §6 tables, ${gated.length} reference a permission`)
  const views = await rawQuery(
    `SELECT count(*)::int AS n FROM pg_views WHERE schemaname = 'public'`)
  info(`public views total: ${views[0].n} (no §16 requester view exists — app-phase exposure contract, noted not failed)`)
}

// ── S4: visibility levels ──────────────────────────────────────────────
async function section4() {
  section("S4", "Visibility levels (public vs internal)")
  const VT = "a6000000-0000-4000-8000-0000000000a9"
  const VCONV = "a6000000-0000-4000-8000-000000000022"
  const setup = plain(`
INSERT INTO public.crm_conversations (id, tenant_id, channel, status) VALUES ('${VCONV}','${TENANT_A}','chat','open');
INSERT INTO public.support_tickets (id, tenant_id, ticket_ref, requester_type, requester_customer_id, subject, conversation_id)
VALUES ('${VT}','${TENANT_A}','S6-V1','customer','${CUSTOMER_A}','S6 visibility ticket','${VCONV}');
INSERT INTO public.crm_messages (tenant_id, conversation_id, channel, direction, status) VALUES
 ('${TENANT_A}','${VCONV}','email','inbound','received'),
 ('${TENANT_A}','${VCONV}','email','outbound','sent'),
 ('${TENANT_A}','${VCONV}','email','outbound','sent');
INSERT INTO public.crm_messages (tenant_id, conversation_id, channel, direction, status, metadata) VALUES
 ('${TENANT_A}','${VCONV}','email','outbound','sent','{"internal_note":true}'::jsonb);`)
  const mech = [
    topCnt("recount: message_count counts every conversation message",
      `SELECT message_count FROM public.support_tickets WHERE id = '${VT}'`, 4),
    topCnt("recount: internal-note messages excluded from public_reply_count",
      `SELECT public_reply_count FROM public.support_tickets WHERE id = '${VT}'`, 3),
    topTry("event inserted without visibility is accepted",
      `INSERT INTO public.support_ticket_events (tenant_id, ticket_id, event_type) VALUES ('${TENANT_A}','${VT}','system')`, "ok"),
    topCnt("event visibility defaults to 'internal'",
      `SELECT count(*) FROM public.support_ticket_events WHERE ticket_id = '${VT}' AND event_type = 'system' AND visibility = 'internal'`, 1),
    topTry("event visibility outside (internal|public) rejected (23514)",
      `INSERT INTO public.support_ticket_events (tenant_id, ticket_id, event_type, visibility) VALUES ('${TENANT_A}','${VT}','system','secret')`, "23514"),
    topTry("attachment inserted without visibility is accepted",
      `INSERT INTO public.support_attachments (tenant_id, ticket_id, storage_key) VALUES ('${TENANT_A}','${TICKET_A}','s6/default-vis.txt')`, "ok"),
    topCnt("attachment visibility defaults to 'internal'",
      `SELECT count(*) FROM public.support_attachments WHERE storage_key = 's6/default-vis.txt' AND visibility = 'internal'`, 1),
    topTry("attachment visibility outside (public|internal) rejected (23514)",
      `INSERT INTO public.support_attachments (tenant_id, ticket_id, storage_key, visibility) VALUES ('${TENANT_A}','${TICKET_A}','s6/bad-vis.txt','secret')`, "23514"),
    topTry("ticket visibility_level outside (standard|restricted|confidential) rejected (23514)",
      `UPDATE public.support_tickets SET visibility_level = 'bogus' WHERE id = '${TICKET_A}'`, "23514"),
  ]
  const confidentialize = plain(`
UPDATE public.support_tickets SET visibility_level = 'confidential' WHERE id = '${TICKET_A}';
INSERT INTO public.support_ticket_access_grants (ticket_id, grantee_tenant_id, level) VALUES ('${TICKET_A}','${TENANT_B}','view');`)
  const staffProbe = asBlock(U_STAFF, "authenticated", [
    cnt("§18 visibility_level: confidential ticket hidden from plain tenant member",
      `SELECT count(*) FROM public.support_tickets WHERE id = '${TICKET_A}'`, 0),
  ])
  const grantProbe = asBlock(U_BMEM, "authenticated", [
    cnt("§18 visibility_level: confidential ticket hidden from view-grant holder",
      `SELECT count(*) FROM public.support_tickets WHERE id = '${TICKET_A}'`, 0),
  ])
  await txChecks([fixturesSql(), setup, ...mech, confidentialize, staffProbe, grantProbe].join("\n"))
}

// ── S5: constraint battery ─────────────────────────────────────────────
const convD = (n: number) =>
  `a6000000-0000-4000-8000-00000000d${String(n).padStart(3, "0")}`
const batT = (n: number, cols: string, vals: string) =>
  `INSERT INTO public.support_tickets (tenant_id, ticket_ref, subject, conversation_id, ${cols}) VALUES ('${TENANT_A}','S6-B${n}','S6 battery','${convD(n)}', ${vals})`

const EVENT_TYPES = [
  "created", "reply", "internal_note", "status_changed", "assigned",
  "priority_changed", "category_changed", "reminder_sent", "merged",
  "dmca_updated", "system", "team_changed", "tag_changed", "field_changed",
  "requester_changed", "sla_assigned", "sla_warning", "sla_breached",
  "sla_paused", "sla_resumed", "escalated", "escalated_to_master",
  "macro_applied", "automation_fired", "action_requested", "action_approved",
  "action_executed", "follow_up_linked", "child_linked", "watcher_added",
  "attachment_added", "csat_received", "reopened", "split", "spam_flagged",
  "confidential_access", "legal_hold_set", "redacted", "access_granted",
  "access_revoked",
]
const MSG_CHANNELS = ["email", "sms", "phone", "chat", "whatsapp", "push", "in_app", "other", "web_form", "api"]
const JOB_TYPES = ["sla_sweep", "auto_close", "email_ingest_retry", "csat_dispatch", "retention", "virus_scan", "webhook_delivery"]

function loopCheck(
  name: string, values: string[], fmt: string, fixedArgs: string[],
): string {
  // The vocabulary value is bound through format(%L) inside the DO block —
  // never string-glued (a glued ' || t || ' parses as a column reference).
  const arr = values.map((v) => `'${v}'`).join(",")
  const args = [...fixedArgs.map((a) => `'${a}'`), "t"].join(", ")
  return `DO $s6$
DECLARE t text; okc int := 0; bad text := '';
BEGIN
  FOREACH t IN ARRAY ARRAY[${arr}] LOOP
    BEGIN
      EXECUTE format('${qs(fmt)}', ${args});
      okc := okc + 1;
    EXCEPTION WHEN others THEN bad := bad || t || ':' || SQLSTATE || ' ';
    END;
  END LOOP;
  INSERT INTO s6_out VALUES ('${qs(name)}', okc = ${values.length},
    'accepted ' || okc || '/${values.length} ' || bad);
END $s6$;`
}

async function section5a() {
  section("S5", "Constraint battery — tickets, events, messages, threads (steps 1–3)")
  const convLoop = plain(`DO $s6$
DECLARE i int;
BEGIN
  FOR i IN 1..20 LOOP
    INSERT INTO public.crm_conversations (id, tenant_id, channel, status)
    VALUES (('a6000000-0000-4000-8000-00000000d' || lpad(i::text, 3, '0'))::uuid, '${TENANT_A}', 'chat', 'open');
  END LOOP;
END $s6$;`)
  const identity = [
    topTry("requester identity: customer with customer id accepted",
      batT(1, "requester_type, requester_customer_id", `'customer','${CUSTOMER_A}'`), "ok"),
    topTry("requester identity: customer + staff id rejected (23514)",
      batT(2, "requester_type, requester_customer_id, requester_staff_id", `'customer','${CUSTOMER_A}','${STAFF_A}'`), "23514"),
    topTry("requester identity: customer + auth user accepted (user id unconstrained for typed requesters)",
      batT(3, "requester_type, requester_customer_id, requester_user_id", `'customer','${CUSTOMER_A}','${U_NONE}'`), "ok"),
    topTry("requester identity: employee with staff id accepted",
      batT(4, "requester_type, requester_staff_id", `'employee','${STAFF_A}'`), "ok"),
    topTry("requester identity: employee without staff id rejected (23514)",
      batT(5, "requester_type, requester_user_id", `'employee','${U_NONE}'`), "23514"),
    topTry("requester identity: seller with seller id accepted",
      batT(6, "requester_type, requester_seller_id", `'seller','${SELLER_A}'`), "ok"),
    topTry("requester identity: seller + staff id rejected (23514)",
      batT(7, "requester_type, requester_seller_id, requester_staff_id", `'seller','${SELLER_A}','${STAFF_A}'`), "23514"),
    topTry("requester identity: vet with auth user accepted",
      batT(8, "requester_type, requester_user_id", `'vet','${U_NONE}'`), "ok"),
    topTry("requester identity: vet without any identity rejected (23514)",
      batT(9, "requester_type", `'vet'`), "23514"),
    topTry("requester identity: pharmacy with auth user accepted",
      batT(10, "requester_type, requester_user_id", `'pharmacy','${U_NONE}'`), "ok"),
    topTry("requester identity: franchise with auth user accepted",
      batT(11, "requester_type, requester_user_id", `'franchise','${U_NONE}'`), "ok"),
    topTry("requester identity: external with email accepted",
      batT(12, "requester_type, requester_email", `'external','walkin@example.com'`), "ok"),
    topTry("requester identity: external with phone column accepted",
      batT(13, "requester_type, requester_phone", `'external','+15551234567'`), "ok"),
    topTry("requester identity: external with metadata phone accepted",
      batT(14, "requester_type, metadata", `'external','{"phone":"+15551234567"}'::jsonb`), "ok"),
    topTry("requester identity: external with metadata webhook source accepted",
      batT(15, "requester_type, metadata", `'external','{"source":"webhook"}'::jsonb`), "ok"),
  ]
  const ticketChecks = [
    // conv slots 19/20 are consumed by the merge fixtures below; the
    // remaining probes reuse slots deliberately through fresh refs.
    topTry("requester identity: external with no identity at all rejected (23514)",
      batT(16, "requester_type", `'external'`), "23514"),
    topTry("requester_type outside vocabulary rejected (23514)",
      batT(17, "requester_type, requester_customer_id", `'alien','${CUSTOMER_A}'`), "23514"),
    topTry("priority outside vocabulary rejected (23514)",
      `INSERT INTO public.support_tickets (tenant_id, ticket_ref, subject, conversation_id, requester_type, requester_customer_id, priority) VALUES ('${TENANT_A}','S6-B17','S6 battery','${CONV_A3}','customer','${CUSTOMER_A}','critical')`, "23514"),
    topTry("status outside vocabulary rejected (23514)",
      `INSERT INTO public.support_tickets (tenant_id, ticket_ref, subject, conversation_id, requester_type, requester_customer_id, status) VALUES ('${TENANT_A}','S6-B18','S6 battery','${CONV_A3}','customer','${CUSTOMER_A}','limbo')`, "23514"),
    topTry("csat_score above 5 rejected (23514)",
      `INSERT INTO public.support_tickets (tenant_id, ticket_ref, subject, conversation_id, requester_type, requester_customer_id, csat_score) VALUES ('${TENANT_A}','S6-B19','S6 battery','${CONV_A3}','customer','${CUSTOMER_A}',6)`, "23514"),
    topTry("csat_score below 1 rejected (23514)",
      `INSERT INTO public.support_tickets (tenant_id, ticket_ref, subject, conversation_id, requester_type, requester_customer_id, csat_score) VALUES ('${TENANT_A}','S6-B20','S6 battery','${CONV_A3}','customer','${CUSTOMER_A}',0)`, "23514"),
    topTry("duplicate ticket_ref within tenant rejected (23505)",
      `INSERT INTO public.support_tickets (tenant_id, ticket_ref, subject, conversation_id, requester_type, requester_customer_id) VALUES ('${TENANT_A}','S6-A1','S6 battery','${CONV_A3}','customer','${CUSTOMER_A}')`, "23505"),
    topTry("same ticket_ref in another tenant accepted",
      `INSERT INTO public.support_tickets (tenant_id, ticket_ref, subject, conversation_id, requester_type, requester_customer_id) VALUES ('${TENANT_B}','S6-A1','S6 battery','${CONV_B2}','customer','${CUSTOMER_A}')`, "ok"),
    topTry("conversation reuse across tickets rejected (23505)",
      `INSERT INTO public.support_tickets (tenant_id, ticket_ref, subject, conversation_id, requester_type, requester_customer_id) VALUES ('${TENANT_A}','S6-B21','S6 battery','${CONV_A}','customer','${CUSTOMER_A}')`, "23505"),
    topTry("ticket merged into itself rejected (23514)",
      `UPDATE public.support_tickets SET merged_into_id = id WHERE id = '${TICKET_A}'`, "23514"),
  ]
  const mergeFixtures = plain(`
INSERT INTO public.support_tickets (id, tenant_id, ticket_ref, requester_type, requester_customer_id, subject, conversation_id) VALUES
 ('a6000000-0000-4000-8000-0000000000f1','${TENANT_A}','S6-M1','customer','${CUSTOMER_A}','S6 merge 1','${convD(19)}'),
 ('a6000000-0000-4000-8000-0000000000f2','${TENANT_A}','S6-M2','customer','${CUSTOMER_A}','S6 merge 2','${convD(20)}');`)
  const mergeChecks = [
    topTry("merge: ticket merged into live ticket accepted",
      `UPDATE public.support_tickets SET merged_into_id = '${TICKET_A}' WHERE id = 'a6000000-0000-4000-8000-0000000000f2'`, "ok"),
    topTry("merge: merging into an already-merged ticket rejected by guard (P0001)",
      `UPDATE public.support_tickets SET merged_into_id = 'a6000000-0000-4000-8000-0000000000f2' WHERE id = 'a6000000-0000-4000-8000-0000000000f1'`, "P0001"),
  ]
  const eventChecks = [
    topTry("events: event_type outside vocabulary rejected (23514)",
      `INSERT INTO public.support_ticket_events (tenant_id, ticket_id, event_type) VALUES ('${TENANT_A}','${TICKET_A}','bogus')`, "23514"),
    loopCheck("events: all 40 event_type values accepted", EVENT_TYPES,
      `INSERT INTO public.support_ticket_events (tenant_id, ticket_id, event_type) VALUES (%L,%L,%L)`,
      [TENANT_A, TICKET_A]),
    topTry("events: actor_type outside vocabulary rejected (23514)",
      `INSERT INTO public.support_ticket_events (tenant_id, ticket_id, event_type, actor_type) VALUES ('${TENANT_A}','${TICKET_A}','system','ghost')`, "23514"),
    topTry("events: duplicate idempotency_key rejected (23505) — first insert",
      `INSERT INTO public.support_ticket_events (tenant_id, ticket_id, event_type, idempotency_key) VALUES ('${TENANT_A}','${TICKET_A}','system','s6-idem-1')`, "ok"),
    topTry("events: duplicate idempotency_key rejected (23505)",
      `INSERT INTO public.support_ticket_events (tenant_id, ticket_id, event_type, idempotency_key) VALUES ('${TENANT_A}','${TICKET_A}','reply','s6-idem-1')`, "23505"),
    topTry("events: detail-only insert accepted (mirror source)",
      `INSERT INTO public.support_ticket_events (tenant_id, ticket_id, event_type, detail) VALUES ('${TENANT_A}','${TICKET_A}','system','{"s6mark":1}'::jsonb)`, "ok"),
    topCnt("events: detail mirrored into payload",
      `SELECT count(*) FROM public.support_ticket_events WHERE ticket_id = '${TICKET_A}' AND payload @> '{"s6mark":1}'::jsonb`, 1),
    topTry("events: payload-only insert accepted (mirror source)",
      `INSERT INTO public.support_ticket_events (tenant_id, ticket_id, event_type, payload) VALUES ('${TENANT_A}','${TICKET_A}','system','{"s6mark":2}'::jsonb)`, "ok"),
    topCnt("events: payload mirrored into detail",
      `SELECT count(*) FROM public.support_ticket_events WHERE ticket_id = '${TICKET_A}' AND detail @> '{"s6mark":2}'::jsonb`, 1),
    topTry("events: UPDATE rejected by immutability trigger (P0001)",
      `UPDATE public.support_ticket_events SET detail = '{}'::jsonb WHERE id = 'a6000000-0000-4000-8000-000000000011'`, "P0001"),
    topTry("events: DELETE rejected by immutability trigger (P0001)",
      `DELETE FROM public.support_ticket_events WHERE id = 'a6000000-0000-4000-8000-000000000011'`, "P0001"),
    plain(`DO $s6$ BEGIN PERFORM set_config('app.allow_event_mutation','on',true); END $s6$;`),
    topTry("events: UPDATE allowed only with the retention hatch set",
      `UPDATE public.support_ticket_events SET detail = '{}'::jsonb WHERE id = 'a6000000-0000-4000-8000-000000000011'`, "ok"),
    plain(`DO $s6$ BEGIN PERFORM set_config('app.allow_event_mutation','off',true); END $s6$;`),
  ]
  const msg = (conv: string, channel: string, extra = "") =>
    `INSERT INTO public.crm_messages (tenant_id, conversation_id, channel, direction, status${extra ? ", " + extra.split("=")[0] : ""}) VALUES ('${TENANT_A}','${conv}','${channel}','inbound','received'${extra ? ", " + extra.split("=")[1] : ""})`
  const messageChecks = [
    topTry("messages: channel 'portal' rejected — not in the 10-value vocabulary (23514)",
      msg(CONV_A2, "portal"), "23514"),
    loopCheck("messages: all 10 channel values accepted", MSG_CHANNELS,
      `INSERT INTO public.crm_messages (tenant_id, conversation_id, channel, direction, status) VALUES (%L,%L,%L,'inbound','received')`,
      [TENANT_A, CONV_A2]),
    topTry("messages: delivery_status outside vocabulary rejected (23514)",
      `INSERT INTO public.crm_messages (tenant_id, conversation_id, channel, direction, delivery_status) VALUES ('${TENANT_A}','${CONV_A2}','email','inbound','lost')`, "23514"),
    topTry("messages: direction outside vocabulary rejected (23514)",
      `INSERT INTO public.crm_messages (tenant_id, conversation_id, channel, direction) VALUES ('${TENANT_A}','${CONV_A2}','email','sideways')`, "23514"),
    topTry("messages: status outside vocabulary rejected (23514)",
      `INSERT INTO public.crm_messages (tenant_id, conversation_id, channel, direction, status) VALUES ('${TENANT_A}','${CONV_A2}','email','inbound','bogus')`, "23514"),
    topTry("idempotent ingest: first (tenant, channel, external id) accepted",
      `INSERT INTO public.crm_messages (tenant_id, conversation_id, channel, direction, status, external_message_id) VALUES ('${TENANT_A}','${CONV_A3}','email','inbound','received','s6-ext-1')`, "ok"),
    topTry("idempotent ingest: duplicate (tenant, channel, external id) rejected (23505)",
      `INSERT INTO public.crm_messages (tenant_id, conversation_id, channel, direction, status, external_message_id) VALUES ('${TENANT_A}','${CONV_A3}','email','inbound','received','s6-ext-1')`, "23505"),
    topTry("idempotent ingest: same external id on another channel accepted",
      `INSERT INTO public.crm_messages (tenant_id, conversation_id, channel, direction, status, external_message_id) VALUES ('${TENANT_A}','${CONV_A3}','sms','inbound','received','s6-ext-1')`, "ok"),
    topTry("idempotent ingest: same external id in another tenant accepted",
      `INSERT INTO public.crm_messages (tenant_id, conversation_id, channel, direction, status, external_message_id) VALUES ('${TENANT_B}','${CONV_B}','email','inbound','received','s6-ext-1')`, "ok"),
  ]
  const threadChecks = [
    topTry("channel threads: first (tenant, channel, thread_key) accepted",
      `INSERT INTO public.support_channel_threads (tenant_id, channel, thread_key, conversation_id) VALUES ('${TENANT_A}','email','s6-key-1','${CONV_A3}')`, "ok"),
    topTry("channel threads: duplicate (tenant, channel, thread_key) rejected (23505)",
      `INSERT INTO public.support_channel_threads (tenant_id, channel, thread_key, conversation_id) VALUES ('${TENANT_A}','email','s6-key-1','${CONV_A3}')`, "23505"),
    topTry("channel threads: channel outside vocabulary rejected (23514)",
      `INSERT INTO public.support_channel_threads (tenant_id, channel, thread_key, conversation_id) VALUES ('${TENANT_A}','smoke_signal','s6-key-2','${CONV_A3}')`, "23514"),
  ]
  await txChecks([
    fixturesSql(), convLoop, ...identity, ...ticketChecks,
    mergeFixtures, ...mergeChecks, ...eventChecks, ...messageChecks, ...threadChecks,
  ].join("\n"))
}

async function section5b() {
  section("S5b", "Constraint battery — §6 cases, actions, jobs, contacts, config (steps 2–4)")
  const TEAM = "a6000000-0000-4000-8000-0000000000e7"
  const DMCA_D1 = "a6000000-0000-4000-8000-0000000000d1"
  const setup = plain(`
INSERT INTO public.dmca_details (id, tenant_id, ticket_id) VALUES ('${DMCA_D1}','${TENANT_A}','${TICKET_A}');
INSERT INTO public.support_teams (id, tenant_id, scope, code, name) VALUES ('${TEAM}','${TENANT_A}','tenant','s6-bat-team','S6 Battery Team');
INSERT INTO public.support_contacts (id, tenant_id, email_normalized) VALUES
 ('a6000000-0000-4000-8000-000000000cc1','${TENANT_A}','s6-c1@example.com'),
 ('a6000000-0000-4000-8000-000000000cc2','${TENANT_A}','s6-c2@example.com'),
 ('a6000000-0000-4000-8000-000000000cc3','${TENANT_A}','s6-c3@example.com');`)
  const cases = [
    topTry("privacy: second 1:1 row on same ticket rejected (23505)",
      `INSERT INTO public.privacy_request_details (tenant_id, ticket_id, request_type) VALUES ('${TENANT_A}','${TICKET_A}','deletion')`, "23505"),
    topTry("privacy: request_type outside vocabulary rejected (23514)",
      `INSERT INTO public.privacy_request_details (tenant_id, ticket_id, request_type) VALUES ('${TENANT_B}','${TICKET_B}','bogus')`, "23514"),
    topTry("chargeback: first 1:1 row accepted",
      `INSERT INTO public.chargeback_details (tenant_id, ticket_id) VALUES ('${TENANT_A}','${TICKET_A}')`, "ok"),
    topTry("chargeback: second 1:1 row rejected (23505)",
      `INSERT INTO public.chargeback_details (tenant_id, ticket_id) VALUES ('${TENANT_A}','${TICKET_A}')`, "23505"),
    topTry("case details: first 1:1 row accepted",
      `INSERT INTO public.support_case_details (tenant_id, ticket_id, case_type) VALUES ('${TENANT_A}','${TICKET_A}','legal')`, "ok"),
    topTry("case details: second 1:1 row rejected (23505)",
      `INSERT INTO public.support_case_details (tenant_id, ticket_id, case_type) VALUES ('${TENANT_A}','${TICKET_A}','legal')`, "23505"),
    topTry("case details: case_type outside vocabulary rejected (23514)",
      `INSERT INTO public.support_case_details (tenant_id, ticket_id, case_type) VALUES ('${TENANT_B}','${TICKET_B}','bogus')`, "23514"),
    topTry("dmca: second details row on same ticket rejected (23505)",
      `INSERT INTO public.dmca_details (tenant_id, ticket_id) VALUES ('${TENANT_A}','${TICKET_A}')`, "23505"),
    topTry("dmca: signature_kind outside vocabulary rejected (23514)",
      `INSERT INTO public.dmca_details (tenant_id, ticket_id, signature_kind) VALUES ('${TENANT_B}','${TICKET_B}','wax_seal')`, "23514"),
    topTry("dmca: workflow_status outside vocabulary rejected (23514)",
      `INSERT INTO public.dmca_details (tenant_id, ticket_id, workflow_status) VALUES ('${TENANT_B}','${TICKET_B}','bogus')`, "23514"),
    topTry("dmca: notice_kind outside vocabulary rejected (23514)",
      `INSERT INTO public.dmca_details (tenant_id, ticket_id, notice_kind) VALUES ('${TENANT_B}','${TICKET_B}','bogus')`, "23514"),
    topTry("dmca: valid details row accepted",
      `INSERT INTO public.dmca_details (tenant_id, ticket_id) VALUES ('${TENANT_B}','${TICKET_B}')`, "ok"),
    topTry("dmca strikes: valid row accepted",
      `INSERT INTO public.dmca_strikes (tenant_id, ticket_id) VALUES ('${TENANT_A}','${TICKET_A}')`, "ok"),
    topTry("dmca strikes: status outside vocabulary rejected (23514)",
      `INSERT INTO public.dmca_strikes (tenant_id, ticket_id, status) VALUES ('${TENANT_A}','${TICKET_B}','eternal')`, "23514"),
    topTry("dmca counter-notice: valid row accepted",
      `INSERT INTO public.dmca_counter_notices (tenant_id, ticket_id, dmca_details_id) VALUES ('${TENANT_A}','${TICKET_A}','${DMCA_D1}')`, "ok"),
    topTry("takedown log: insert accepted",
      `INSERT INTO public.dmca_takedown_log (id, tenant_id, ticket_id, action) VALUES ('a6000000-0000-4000-8000-000000000021','${TENANT_A}','${TICKET_A}','notice_received')`, "ok"),
    topTry("takedown log: UPDATE rejected by immutability trigger (P0001)",
      `UPDATE public.dmca_takedown_log SET action = 'edited' WHERE id = 'a6000000-0000-4000-8000-000000000021'`, "P0001"),
    topTry("takedown log: DELETE rejected by immutability trigger (P0001)",
      `DELETE FROM public.dmca_takedown_log WHERE id = 'a6000000-0000-4000-8000-000000000021'`, "P0001"),
    plain(`DO $s6$ BEGIN PERFORM set_config('app.allow_takedown_log_mutation','on',true); END $s6$;`),
    topTry("takedown log: UPDATE allowed only with the retention hatch set",
      `UPDATE public.dmca_takedown_log SET action = 'notice_received' WHERE id = 'a6000000-0000-4000-8000-000000000021'`, "ok"),
    plain(`DO $s6$ BEGIN PERFORM set_config('app.allow_takedown_log_mutation','off',true); END $s6$;`),
  ]
  const actionsJobs = [
    topTry("actions: first row with idempotency key accepted",
      `INSERT INTO public.support_actions (tenant_id, ticket_id, action_type, idempotency_key) VALUES ('${TENANT_A}','${TICKET_A}','refund','s6-act-1')`, "ok"),
    topTry("actions: duplicate idempotency key in tenant rejected (23505)",
      `INSERT INTO public.support_actions (tenant_id, ticket_id, action_type, idempotency_key) VALUES ('${TENANT_A}','${TICKET_A}','refund','s6-act-1')`, "23505"),
    topTry("actions: same idempotency key in another tenant accepted",
      `INSERT INTO public.support_actions (tenant_id, ticket_id, action_type, idempotency_key) VALUES ('${TENANT_B}','${TICKET_B}','refund','s6-act-1')`, "ok"),
    topTry("actions: status outside vocabulary rejected (23514)",
      `INSERT INTO public.support_actions (tenant_id, ticket_id, action_type, status) VALUES ('${TENANT_B}','${TICKET_B}','refund','vanished')`, "23514"),
    topTry("jobs: type outside vocabulary rejected (23514)",
      `INSERT INTO public.support_jobs (tenant_id, type) VALUES ('${TENANT_A}','bogus')`, "23514"),
    topTry("jobs: status outside vocabulary rejected (23514)",
      `INSERT INTO public.support_jobs (tenant_id, type, status) VALUES ('${TENANT_A}','retention','vanished')`, "23514"),
    loopCheck("jobs: all 7 job types accepted", JOB_TYPES,
      `INSERT INTO public.support_jobs (tenant_id, type) VALUES (%L,%L)`,
      [TENANT_A]),
    topTry("notifications: channel 'sms' rejected (23514)",
      `INSERT INTO public.support_notifications (tenant_id, kind, channel) VALUES ('${TENANT_A}','ticket_assigned','sms')`, "23514"),
    topTry("notifications: channel 'email' accepted",
      `INSERT INTO public.support_notifications (tenant_id, kind, channel) VALUES ('${TENANT_A}','ticket_assigned','email')`, "ok"),
    topTry("notification prefs: channel 'sms' rejected (23514)",
      `INSERT INTO public.support_notification_prefs (tenant_id, staff_id, event_kind, channel) VALUES ('${TENANT_A}','${STAFF_A}','ticket_assigned','sms')`, "23514"),
  ]
  const children = [
    topTry("attachments: scan_status outside vocabulary rejected (23514)",
      `INSERT INTO public.support_attachments (tenant_id, ticket_id, storage_key, scan_status) VALUES ('${TENANT_A}','${TICKET_A}','s6/b1','radioactive')`, "23514"),
    topTry("attachments: sha256 of wrong length rejected (23514)",
      `INSERT INTO public.support_attachments (tenant_id, ticket_id, storage_key, sha256) VALUES ('${TENANT_A}','${TICKET_A}','s6/b2','${"a".repeat(63)}')`, "23514"),
    topTry("attachments: negative size_bytes rejected (23514)",
      `INSERT INTO public.support_attachments (tenant_id, ticket_id, storage_key, size_bytes) VALUES ('${TENANT_A}','${TICKET_A}','s6/b3',-1)`, "23514"),
    topTry("participants: participant_kind outside vocabulary rejected (23514)",
      `INSERT INTO public.support_ticket_participants (tenant_id, ticket_id, participant_kind) VALUES ('${TENANT_A}','${TICKET_A}','bogus')`, "23514"),
    topTry("participants: 'watcher' accepted",
      `INSERT INTO public.support_ticket_participants (tenant_id, ticket_id, participant_kind) VALUES ('${TENANT_A}','${TICKET_A}','watcher')`, "ok"),
    topTry("relations: relation_type outside vocabulary rejected (23514)",
      `INSERT INTO public.support_ticket_relations (tenant_id, ticket_id, related_ticket_id, relation_type) VALUES ('${TENANT_A}','${TICKET_A}','${TICKET_B}','married')`, "23514"),
    topTry("relations: valid relation accepted",
      `INSERT INTO public.support_ticket_relations (tenant_id, ticket_id, related_ticket_id, relation_type) VALUES ('${TENANT_A}','${TICKET_A}','${TICKET_B}','related')`, "ok"),
    topTry("relations: duplicate (ticket, related, type) rejected (23505)",
      `INSERT INTO public.support_ticket_relations (tenant_id, ticket_id, related_ticket_id, relation_type) VALUES ('${TENANT_A}','${TICKET_A}','${TICKET_B}','related')`, "23505"),
    topTry("relations: self-relation rejected (23514)",
      `INSERT INTO public.support_ticket_relations (tenant_id, ticket_id, related_ticket_id, relation_type) VALUES ('${TENANT_A}','${TICKET_A}','${TICKET_A}','duplicate_of')`, "23514"),
    topTry("links: type/FK mismatch (order without order_id) rejected (23514)",
      `INSERT INTO public.support_links (tenant_id, ticket_id, link_type, payment_id) VALUES ('${TENANT_A}','${TICKET_A}','order',(SELECT id FROM public.commerce_payments LIMIT 1))`, "23514"),
    topTry("links: two target FKs set rejected (23514)",
      `INSERT INTO public.support_links (tenant_id, ticket_id, link_type, order_id, payment_id) VALUES ('${TENANT_A}','${TICKET_A}','order',(SELECT id FROM public.commerce_orders LIMIT 1),(SELECT id FROM public.commerce_payments LIMIT 1))`, "23514"),
    topTry("links: exactly-one-FK order link accepted",
      `INSERT INTO public.support_links (tenant_id, ticket_id, link_type, order_id) VALUES ('${TENANT_A}','${TICKET_A}','order',(SELECT id FROM public.commerce_orders LIMIT 1))`, "ok"),
    topTry("access grants: level outside (view|collaborate) rejected (23514)",
      `INSERT INTO public.support_ticket_access_grants (ticket_id, grantee_tenant_id, level) VALUES ('${TICKET_B}','${TENANT_A}','owner')`, "23514"),
  ]
  const contactsConfig = [
    topTry("contacts: merge into self rejected (23514)",
      `UPDATE public.support_contacts SET merged_into_id = id WHERE id = 'a6000000-0000-4000-8000-000000000cc1'`, "23514"),
    topTry("contacts: first merge accepted",
      `UPDATE public.support_contacts SET merged_into_id = 'a6000000-0000-4000-8000-000000000cc3' WHERE id = 'a6000000-0000-4000-8000-000000000cc2'`, "ok"),
    topTry("contacts: merge chain rejected by guard (P0001)",
      `UPDATE public.support_contacts SET merged_into_id = 'a6000000-0000-4000-8000-000000000cc2' WHERE id = 'a6000000-0000-4000-8000-000000000cc1'`, "P0001"),
    topTry("contacts: duplicate (tenant, email) identity rejected (23505)",
      `INSERT INTO public.support_contacts (tenant_id, email_normalized) VALUES ('${TENANT_A}','s6-c1@example.com')`, "23505"),
    topTry("organizations: org_type outside vocabulary rejected (23514)",
      `INSERT INTO public.support_organizations (tenant_id, org_type, name) VALUES ('${TENANT_A}','bogus','S6 Org')`, "23514"),
    topTry("organizations: 'pharmacy' accepted",
      `INSERT INTO public.support_organizations (tenant_id, org_type, name) VALUES ('${TENANT_A}','pharmacy','S6 Org')`, "ok"),
    topTry("config scope: tenant scope without tenant_id rejected (23514)",
      `INSERT INTO public.support_business_hours (scope, name) VALUES ('tenant','S6 bad scope')`, "23514"),
    topTry("config scope: master scope with tenant_id rejected (23514)",
      `INSERT INTO public.support_business_hours (tenant_id, scope, name) VALUES ('${TENANT_A}','master','S6 bad scope')`, "23514"),
    topTry("sla policies: negative first_response_minutes rejected (23514)",
      `INSERT INTO public.support_sla_policies (tenant_id, scope, name, first_response_minutes) VALUES ('${TENANT_A}','tenant','S6 bad sla',-5)`, "23514"),
    topTry("automations: trigger_event outside vocabulary rejected (23514)",
      `INSERT INTO public.support_automations (tenant_id, scope, name, trigger_event) VALUES ('${TENANT_A}','tenant','S6 bad auto','smoke_signal')`, "23514"),
    topTry("templates: channel outside vocabulary rejected (23514)",
      `INSERT INTO public.support_templates (tenant_id, scope, code, name, body, channel) VALUES ('${TENANT_A}','tenant','s6_bad','S6 bad tpl','body','pigeon')`, "23514"),
    topTry("channels: code outside vocabulary rejected (23514)",
      `INSERT INTO public.support_channels (tenant_id, scope, code, name) VALUES ('${TENANT_A}','tenant','telegraph','S6 Telegraph')`, "23514"),
    topTry("channels: negative reopen_window_days rejected (23514)",
      `INSERT INTO public.support_channels (tenant_id, scope, code, name, reopen_window_days) VALUES ('${TENANT_A}','tenant','email','S6 Email',-1)`, "23514"),
    topTry("report rollups: grain 'team' without team_id rejected (23514)",
      `INSERT INTO public.support_report_daily (tenant_id, rollup_date, grain) VALUES ('${TENANT_A}','2026-10-01','team')`, "23514"),
    topTry("report rollups: grain 'total' with team_id rejected (23514)",
      `INSERT INTO public.support_report_daily (tenant_id, rollup_date, grain, team_id) VALUES ('${TENANT_A}','2026-10-01','total','${TEAM}')`, "23514"),
    topTry("report rollups: clean 'total' grain accepted",
      `INSERT INTO public.support_report_daily (tenant_id, rollup_date, grain) VALUES ('${TENANT_A}','2026-10-01','total')`, "ok"),
    topTry("team members: negative max_concurrent rejected (23514)",
      `INSERT INTO public.support_team_members (tenant_id, team_id, staff_id, max_concurrent) VALUES ('${TENANT_A}','${TEAM}','${STAFF_A}',-1)`, "23514"),
    topTry("team members: valid row accepted",
      `INSERT INTO public.support_team_members (tenant_id, team_id, staff_id, max_concurrent) VALUES ('${TENANT_A}','${TEAM}','${STAFF_A}',3)`, "ok"),
    topTry("staff skills: level above 5 rejected (23514)",
      `INSERT INTO public.support_staff_skills (tenant_id, staff_id, skill_code, level) VALUES ('${TENANT_A}','${STAFF_A}','s6-skill',6)`, "23514"),
    topTry("staff skills: level below 1 rejected (23514)",
      `INSERT INTO public.support_staff_skills (tenant_id, staff_id, skill_code, level) VALUES ('${TENANT_A}','${STAFF_A}','s6-skill',0)`, "23514"),
    topTry("ticket counters: negative last_ref rejected (23514)",
      `INSERT INTO public.support_ticket_counters (tenant_id, last_ref) VALUES ('00000000-0000-0000-0000-000000000001',-1)`, "23514"),
  ]
  await txChecks([fixturesSql(), setup, ...cases, ...actionsJobs, ...children, ...contactsConfig].join("\n"))
}

// ── S6: SLA fixtures (expected values computed independently) ──────────
function fakeTicket(over: Record<string, unknown> = {}): SupportTicketRow {
  return {
    id: "a6000000-0000-4000-8000-000000000051",
    tenant_id: TENANT_A,
    ticket_ref: "S6-FAKE-1",
    requester_type: "customer",
    requester_customer_id: CUSTOMER_A,
    requester_staff_id: null,
    requester_seller_id: null,
    requester_user_id: null,
    requester_name: "Pat Probe",
    requester_email: "pat@example.com",
    subject: "S6 fake ticket",
    category: "general",
    status: "open",
    priority: "normal",
    source_channel: "email",
    ticket_type: "question",
    severity_impact: null,
    visibility_level: "standard",
    tags: [],
    assigned_staff_id: null,
    assigned_team_id: null,
    pending_reason: null,
    on_hold: false,
    spam_flag: false,
    reopened_count: 0,
    reopened_at: null,
    csat_score: null,
    message_count: 0,
    public_reply_count: 0,
    time_spent_seconds: 0,
    first_public_reply_at: null,
    last_requester_reply_at: null,
    last_message_at: null,
    first_response_due_at: null,
    next_reply_due_at: null,
    resolution_due_at: null,
    first_response_breached_at: null,
    resolution_breached_at: null,
    sla_policy_id: null,
    business_hours_id: null,
    created_at: "2026-10-12T14:00:00Z",
    updated_at: "2026-10-12T14:00:00Z",
    resolved_at: null,
    closed_at: null,
    deleted_at: null,
    merged_into_id: null,
    metadata: null,
    ...over,
  } as SupportTicketRow
}

function section6() {
  section("S6", "SLA fixtures — timezones, DST, holidays, pauses (hand-computed expectations)")
  const CT = "America/Chicago"
  const mf = (tz: string): BusinessHoursDef => ({
    timezone: tz,
    schedule: { mon: [[9, 17]], tue: [[9, 17]], wed: [[9, 17]], thu: [[9, 17]], fri: [[9, 17]] },
  })
  const chicagoMF = mf(CT)
  const none = new Set<string>()
  const wd = (iso: string, tz: string) =>
    new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(new Date(iso))

  // Weekday guards — if these fail, the calendar math below is not trusted.
  eq("guard: 2026-10-12 is a Monday (Chicago)", wd("2026-10-12T14:00:00Z", CT), "Mon")
  eq("guard: 2026-03-07 is a Saturday (Chicago)", wd("2026-03-07T22:00:00Z", CT), "Sat")
  eq("guard: 2026-03-08 is a Sunday (Chicago, DST spring-forward)", wd("2026-03-08T15:00:00Z", CT), "Sun")
  eq("guard: 2026-10-31 is a Saturday (Chicago)", wd("2026-10-31T21:00:00Z", CT), "Sat")
  eq("guard: 2026-11-01 is a Sunday (Chicago, DST fall-back)", wd("2026-11-01T16:00:00Z", CT), "Sun")
  eq("guard: 2026-10-16 is a Friday (Chicago)", wd("2026-10-16T21:00:00Z", CT), "Fri")
  eq("guard: 2026-10-19 is a Monday (Chicago)", wd("2026-10-19T15:00:00Z", CT), "Mon")

  eq("F1 plain week: Mon 09:00 CT → Wed 12:00 CT = 1140 business min (480+480+180)",
    businessMinutesBetween(new Date("2026-10-12T14:00:00Z"), new Date("2026-10-14T17:00:00Z"), chicagoMF, none), 1140)
  eq("F2 weekend skip: Fri 16:00 CT → Mon 10:00 CT = 120 business min (60+60)",
    businessMinutesBetween(new Date("2026-10-16T21:00:00Z"), new Date("2026-10-19T15:00:00Z"), chicagoMF, none), 120)
  eq("F3 holiday: Mon 09:00 CT → Wed 09:00 CT with Tue 2026-10-13 a holiday = 480 business min",
    businessMinutesBetween(new Date("2026-10-12T14:00:00Z"), new Date("2026-10-14T14:00:00Z"), chicagoMF, new Set(["2026-10-13"])), 480)

  const weekend: BusinessHoursDef = { timezone: CT, schedule: { sat: [[9, 17]], sun: [[9, 17]] } }
  eq("F4 DST spring-forward: Sat 16:00 CST → Sun 10:00 CDT = 120 business min (fixed-offset math gives 60)",
    businessMinutesBetween(new Date("2026-03-07T22:00:00Z"), new Date("2026-03-08T15:00:00Z"), weekend, none), 120)
  eq("F4b addBusinessMinutes across spring-forward: Sat 16:30 CST + 120 → Sun 10:30 CDT",
    addBusinessMinutes(new Date("2026-03-07T22:30:00Z"), 120, weekend, none).toISOString(), "2026-03-08T15:30:00.000Z")

  const daily: BusinessHoursDef = {
    timezone: CT,
    schedule: { sun: [[9, 17]], mon: [[9, 17]], tue: [[9, 17]], wed: [[9, 17]], thu: [[9, 17]], fri: [[9, 17]], sat: [[9, 17]] },
  }
  eq("F5 DST fall-back: Sat 16:00 CDT → Sun 10:00 CST = 120 business min (naive math gives 180)",
    businessMinutesBetween(new Date("2026-10-31T21:00:00Z"), new Date("2026-11-01T16:00:00Z"), daily, none), 120)

  eq("F7 timezone contrast: 13:00Z→15:00Z on a Monday = 60 business min in Chicago",
    businessMinutesBetween(new Date("2026-10-12T13:00:00Z"), new Date("2026-10-12T15:00:00Z"), chicagoMF, none), 60)
  eq("F7 timezone contrast: same instants = 120 business min in New York",
    businessMinutesBetween(new Date("2026-10-12T13:00:00Z"), new Date("2026-10-12T15:00:00Z"), mf("America/New_York"), none), 120)

  eq("F8 addBusinessMinutes + holiday: Mon 16:00 CT + 120 (Tue holiday) → Wed 10:00 CT",
    addBusinessMinutes(new Date("2026-10-12T21:00:00Z"), 120, chicagoMF, new Set(["2026-10-13"])).toISOString(),
    "2026-10-14T15:00:00.000Z")

  check("isWithinBusinessHours: Saturday noon CT is outside a Mon–Fri calendar",
    isWithinBusinessHours(new Date("2026-10-17T17:00:00Z"), chicagoMF, none) === false)
  check("isWithinBusinessHours: Monday 09:00 CT exactly is inside (start inclusive)",
    isWithinBusinessHours(new Date("2026-10-12T14:00:00Z"), chicagoMF, none) === true)
  check("isWithinBusinessHours: Monday 17:00 CT exactly is outside (end exclusive)",
    isWithinBusinessHours(new Date("2026-10-12T22:00:00Z"), chicagoMF, none) === false)

  const bizPolicy: SlaPolicyRow = {
    id: "s6-policy", first_response_minutes: 60, next_reply_minutes: null,
    resolution_minutes: 480, uses_business_hours: true, business_hours_id: "s6-hours",
  }
  const dues = computeDueDates(bizPolicy, new Date("2026-10-16T21:30:00Z"), chicagoMF, none)
  eq("due dates: first response from Fri 16:30 CT + 60 business min → Mon 09:30 CT",
    dues.firstResponseDueAt, "2026-10-19T14:30:00.000Z")
  eq("due dates: resolution from Fri 16:30 CT + 480 business min → Mon 16:30 CT",
    dues.resolutionDueAt, "2026-10-19T21:30:00.000Z")

  // F6 — pause intervals on the wall-clock basis.
  const wallPolicy: SlaPolicyRow = {
    id: "s6-policy-wall", first_response_minutes: null, next_reply_minutes: null,
    resolution_minutes: 600, uses_business_hours: false, business_hours_id: null,
  }
  const now = new Date("2026-10-12T20:00:00Z")
  const t1 = fakeTicket({
    created_at: "2026-10-12T14:00:00Z", updated_at: "2026-10-12T20:00:00Z",
    resolution_due_at: "2026-10-13T00:00:00Z", status: "open", on_hold: false,
  })
  const ev1 = [
    { event_type: "sla_paused", created_at: "2026-10-12T16:00:00Z" },
    { event_type: "sla_resumed", created_at: "2026-10-12T19:00:00Z" },
  ]
  const intervals = derivePauseIntervals(t1, ev1)
  eq("F6 pauses: one closed pause interval derived", intervals.length, 1)
  eq("F6 pauses: interval start", intervals[0]?.start.toISOString(), "2026-10-12T16:00:00.000Z")
  eq("F6 pauses: interval end", intervals[0]?.end?.toISOString(), "2026-10-12T19:00:00.000Z")
  const eval1 = evaluateTicketSla(t1, wallPolicy, null, none, ev1, now)
  eq("F6 pauses: resolution elapsed = 360 wall − 180 paused = 180", eval1.resolution.elapsedMinutes, 180)
  eq("F6 pauses: resolution remaining = 600 − 180 = 420", eval1.resolution.remainingMinutes, 420)
  eq("F6 pauses: clock state with 420 min remaining", eval1.resolution.state, "ok")
  check("F6 pauses: ticket not currently paused after resume", eval1.pausedNow === false)

  const t2 = fakeTicket({
    created_at: "2026-10-12T14:00:00Z", updated_at: "2026-10-12T18:00:00Z",
    resolution_due_at: "2026-10-13T00:00:00Z", status: "pending", on_hold: false,
  })
  const eval2 = evaluateTicketSla(t2, wallPolicy, null, none, [], now)
  eq("F6 open pause: elapsed = 360 wall − 120 open pause = 240", eval2.resolution.elapsedMinutes, 240)
  eq("F6 open pause: remaining = 600 − 240 = 360", eval2.resolution.remainingMinutes, 360)
  eq("F6 open pause: clock state is 'paused'", eval2.resolution.state, "paused")
  check("F6 open pause: pausedNow is true (pending status opens a pause at updated_at)", eval2.pausedNow === true)
}

// ── S7: engine smoke (probe + delete on the master tenant) ────────────
async function section7(convs: string[]) {
  section("S7", "Engine smoke — routing, automations, macros/templates, escalation, reporting")
  const newConv = async (): Promise<string> => {
    const [r] = await q(
      `INSERT INTO public.crm_conversations (tenant_id, channel, status) VALUES ($1,'chat','open') RETURNING id`,
      [TENANT_A])
    const id = String((r as Record<string, unknown>).id)
    convs.push(id)
    return id
  }

  // Routing ────────────────────────────────────────────────────────────
  const [teamX] = await q(
    `INSERT INTO public.support_teams (tenant_id, scope, code, name) VALUES ($1,'tenant','s6-team-x','S6 Team X') RETURNING id`,
    [TENANT_A]) as Record<string, unknown>[]
  const [teamY] = await q(
    `INSERT INTO public.support_teams (tenant_id, scope, code, name) VALUES ($1,'tenant','s6-team-y','S6 Team Y') RETURNING id`,
    [TENANT_A]) as Record<string, unknown>[]
  const [rule1] = await q(
    `INSERT INTO public.support_routing_rules (tenant_id, scope, name, rule_order, conditions, target_team_id, set_priority, is_active)
     VALUES ($1,'tenant','S6 billing route',1,'{"field":"category","op":"eq","value":"billing"}'::jsonb,$2,'high',true) RETURNING id`,
    [TENANT_A, teamX.id]) as Record<string, unknown>[]
  await q(
    `INSERT INTO public.support_routing_rules (tenant_id, scope, name, rule_order, conditions, target_team_id, is_active)
     VALUES ($1,'tenant','S6 catch-all',2,'{"all":[]}'::jsonb,$2,true)`,
    [TENANT_A, teamY.id])
  const dBilling = await routeTicket(db, TENANT_A, fakeTicket({ category: "billing" }))
  eq("routing: billing ticket matched by rule (source)", dBilling.source, "rule")
  eq("routing: billing ticket matched rule 1", dBilling.matchedRuleId, String(rule1.id))
  eq("routing: billing ticket routed to team X", dBilling.teamId, String(teamX.id))
  eq("routing: billing ticket priority raised by rule", dBilling.priority, "high")
  const dGeneral = await routeTicket(db, TENANT_A, fakeTicket({ category: "general" }))
  eq("routing: general ticket falls to the catch-all rule's team", dGeneral.teamId, String(teamY.id))
  await q(`DELETE FROM public.support_routing_rules WHERE name LIKE 'S6 %'`)
  const dNone = await routeTicket(db, TENANT_A, fakeTicket({ category: "billing" }))
  check("routing: with no rules, decision is not rule-sourced (category defaults are NULL on seeds)",
    dNone.source !== "rule", `source=${dNone.source}`)
  eq("routing: with no rules and NULL category defaults, no team assigned", dNone.teamId, null)

  // Automations (caller-level dry run = pure preview) ─────────────────
  const [auto] = await q(
    `INSERT INTO public.support_automations (tenant_id, scope, name, trigger_event, conditions, actions, is_active)
     VALUES ($1,'tenant','S6 billing tagger','ticket_created','{"field":"category","op":"eq","value":"billing"}'::jsonb,'[{"type":"add_tags","tags":["s6-vip"]}]'::jsonb,true) RETURNING id`,
    [TENANT_A]) as Record<string, unknown>[]
  const runHit = await runAutomations(db, TENANT_A, "ticket_created",
    fakeTicket({ category: "billing" }), { dryRun: true, now: new Date() })
  check("automations: dry run not halted", runHit.halted === false, runHit.haltReason ?? "")
  eq("automations: billing ticket matches the tagger",
    runHit.runs.find((r) => r.automationId === String(auto.id))?.matched, true)
  const runMiss = await runAutomations(db, TENANT_A, "ticket_created",
    fakeTicket({ category: "general" }), { dryRun: true, now: new Date() })
  eq("automations: general ticket does not match the tagger",
    runMiss.runs.find((r) => r.automationId === String(auto.id))?.matched, false)
  await q(
    `INSERT INTO public.support_automations (tenant_id, scope, name, trigger_event, conditions, actions, is_active, kill_switch)
     VALUES ($1,'tenant','S6 kill switch','ticket_created','{"all":[]}'::jsonb,'[]'::jsonb,true,true)`,
    [TENANT_A])
  const runHalted = await runAutomations(db, TENANT_A, "ticket_created",
    fakeTicket({ category: "billing" }), { dryRun: true, now: new Date() })
  check("automations: an engaged kill switch halts all runs", runHalted.halted === true)
  const [evCount] = await q(
    `SELECT count(*)::int AS n FROM public.support_ticket_events WHERE tenant_id = $1`, [TENANT_A]) as Record<string, unknown>[]
  eq("automations: caller-level dry runs wrote zero events", Number(evCount.n), 0)

  // Macros + templates ─────────────────────────────────────────────────
  const [canned] = await q(
    `INSERT INTO public.support_canned_replies (tenant_id, scope, title, body)
     VALUES ($1,'tenant','S6 greeting','Hello {{requester.name}}, your ticket {{ticket.ref}} is with us.') RETURNING id`,
    [TENANT_A]) as Record<string, unknown>[]
  const expanded = await expandCannedReply(db, TENANT_A, String(canned.id),
    fakeTicket({ ticket_ref: "S6-ESC-1", requester_name: "Pat Probe" }), {})
  eq("macros: canned reply renders ticket + requester variables",
    expanded?.body, "Hello Pat Probe, your ticket S6-ESC-1 is with us.")
  eq("macros: no signature appended without a staff context", expanded?.signatureApplied, false)
  const rendered = renderTemplateString("Ref {{ticket.ref}} / {{missing.path}}",
    buildRenderContext(fakeTicket({ ticket_ref: "S6-ESC-1" })))
  eq("templates: renderTemplateString substitutes and blanks missing paths", rendered.text, "Ref S6-ESC-1 / ")
  eq("templates: missing paths are reported", rendered.missing.join(","), "missing.path")
  await q(
    `INSERT INTO public.support_templates (tenant_id, scope, code, name, subject, body, channel, locale)
     VALUES (NULL,'master','s6_smoke','S6 Smoke','Master subject','Master body','email','en-US'),
            ($1,'tenant','s6_smoke','S6 Smoke','Tenant subject','Tenant body','email','en-US')`,
    [TENANT_A])
  const resTenant = await resolveTemplate(db, TENANT_A, "s6_smoke")
  eq("templates: tenant override beats master at the same locale", resTenant?.row.subject, "Tenant subject")
  eq("templates: resolution reports the tenant scope", resTenant?.resolvedScope, "tenant")
  await q(
    `UPDATE public.support_templates SET locked = true WHERE code = 's6_smoke' AND scope = 'master'`)
  const resLocked = await resolveTemplate(db, TENANT_A, "s6_smoke")
  eq("templates: a locked master row removes tenant rows from contention", resLocked?.row.subject, "Master subject")
  eq("templates: locked resolution reports the master scope", resLocked?.resolvedScope, "master")

  // Escalation ─────────────────────────────────────────────────────────
  const escConv = await newConv()
  const [escTicket] = await q(
    `INSERT INTO public.support_tickets (tenant_id, ticket_ref, requester_type, requester_customer_id, subject, conversation_id, category, status, priority, resolution_due_at)
     VALUES ($1,'S6-ESC-1','customer',$2,'S6 escalation probe',$3,'general','open','normal', now() + interval '10 minutes') RETURNING id`,
    [TENANT_A, CUSTOMER_A, escConv]) as Record<string, unknown>[]
  const [escRule] = await q(
    `INSERT INTO public.support_escalation_rules (tenant_id, scope, name, trigger_type, condition, action, is_active)
     VALUES ($1,'tenant','S6 warn rule','sla_warning','{"threshold_minutes":30}'::jsonb,'raise_priority',true) RETURNING id`,
    [TENANT_A]) as Record<string, unknown>[]
  const esc1 = await evaluateEscalations(db, TENANT_A, new Date())
  eq("escalation: sla_warning rule fires once for a ticket due in 10 min (threshold 30)",
    esc1.firings.filter((f) => f.ruleId === String(escRule.id)).length, 1)
  const [prio] = await q(
    `SELECT priority FROM public.support_tickets WHERE id = $1`, [escTicket.id]) as Record<string, unknown>[]
  eq("escalation: raise_priority action applied to the ticket", prio.priority, "high")
  const [warnEvents] = await q(
    `SELECT count(*)::int AS n FROM public.support_ticket_events WHERE ticket_id = $1 AND event_type = 'sla_warning'`,
    [escTicket.id]) as Record<string, unknown>[]
  eq("escalation: exactly one sla_warning event logged", Number(warnEvents.n), 1)
  const esc2 = await evaluateEscalations(db, TENANT_A, new Date())
  eq("escalation: second evaluation is deduped (0 firings for the rule)",
    esc2.firings.filter((f) => f.ruleId === String(escRule.id)).length, 0)

  // Reporting ──────────────────────────────────────────────────────────
  const repConv1 = await newConv()
  const repConv2 = await newConv()
  await q(
    `INSERT INTO public.support_tickets (tenant_id, ticket_ref, requester_type, requester_customer_id, subject, conversation_id, category, status, priority, created_at, message_count, public_reply_count)
     VALUES ($1,'S6-REP-1','customer',$2,'S6 report 1',$3,'general','open','normal','2026-10-09T10:00:00Z',2,1)`,
    [TENANT_A, CUSTOMER_A, repConv1])
  await q(
    `INSERT INTO public.support_tickets (tenant_id, ticket_ref, requester_type, requester_customer_id, subject, conversation_id, category, status, priority, created_at, resolved_at, first_public_reply_at, message_count, public_reply_count)
     VALUES ($1,'S6-REP-2','customer',$2,'S6 report 2',$3,'general','resolved','normal','2026-10-09T11:00:00Z','2026-10-09T13:00:00Z','2026-10-09T11:30:00Z',3,2)`,
    [TENANT_A, CUSTOMER_A, repConv2])
  const roll = await buildDailyRollups(db, TENANT_A, "2026-10-09")
  check("reporting: buildDailyRollups wrote rows", roll.rowsWritten > 0, `rowsWritten=${roll.rowsWritten}`)
  const [total] = await q(
    `SELECT * FROM public.support_report_daily WHERE tenant_id = $1 AND rollup_date = DATE '2026-10-09' AND grain = 'total'`,
    [TENANT_A]) as Record<string, unknown>[]
  eq("reporting: total grain tickets_created", Number(total.tickets_created), 2)
  eq("reporting: total grain tickets_resolved", Number(total.tickets_resolved), 1)
  eq("reporting: total grain resolution_minutes_sum (120)", Number(total.resolution_minutes_sum), 120)
  eq("reporting: total grain first_response_count", Number(total.first_response_count), 1)
  eq("reporting: total grain first_response_minutes_sum (30)", Number(total.first_response_minutes_sum), 30)
  eq("reporting: total grain messages_count (2+3)", Number(total.messages_count), 5)
  eq("reporting: total grain public_reply_count (1+2)", Number(total.public_reply_count), 3)
  const metrics = await getSupportMetrics(db, TENANT_A, { from: "2026-10-09", to: "2026-10-09" })
  eq("reporting: metrics ticketsCreated", metrics.ticketsCreated, 2)
  eq("reporting: metrics ticketsResolved", metrics.ticketsResolved, 1)
  eq("reporting: metrics avgFirstResponseMinutes", metrics.avgFirstResponseMinutes, 30)
  eq("reporting: metrics avgResolutionMinutes", metrics.avgResolutionMinutes, 120)
  eq("reporting: metrics repliesPerResolvedTicket (3 public / 1 resolved)", metrics.repliesPerResolvedTicket, 3)
}

async function cleanupSmoke(convs: string[]) {
  const convList = convs.map((c) => `'${c}'`).join(",") || "NULL"
  await rawQuery(`
DO $c$ BEGIN PERFORM set_config('app.allow_event_mutation','on',true); END $c$;
DELETE FROM public.support_report_daily WHERE tenant_id = '${TENANT_A}' AND rollup_date = DATE '2026-10-09';
DELETE FROM public.support_tickets WHERE ticket_ref LIKE 'S6-%';
DELETE FROM public.support_routing_rules WHERE name LIKE 'S6 %';
DELETE FROM public.support_automations WHERE name LIKE 'S6 %';
DELETE FROM public.support_escalation_rules WHERE name LIKE 'S6 %';
DELETE FROM public.support_canned_replies WHERE title LIKE 'S6 %';
DELETE FROM public.support_templates WHERE code = 's6_smoke';
DELETE FROM public.support_teams WHERE code LIKE 's6-team-%';
DELETE FROM public.crm_conversations WHERE id IN (${convList});
DO $c$ BEGIN PERFORM set_config('app.allow_event_mutation','off',true); END $c$;`)
}

// ── Main ───────────────────────────────────────────────────────────────
async function main() {
  console.log("Support Desk Enterprise §20 step 6 — RLS + constraint GATE suite (LIVE database)")
  console.log("Fixtures: rolled-back transactions (SQL sections) + probe-and-delete (engine smoke).")

  section("S0", "Inventory + baselines (held constant across the suite)")
  const snap0 = await supportSnapshot()
  const base0 = await baselines()
  eq("support program tables present (support_* + dmca_*)", snap0.size, 42)
  const [polN] = await rawQuery(
    `SELECT count(*)::int AS n FROM pg_policies WHERE schemaname = 'public' AND (tablename LIKE 'support\\_%' OR tablename LIKE 'dmca\\_%')`)
  eq("RLS policies on support/dmca tables", Number(polN.n), 163)
  const [crmPolN] = await rawQuery(
    `SELECT count(*)::int AS n FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('crm_messages','crm_conversations')`)
  eq("RLS policies on crm_messages + crm_conversations (program total 171)", Number(crmPolN.n), 8)
  const noRls = await rawQuery(
    `SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r'
       AND (relname LIKE 'support\\_%' OR relname LIKE 'dmca\\_%') AND NOT c.relrowsecurity`)
  eq("support tables with RLS disabled", noRls.length, 0)
  eq("baseline: crm_customers rows", base0.customers, 23)
  eq("baseline: crm_messages rows", base0.messages, 9)
  eq("baseline: acct_journal_entries rows", base0.je, 18)
  check("baseline: journal debits sum to 598.93", Math.abs(base0.dr - 598.93) < 0.005, `sum=${base0.dr}`)
  eq("baseline: support_tickets rows", snap0.get("support_tickets"), 0)
  eq("baseline: support_permissions rows (seed)", snap0.get("support_permissions"), 13)
  eq("baseline: support_categories rows (seed)", snap0.get("support_categories"), 11)

  await section1()
  section("S2", "Tenant relations — access grants, composite FKs, cross-tenant writes")
  await section2Grants()
  await section2Relations()
  section("S3", "Permission vocabulary (§5) + registry RLS + §18 gates")
  await section3Admin()
  await section3Vocabulary()
  await section4()
  await section5a()
  await section5b()
  section6()

  const convs: string[] = []
  try {
    await section7(convs)
  } finally {
    await cleanupSmoke(convs)
  }

  section("S8", "Cleanup + baseline re-verification")
  const snap1 = await supportSnapshot()
  const base1 = await baselines()
  const diffs: string[] = []
  for (const [t, n] of snap0) {
    if (snap1.get(t) !== n) diffs.push(`${t}: ${n} → ${snap1.get(t)}`)
  }
  check("all 42 support tables back to their pre-suite row counts", diffs.length === 0, diffs.join("; "))
  eq("post: crm_customers rows", base1.customers, 23)
  eq("post: crm_messages rows", base1.messages, 9)
  eq("post: acct_journal_entries rows", base1.je, 18)
  check("post: journal debits still sum to 598.93", Math.abs(base1.dr - 598.93) < 0.005, `sum=${base1.dr}`)

  console.log("\n══ TALLY ═══════════════════════════════════════════════════════")
  let totalPass = 0
  let totalFail = 0
  for (const [id, t] of tallies) {
    console.log(`  ${id}: ${t.pass} passed, ${t.fail} failed`)
    totalPass += t.pass
    totalFail += t.fail
  }
  console.log(`  TOTAL: ${totalPass} passed, ${totalFail} failed`)
  if (failures.length) {
    console.log("\n══ FAILURES ════════════════════════════════════════════════════")
    for (const f of failures) console.log(`  [${f.section}] ${f.name}\n      ${f.detail}`)
  }
  console.log(`\nVERDICT: ${failures.length === 0 ? "GATE PASS" : "GATE FAIL"}`)
  process.exit(failures.length === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error("SUITE ERROR:", e instanceof Error ? e.message : e)
  process.exit(2)
})
