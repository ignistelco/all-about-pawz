// ============================================================================
// Support-gaps proofs — run against the LIVE schema, executing the REAL
// route handlers (with only the gate / tenant / actor / transport seams
// mocked, the established route-proof pattern) and the REAL libs over a
// Management-API pg shim (the step-5 harness pattern).
//
//   AAPAWZ_CREDS_PATH=~/workspace/user/files/AAPAWZ_CREDS.md \
//     bun run scripts/support-gaps/proof.ts
//
// Fixtures: ONE ticket on the master tenant (requester email NULL —
// no live email can fire), the tenant's real staff rows as actors and
// mention targets, SG-prefixed rows everywhere. Everything is deleted
// at the end and the closing counts must equal the opening counts.
// ============================================================================

import { readFileSync } from "node:fs"
// @ts-ignore — bun:test is a Bun runtime module; @types/bun is not installed.
import { mock } from "bun:test"

const TENANT = "b2a3b20c-9816-5518-92db-f9395c063acd"
const STAFF_A = "92f5e41c-6bfb-4ab8-bdf0-cd3a38e915cb" // John Smith — actor / author
const STAFF_B = "296d28c2-4789-48cc-90d2-7fc79b10ab96" // Mary Johnson — prefs recipient
const STAFF_C = "6c0e8316-7a4c-46ee-af9b-9ad9c4d525c4" // Brea Stewart — the UNIQUE mention target:
// John Smith / Mary Johnson / Jane Doe each exist as THREE identical
// crm_staff rows in the live seed, so their tokens are ambiguous and
// §8 correctly stays silent for them; Brea's row is unique.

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
  async query(sql: string, params: unknown[] = []): Promise<{ rows: any[]; rowCount?: number }> {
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
        const rows = Array.isArray(parsed) ? parsed : []
        return { rows, rowCount: rows.length }
      } catch (e) {
        lastErr = e
        await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)))
      }
    }
    throw lastErr
  },
}

// ── Seams: gate open, tenant = master, actor = John Smith, pg = shim ──
mock.module("server-only", () => ({}))
mock.module("@/lib/crm/enterprise", () => ({
  withPg: async (fn: (c: unknown) => Promise<unknown>) => fn(db),
  TENANT_ID: () => TENANT,
  platformAudit: async () => {},
}))
mock.module("@/lib/admin/modules", () => ({
  requireModuleApi: async () => null,
}))
mock.module("@/lib/admin-api", () => ({
  resolveTenantId: () => TENANT,
  // Deeper chain modules (e.g. email provider settings) import these names
  // from admin-api; the support chain under proof never calls the REST CRUD.
  ADMIN_TENANT_ID: () => TENANT,
  ACTIVE_TENANT_COOKIE: "pawz_active_tenant",
  adminList: async () => { throw new Error("adminList not stubbed in proof") },
  adminGet: async () => { throw new Error("adminGet not stubbed in proof") },
  adminCreate: async () => { throw new Error("adminCreate not stubbed in proof") },
  adminUpdate: async () => { throw new Error("adminUpdate not stubbed in proof") },
  adminDelete: async () => { throw new Error("adminDelete not stubbed in proof") },
  adminQuery: () => { throw new Error("adminQuery not stubbed in proof") },
}))
mock.module("@/lib/support/actor", () => ({
  resolveActingStaff: async () => ({ staffId: STAFF_A, name: "John Smith", email: "john.smith@example.com" }),
}))

// ── Harness ──────────────────────────────────────────────────────────
let pass = 0, fail = 0
const failures: string[] = []
function check(name: string, cond: boolean, extra?: unknown) {
  if (cond) { pass++; console.log(`  ok  ${name}`) }
  else { fail++; failures.push(name); console.log(`FAIL  ${name}${extra !== undefined ? ` — ${JSON.stringify(extra)?.slice(0, 300)}` : ""}`) }
}

const { NextRequest } = await import("next/server")
function req(method: string, url: string, body?: unknown) {
  return new NextRequest(`http://proof.local${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any — route ctx shapes vary per route
const params = (o: Record<string, string>): any => ({ params: Promise.resolve(o) })

async function counts() {
  const r = await db.query(
    `SELECT (SELECT count(*)::int FROM public.crm_customers) AS customers,
            (SELECT count(*)::int FROM public.support_tickets) AS tickets,
            (SELECT count(*)::int FROM public.support_jobs) AS jobs,
            (SELECT count(*)::int FROM public.support_side_conversations) AS sides,
            (SELECT count(*)::int FROM public.support_webhooks_outbound) AS hooks,
            (SELECT count(*)::int FROM public.support_webhook_deliveries) AS deliveries,
            (SELECT count(*)::int FROM public.support_queues) AS queues,
            (SELECT count(*)::int FROM public.support_notifications) AS notifs,
            (SELECT count(*)::int FROM public.support_notification_prefs) AS prefs,
            (SELECT count(*)::int FROM public.crm_messages) AS messages,
            (SELECT count(*)::int FROM public.crm_conversations) AS conversations,
            (SELECT count(*)::int FROM public.support_ticket_events) AS events,
            (SELECT count(*)::int FROM public.policy_settings WHERE scope='support') AS presend_settings`,
  )
  return r.rows[0]
}

const before = await counts()
console.log("opening counts:", JSON.stringify(before))

// ── Fixture ticket (real createTicket; requester email NULL) ─────────
const { createTicket, listTicketMessages } = await import("../../src/lib/support/tickets")
const ticket = await createTicket(db, TENANT, {
  requesterType: "employee",
  requesterStaffId: STAFF_A,
  requesterName: "SG Proof Requester",
  requesterEmail: null,
  subject: "SG proof ticket",
  category: "general",
})
console.log(`fixture ticket ${ticket.ticketRef} ${ticket.id}`)
check("fixture ticket created", !!ticket.id)

// ── P4 (first): @mentions through the real desk note POST ────────────
console.log("\n§8 mentions via desk note POST")
const deskRoute = await import("../../src/app/api/admin/support/tickets/[id]/route")
{
  const res = await deskRoute.POST(
    req("POST", `/api/admin/support/tickets/${ticket.id}`, {
      kind: "note",
      body: "Looping in @brea-stewart on this. @jane-doe is ambiguous, @ghost-person is nobody.",
    }),
    params({ id: ticket.id }),
  )
  const j = await res.json()
  check("note POST ok", res.status === 200 && j.ok === true, j)
  check("exactly the unique staffer was notified", JSON.stringify(j.mentioned) === JSON.stringify([STAFF_C]), j.mentioned)
  const rows = await db.query(
    `SELECT kind, channel FROM public.support_notifications
      WHERE tenant_id = $1::uuid AND recipient_staff_id = $2::uuid AND kind = 'mention'`,
    [TENANT, STAFF_C],
  )
  check("mention notification row landed (in_app)", rows.rows.length === 1 && rows.rows[0].channel === "in_app", rows.rows)
  const none = await db.query(
    `SELECT count(*)::int AS n FROM public.support_notifications WHERE tenant_id = $1::uuid AND kind = 'mention'`,
    [TENANT],
  )
  check("ambiguous + unknown tokens notified nobody", none.rows[0].n === 1, none.rows)
}

// ── P1: §10 prefs consultation (the owed proof) ───────────────────────
console.log("\n§10 notification prefs consultation")
const { notifySupportStaff, notifyAssignment } = await import("../../src/lib/support/notifications")
{
  // No pref row = prior behavior.
  const okNoRow = await notifyAssignment(db, TENANT, { id: ticket.id, ticket_ref: ticket.ticketRef }, STAFF_B)
  check("no pref row → delivered as before", okNoRow === true)
  // enabled=false suppresses entirely.
  await db.query(
    `INSERT INTO public.support_notification_prefs (tenant_id, staff_id, event_kind, channel, enabled, digest)
     VALUES ($1::uuid, $2::uuid, 'mention', 'in_app', false, false)`,
    [TENANT, STAFF_B],
  )
  const suppressed = await notifySupportStaff(db, TENANT, {
    recipientStaffId: STAFF_B, kind: "mention", channel: "in_app", ticketId: ticket.id, ref: ticket.ticketRef,
  })
  check("enabled=false → suppressed (returns false)", suppressed === false)
  const mentionRows = await db.query(
    `SELECT count(*)::int AS n FROM public.support_notifications
      WHERE tenant_id = $1::uuid AND kind = 'mention'`,
    [TENANT],
  )
  check("suppressed write never landed (still only the §8 mention row)", mentionRows.rows[0].n === 1, mentionRows.rows)
  // digest=true on email holds the write as in_app.
  await db.query(
    `INSERT INTO public.support_notification_prefs (tenant_id, staff_id, event_kind, channel, enabled, digest)
     VALUES ($1::uuid, $2::uuid, 'assigned', 'email', true, true)`,
    [TENANT, STAFF_B],
  )
  const digested = await notifySupportStaff(db, TENANT, {
    recipientStaffId: STAFF_B, kind: "assigned", channel: "email", ticketId: ticket.id, ref: ticket.ticketRef,
  })
  check("digest write reports delivered", digested === true)
  const digestRows = await db.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE channel = 'email')::int AS as_email,
            count(*) FILTER (WHERE channel = 'in_app')::int AS as_in_app
       FROM public.support_notifications
      WHERE tenant_id = $1::uuid AND recipient_staff_id = $2::uuid AND kind = 'assigned'`,
    [TENANT, STAFF_B],
  )
  check("digest held the email write as in_app (2 assigned rows, none on email)",
    digestRows.rows[0]?.total === 2 && digestRows.rows[0]?.as_email === 0 && digestRows.rows[0]?.as_in_app === 2,
    digestRows.rows)
}

// ── P2: saved views through the real routes ───────────────────────────
console.log("\n§10 saved views routes")
const queuesRoute = await import("../../src/app/api/admin/support/queues/route")
const queueByIdRoute = await import("../../src/app/api/admin/support/queues/[id]/route")
let viewId = ""
{
  const bad = await queuesRoute.POST(req("POST", "/api/admin/support/queues", {
    name: "SG bad view", ownerType: "personal", filter: { status: "open", bogus: "x" },
  }))
  check("view with a non-desk filter key refused (400)", bad.status === 400, bad.status)

  const created = await queuesRoute.POST(req("POST", "/api/admin/support/queues", {
    name: "SG Proof View", ownerType: "personal", filter: { status: "open", category: "general" },
  }))
  const cj = await created.json()
  check("view created", created.status === 200 && cj.ok === true && !!cj.view?.id, cj)
  viewId = cj.view?.id ?? ""

  const list = await queuesRoute.GET(req("GET", "/api/admin/support/queues"))
  const lj = await list.json()
  const mine = (lj.views || []).find((v: any) => v.id === viewId)
  check("view listed for its owner with canWrite", !!mine && mine.canWrite === true, mine)

  const patched = await queueByIdRoute.PATCH(
    req("PATCH", `/api/admin/support/queues/${viewId}`, { name: "SG Proof View Renamed" }),
    params({ id: viewId }),
  )
  const pj = await patched.json()
  check("view renamed via PATCH", patched.status === 200 && pj.view?.name === "SG Proof View Renamed", pj)

  const del = await queueByIdRoute.DELETE(req("DELETE", `/api/admin/support/queues/${viewId}`), params({ id: viewId }))
  check("view deleted", del.status === 200, del.status)
  const after = await queuesRoute.GET(req("GET", "/api/admin/support/queues"))
  const aj = await after.json()
  check("deleted view no longer listed", !(aj.views || []).some((v: any) => v.id === viewId))
}

// ── P3: side conversations through the real routes ────────────────────
console.log("\n§14 side conversations routes")
const sideRoute = await import("../../src/app/api/admin/support/tickets/[id]/side-conversations/route")
const sideByIdRoute = await import("../../src/app/api/admin/support/tickets/[id]/side-conversations/[sideId]/route")
let sideId = ""
{
  const opened = await sideRoute.POST(
    req("POST", `/api/admin/support/tickets/${ticket.id}/side-conversations`, {
      subject: "SG vendor question", body: "Asking the vendor about this case.", emails: ["vendor@example.com"],
    }),
    params({ id: ticket.id }),
  )
  const oj = await opened.json()
  check("side conversation opened", opened.status === 200 && oj.ok === true, oj)
  sideId = oj.sideConversation?.id ?? ""
  check("participants: creator + external email", (oj.sideConversation?.participants || []).length === 2, oj.sideConversation?.participants)
  check("opening message present", (oj.sideConversation?.messages || []).length === 1)

  const replied = await sideByIdRoute.POST(
    req("POST", `/x`, { action: "reply", body: "Vendor answered — proceeding." }),
    params({ id: ticket.id, sideId }),
  )
  const rj = await replied.json()
  check("reply lands in the thread", replied.status === 200 && (rj.sideConversation?.messages || []).length === 2, rj)

  const closed = await sideByIdRoute.POST(
    req("POST", `/x`, { action: "close" }), params({ id: ticket.id, sideId }),
  )
  const clj = await closed.json()
  check("thread closes", closed.status === 200 && clj.sideConversation?.status === "closed", clj)

  const late = await sideByIdRoute.POST(
    req("POST", `/x`, { action: "reply", body: "too late" }), params({ id: ticket.id, sideId }),
  )
  check("reply to a closed thread refused (409)", late.status === 409, late.status)

  // Requester invisibility: the desk list is the only reader; the
  // requester message read excludes internal notes and never touches
  // these tables — asserted structurally here by the requester-shaped
  // listTicketMessages read carrying no side content.
  const requesterView = await listTicketMessages(db, ticket, {})
  check("requester thread read carries no side-conversation content",
    !JSON.stringify(requesterView).includes("SG vendor question"))
}

// ── P5: outbound webhooks + the queue consumer, end to end ────────────
console.log("\n§16 outbound webhooks + §13 consumer")
const webhooksRoute = await import("../../src/app/api/admin/support/webhooks/route")
const webhookByIdRoute = await import("../../src/app/api/admin/support/webhooks/[id]/route")
const { signPayload } = await import("../../src/lib/support/webhooks")
const { runSupportJobs } = await import("../../src/lib/support/jobs")
let hookId = ""
{
  const badUrl = await webhooksRoute.POST(req("POST", "/api/admin/support/webhooks", {
    name: "SG bad", url: "not-a-url", eventTypes: ["reply"],
  }))
  check("webhook with invalid URL refused (400)", badUrl.status === 400, badUrl.status)

  const created = await webhooksRoute.POST(req("POST", "/api/admin/support/webhooks", {
    name: "SG Proof Hook", url: "https://example.com/sg-hook",
    eventTypes: ["reply"], secret: "sg-proof-secret",
  }))
  const cj = await created.json()
  check("webhook registered", created.status === 200 && cj.ok === true && !!cj.webhook?.id, cj)
  check("secret is write-only (hasSecret true, value nowhere in the response)",
    cj.webhook?.hasSecret === true && !JSON.stringify(cj).includes("sg-proof-secret"))
  hookId = cj.webhook?.id ?? ""

  // A desk reply fires the 'reply' event through logTicketEvent →
  // emission queues delivery + job.
  const reply = await deskRoute.POST(
    req("POST", `/api/admin/support/tickets/${ticket.id}`, { kind: "reply", body: "SG reply one — webhook bait." }),
    params({ id: ticket.id }),
  )
  const rj = await reply.json()
  check("desk reply sent (immediate path, no presend config yet)", reply.status === 200 && rj.ok === true && !rj.held, rj)

  const queued = await db.query(
    `SELECT id::text AS id, status, job_id::text AS job_id, payload FROM public.support_webhook_deliveries
      WHERE tenant_id = $1::uuid AND webhook_id = $2::uuid`,
    [TENANT, hookId],
  )
  check("emission queued exactly one delivery", queued.rows.length === 1 && queued.rows[0].status === "queued", queued.rows)
  const jobRow = await db.query(
    `SELECT status, type FROM public.support_jobs WHERE id = $1::uuid`, [queued.rows[0]?.job_id],
  )
  check("delivery carries a queued webhook_delivery job",
    jobRow.rows[0]?.status === "queued" && jobRow.rows[0]?.type === "webhook_delivery", jobRow.rows)

  // Consumer pass settles both.
  const summary = await runSupportJobs(db, { tenantId: TENANT })
  check("consumer claimed + succeeded the delivery job", summary.claimed >= 1 && summary.succeeded >= 1, summary)
  const settled = await db.query(
    `SELECT status, signature, payload FROM public.support_webhook_deliveries WHERE id = $1::uuid`,
    [queued.rows[0]?.id],
  )
  check("delivery recorded", settled.rows[0]?.status === "recorded", settled.rows)
  check("signature is the §4.5 HMAC over the canonical payload",
    settled.rows[0]?.signature === signPayload("sg-proof-secret", settled.rows[0]?.payload), settled.rows[0]?.signature)
  const jobAfter = await db.query(`SELECT status FROM public.support_jobs WHERE id = $1::uuid`, [queued.rows[0]?.job_id])
  check("job settled succeeded", jobAfter.rows[0]?.status === "succeeded", jobAfter.rows)

  // Inactive registrations receive nothing.
  const off = await webhookByIdRoute.PATCH(
    req("PATCH", `/api/admin/support/webhooks/${hookId}`, { isActive: false }), params({ id: hookId }),
  )
  check("webhook deactivated", off.status === 200, off.status)
  await deskRoute.POST(
    req("POST", `/api/admin/support/tickets/${ticket.id}`, { kind: "reply", body: "SG reply two — no hook listening." }),
    params({ id: ticket.id }),
  )
  const afterOff = await db.query(
    `SELECT count(*)::int AS n FROM public.support_webhook_deliveries WHERE tenant_id = $1::uuid AND webhook_id = $2::uuid`,
    [TENANT, hookId],
  )
  check("inactive webhook received no new delivery", afterOff.rows[0].n === 1, afterOff.rows)

  // Unregistered job types are left queued and named, never executed.
  const orphan = await db.query(
    `INSERT INTO public.support_jobs (tenant_id, type, status, payload)
     VALUES ($1::uuid, 'virus_scan', 'queued', '{}'::jsonb) RETURNING id::text AS id`,
    [TENANT],
  )
  const passSummary = await runSupportJobs(db, { tenantId: TENANT })
  check("unregistered type named in the pass summary",
    passSummary.unregisteredQueued.some((u: any) => u.type === "virus_scan" && u.count >= 1), passSummary.unregisteredQueued)
  const orphanAfter = await db.query(`SELECT status FROM public.support_jobs WHERE id = $1::uuid`, [orphan.rows[0].id])
  check("unregistered job still queued (not executed, not dropped)", orphanAfter.rows[0]?.status === "queued")
  await db.query(`DELETE FROM public.support_jobs WHERE id = $1::uuid`, [orphan.rows[0].id])

  // A webhook_delivery job pointing at a missing delivery dead-letters
  // when its attempts are spent.
  const doomed = await db.query(
    `INSERT INTO public.support_jobs (tenant_id, type, status, attempts, max_attempts, payload)
     VALUES ($1::uuid, 'webhook_delivery', 'queued', 0, 1,
             $2::jsonb) RETURNING id::text AS id`,
    [TENANT, JSON.stringify({ delivery_id: "00000000-0000-0000-0000-000000000000" })],
  )
  await runSupportJobs(db, { tenantId: TENANT })
  const doomedAfter = await db.query(`SELECT status, last_error FROM public.support_jobs WHERE id = $1::uuid`, [doomed.rows[0].id])
  check("exhausted job dead-letters with its error", doomedAfter.rows[0]?.status === "dead_letter" && !!doomedAfter.rows[0]?.last_error, doomedAfter.rows)
  await db.query(`DELETE FROM public.support_jobs WHERE id = $1::uuid`, [doomed.rows[0].id])
}

// ── P6: §16 pre-send controls through the real desk send path ─────────
console.log("\n§16 pre-send controls via desk reply POST")
const undoRoute = await import("../../src/app/api/admin/support/tickets/[id]/undo/route")
const { releaseDueHeldReplies } = await import("../../src/lib/support/presend")
{
  await db.query(
    `INSERT INTO public.policy_settings (tenant_id, scope, key, value)
     VALUES ($1::uuid, 'support', 'presend_cc_allow_list', $2),
            ($1::uuid, 'support', 'presend_undo_seconds', '120')`,
    [TENANT, JSON.stringify(["@example.com"])],
  )

  const msgCount = async () => {
    const r = await db.query(
      `SELECT count(*)::int AS n FROM public.crm_messages WHERE conversation_id = $1::uuid`, [ticket.conversationId],
    )
    return r.rows[0].n as number
  }
  const beforeMsgs = await msgCount()

  const rejected = await deskRoute.POST(
    req("POST", `/api/admin/support/tickets/${ticket.id}`, {
      kind: "reply", body: "SG presend — should never write.", cc: ["spy@evil.test"],
    }),
    params({ id: ticket.id }),
  )
  const rejJ = await rejected.json()
  check("off-list CC refuses the send (400, recipient named)",
    rejected.status === 400 && String(rejJ.error || "").includes("spy@evil.test"), rejJ)
  check("refused send wrote no message", (await msgCount()) === beforeMsgs)

  const held = await deskRoute.POST(
    req("POST", `/api/admin/support/tickets/${ticket.id}`, {
      kind: "reply", body: "SG presend — held, then undone.", cc: ["ops@example.com"],
    }),
    params({ id: ticket.id }),
  )
  const hj = await held.json()
  check("on-list CC + undo window → reply held", held.status === 200 && hj.held === true && !!hj.heldUntil, hj)
  const heldRow = await db.query(
    `SELECT status, metadata, cc_addresses FROM public.crm_messages WHERE id = $1::uuid`, [hj.messageId],
  )
  check("held row: status queued + presend state held + cc stamped",
    heldRow.rows[0]?.status === "queued"
    && heldRow.rows[0]?.metadata?.presend?.state === "held"
    && (heldRow.rows[0]?.cc_addresses || []).includes("ops@example.com"), heldRow.rows)

  const requesterRead = await listTicketMessages(db, ticket, {})
  check("held reply invisible to the requester read", !requesterRead.some((m: any) => m.id === hj.messageId))
  const staffRead = await listTicketMessages(db, ticket, { includeInternal: true })
  const staffSaw = staffRead.find((m: any) => m.id === hj.messageId)
  check("held reply visible to staff with its presend state", staffSaw?.presend?.state === "held", staffSaw)

  const undone = await undoRoute.POST(
    req("POST", `/api/admin/support/tickets/${ticket.id}/undo`, { messageId: hj.messageId }),
    params({ id: ticket.id }),
  )
  check("undo inside the window succeeds", undone.status === 200, undone.status)
  const undoneRow = await db.query(
    `SELECT metadata FROM public.crm_messages WHERE id = $1::uuid`, [hj.messageId],
  )
  check("undone state recorded", undoneRow.rows[0]?.metadata?.presend?.state === "undone", undoneRow.rows)
  const undoAgain = await undoRoute.POST(
    req("POST", `/api/admin/support/tickets/${ticket.id}/undo`, { messageId: hj.messageId }),
    params({ id: ticket.id }),
  )
  check("second undo refused (409 — window closed)", undoAgain.status === 409, undoAgain.status)

  // A second held reply, released after its window elapses.
  const held2 = await deskRoute.POST(
    req("POST", `/api/admin/support/tickets/${ticket.id}`, {
      kind: "reply", body: "SG presend — held, then released.",
    }),
    params({ id: ticket.id }),
  )
  const h2 = await held2.json()
  check("second reply held", held2.status === 200 && h2.held === true, h2)
  await db.query(
    `UPDATE public.crm_messages
        SET metadata = jsonb_set(metadata, '{presend,held_until}', to_jsonb(now() - interval '1 minute'))
      WHERE id = $1::uuid`,
    [h2.messageId],
  )
  const rel = await releaseDueHeldReplies(db, TENANT)
  check("release pass released the due reply", rel.released.some((r: any) => r.messageId === h2.messageId), rel)
  const relRow = await db.query(
    `SELECT status, metadata FROM public.crm_messages WHERE id = $1::uuid`, [h2.messageId],
  )
  check("released row: sent + state sent",
    relRow.rows[0]?.status === "sent" && relRow.rows[0]?.metadata?.presend?.state === "sent", relRow.rows)
  const requesterRead2 = await listTicketMessages(db, ticket, {})
  check("released reply now visible to the requester", requesterRead2.some((m: any) => m.id === h2.messageId))
  check("undone reply STILL invisible to the requester", !requesterRead2.some((m: any) => m.id === hj.messageId))

  await db.query(
    `DELETE FROM public.policy_settings WHERE tenant_id = $1::uuid AND scope = 'support'
       AND key IN ('presend_cc_allow_list', 'presend_undo_seconds')`,
    [TENANT],
  )
}

// ── P7: the consumer cron route answers in the sweep idiom ────────────
console.log("\n§13 consumer cron route")
{
  const cronRoute = await import("../../src/app/api/cron/support-jobs/route")
  const res = await cronRoute.GET(req("GET", "/api/cron/support-jobs"))
  const j = await res.json()
  check("cron route ok with a jobs summary", res.status === 200 && j.ok === true && typeof j.jobs?.claimed === "number", j)
}

// ── Cleanup: every fixture row out, counts back to opening ────────────
console.log("\ncleanup")
{
  // Webhook first (deliveries cascade; its jobs are payload-referenced).
  if (hookId) {
    await db.query(
      `DELETE FROM public.support_jobs WHERE tenant_id = $1::uuid AND type = 'webhook_delivery'
         AND payload->>'webhook_id' = $2`, [TENANT, hookId],
    )
    await db.query(`DELETE FROM public.support_webhooks_outbound WHERE id = $1::uuid`, [hookId])
  }
  await db.query(`DELETE FROM public.support_side_conversations WHERE ticket_id = $1::uuid`, [ticket.id])
  await db.query(
    `DELETE FROM public.support_notifications WHERE tenant_id = $1::uuid AND ticket_id = $2::uuid`,
    [TENANT, ticket.id],
  )
  await db.query(`DELETE FROM public.support_notification_prefs WHERE tenant_id = $1::uuid`, [TENANT])
  // Events are append-only by trigger; disable it for THIS fixture's
  // rows only, verify it is back on afterwards (the step-5 pattern).
  const trg = await db.query(
    `SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.support_ticket_events'::regclass AND NOT tgisinternal`,
  )
  for (const t of trg.rows as any[]) {
    await db.query(`ALTER TABLE public.support_ticket_events DISABLE TRIGGER ${t.tgname}`)
  }
  await db.query(`DELETE FROM public.support_ticket_events WHERE ticket_id = $1::uuid`, [ticket.id])
  let triggersBackOn = true
  for (const t of trg.rows as any[]) {
    await db.query(`ALTER TABLE public.support_ticket_events ENABLE TRIGGER ${t.tgname}`)
    const st = await db.query(
      `SELECT tgenabled FROM pg_trigger WHERE tgname = $1 AND tgrelid = 'public.support_ticket_events'::regclass`, [t.tgname],
    )
    if (st.rows[0]?.tgenabled !== "O") triggersBackOn = false
  }
  check("events trigger(s) re-enabled after fixture cleanup", triggersBackOn)
  await db.query(`DELETE FROM public.crm_messages WHERE conversation_id = $1::uuid`, [ticket.conversationId])
  await db.query(`DELETE FROM public.support_tickets WHERE id = $1::uuid`, [ticket.id])
  await db.query(`DELETE FROM public.crm_conversations WHERE id = $1::uuid`, [ticket.conversationId])
  // Contact-resolution residue from createTicket (SG-named contact).
  await db.query(
    `DELETE FROM public.support_contacts WHERE tenant_id = $1::uuid AND display_name = 'SG Proof Requester'`,
    [TENANT],
  ).catch(() => {})

  const after = await counts()
  console.log("closing counts:", JSON.stringify(after))
  for (const k of Object.keys(before)) {
    check(`baseline restored: ${k} ${before[k]} → ${after[k]}`, after[k] === before[k], { before: before[k], after: after[k] })
  }
}

console.log(`\n${pass} passed, ${fail} failed`)
if (failures.length) console.log("failures:", failures.join(" · "))
process.exit(fail ? 1 : 0)
