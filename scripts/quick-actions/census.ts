// Quick-actions live census — executes the REAL domain action route
// handlers against the LIVE database (Management-API pg shim, the
// established route-proof pattern) for every mutation action in the
// registry, and classifies each response:
//   UNKNOWN   — route answered "Unknown action" (no case wired)
//   VALIDATES — 4xx with a field/validation error (handler reached, parsed)
//   OK        — 2xx
//   ERROR     — 5xx or throw (listed for hand-checking)
// Seams mocked: module gate open, tenant = master, pg = shim,
// audit append + email send recorded, never fired.
import { readFileSync } from "node:fs"
// @ts-ignore — bun:test runtime module
import { mock } from "bun:test"

const TENANT = "b2a3b20c-9816-5518-92db-f9395c063acd"

function token(): string {
  const raw = readFileSync(process.env.AAPAWZ_CREDS_PATH!, "utf8").replace(/\\_/g, "_")
  const m = raw.match(/SUBABASE_ACCESS_TOKEN=\s*(\S+)/)
  if (!m) throw new Error("token label not found")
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

async function mgmtQuery(sql: string, params: unknown[] = []): Promise<any[]> {
  const finalSql = sql.replace(/\$(\d+)/g, (_m, n) => literal(params[Number(n) - 1]))
  let lastErr: unknown
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      const resp = await fetch("https://api.supabase.com/v1/projects/qdgfkxbkqcnuhckhvhzd/database/query", {
        method: "POST",
        headers: { Authorization: `Bearer ${TOK}`, "Content-Type": "application/json" },
        body: JSON.stringify({ query: finalSql }),
      })
      const text = await resp.text()
      if (resp.status === 429) throw new Error("mgmt 429")
      if (!resp.ok) throw new Error(`mgmt ${resp.status}: ${text.slice(0, 300)}`)
      const parsed = text ? JSON.parse(text) : []
      return Array.isArray(parsed) ? parsed : []
    } catch (e) {
      lastErr = e
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)))
    }
  }
  throw lastErr
}

// pg-shim client with the surface the routes use
const shimClient = {
  async query(sql: string, params: unknown[] = []) {
    const rows = await mgmtQuery(sql, params)
    return { rows, rowCount: rows.length }
  },
  release() {},
}
const pgShim = {
  async pgQuery(sql: string, params: unknown[] = []) { return mgmtQuery(sql, params) },
  async pgQueryStrict(sql: string, params: unknown[] = []) { return mgmtQuery(sql, params) },
  async pgExec(sql: string, params: unknown[] = []) { await mgmtQuery(sql, params); return { rowCount: 0 } },
  async getPg() { return shimClient },
  async getPgWithRetry() { return shimClient },
  pgConnectionString: "shim",
}

mock.module("server-only", () => ({}))
mock.module("@/lib/pg", () => pgShim)
// NOTE: @/lib/admin-api is deliberately NOT mocked — its resolveTenantId
// falls back to the master tenant when the request carries no tenant
// cookie, which is exactly the census actor. Mocking it wholesale broke
// every route that imports its other exports (ADMIN_TENANT_ID & co).
mock.module("@/lib/crm/enterprise", () => ({
  withPg: async (fn: any) => fn(shimClient),
  TENANT_ID: TENANT,
  ensureCrmCustomer: async () => null,
  ensureCrmPet: async () => null,
  ensureCrmService: async () => null,
  ensureCrmStaffForUser: async () => null,
  ensureManualPaymentMethod: async () => null,
  ensureStripeCardMethod: async () => null,
  mapAppointmentStatus: (s: string) => s,
  parseMoney: (v: unknown) => Number(v) || 0,
  platformAudit: async () => {},
  salonStartsAt: () => new Date(),
  syncCrmAppointment: async () => null,
  writeCommercePayment: async () => null,
}))
mock.module("@/lib/admin/modules", () => ({
  requireModuleApi: async () => null,
  requireModule: async () => null,
  MODULE_CODES: [],
}))
// Every sender in @/lib/email becomes a recorded no-op — the census must
// never fire a real email, and a partial stub breaks route imports.
const emailStub: Record<string, unknown> = {}
for (const name of [
  "sendEmail", "sendAbandonedBooking", "sendAppointmentCanceled", "sendAppointmentReminder",
  "sendAppointmentRescheduled", "sendBookingConfirmation", "sendBookingRequest", "sendClassReminder",
  "sendCompletionCongratulations", "sendConsultationRequest", "sendCustomerWelcome",
  "sendEnrollmentNotification", "sendEnrollmentWelcome", "sendMembershipActive", "sendNewDeviceLogin",
  "sendOrderPlacedAlert", "sendOrderReceipt", "sendOrderStatusUpdate", "sendPaymentReceipt",
  "sendPortalInvite", "sendPortalWelcome", "sendPreCheckIn", "sendSalonMessage",
  "sendSubscriptionAlert", "sendSubscriptionBillingNotice", "sendSubscriptionPlanChanged",
  "sendSubscriptionRenewalReminder", "clearSalonAlertSettingsCache",
]) emailStub[name] = async () => ({ ok: true, shimmed: true })
emailStub["inviteHtml"] = () => ""
emailStub["provisionedWelcomeHtml"] = () => ""
mock.module("@/lib/email", () => emailStub)
mock.module("@/lib/quick-actions/audit", () => ({
  auditAction: async () => {},
  getActorIdFromRequest: () => null,
  logCustomerNote: async () => {},
  issueStoreCredit: async () => "SC-CENSUS",
}))

// ── Registry enumeration (same derivation the palette uses) ──
const regSrc = readFileSync("src/config/quickActionRegistry.ts", "utf8")
type Item = { id: string; mk: string | null; type: string | null }
const items: Item[] = []
for (const m of regSrc.matchAll(/id:\s*'([^']+)'/g)) {
  const seg = regSrc.slice(m.index!, m.index! + 700)
  const mk = seg.match(/mutationKey:\s*'([^']+)'/)
  const at = seg.match(/actionType:\s*'([^']+)'/)
  items.push({ id: m[1], mk: mk ? mk[1] : null, type: at ? at[1] : null })
}
const mutations = items.filter((i) => i.type === "mutation")
console.log(`registry: ${items.length} entries, ${mutations.length} mutations`)

const routeMap: Record<string, string> = {
  crm: "@/app/api/admin/crm/actions/route",
  appointment: "@/app/api/admin/crm/appointments/actions/route",
  commerce: "@/app/api/admin/commerce/actions/route",
  finance: "@/app/api/admin/finance/actions/route",
  system: "@/app/api/admin/system/actions/route",
  analytics: "@/app/api/admin/analytics/actions/route",
  cms: "@/app/api/admin/cms/actions/route",
}
function routeSpecifier(dom: string): string {
  return routeMap[dom] ?? `@/app/api/admin/${dom}/actions/route`
}

const handlers = new Map<string, any>()
const handlerLocks = new Map<string, Promise<any>>()
async function handlerFor(dom: string) {
  if (!handlerLocks.has(dom)) {
    handlerLocks.set(dom, import(routeSpecifier(dom)).then((mod) => { handlers.set(dom, mod.POST); return mod.POST }))
  }
  return handlerLocks.get(dom)
}

const FILTER = process.env.QA_FILTER || ""
const queue = mutations.filter((i) => !FILTER || i.id.includes(FILTER))
console.log(`running ${queue.length} actions (filter: "${FILTER}")`)
const results: Record<string, any[]> = { UNKNOWN: [], VALIDATES: [], OK: [], ERROR: [] }
async function runOne(it: Item) {
  const dom = (it.mk || ":").split(":")[0]
  const code = it.id.replace(/-/g, "_")
  let cls: string, detail = ""
  try {
    const POST = await handlerFor(dom)
    const extra = process.env.QA_PAYLOAD ? JSON.parse(process.env.QA_PAYLOAD) : {}
    const req = new Request("http://census.local/x", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: code, ...extra }),
    })
    const res = await POST(req)
    const text = await res.text()
    detail = `${res.status} ${text.slice(0, 140).replace(/\s+/g, " ")}`
    if (/unknown action/i.test(text)) cls = "UNKNOWN"
    else if (res.status >= 200 && res.status < 300) cls = "OK"
    else if (res.status >= 500) cls = "ERROR"
    else cls = "VALIDATES"
  } catch (e: any) {
    cls = "ERROR"
    detail = `THROW ${String(e?.message || e).slice(0, 140)}`
  }
  results[cls].push({ id: it.id, dom, detail })
  console.log(`${cls.padEnd(9)} ${it.id} (${dom}) ${detail}`)
}
const WORKERS = 4
let cursor = 0
async function worker() {
  while (cursor < queue.length) {
    const it = queue[cursor++]
    await runOne(it)
  }
}
await Promise.all(Array.from({ length: WORKERS }, worker))
console.log("\n==== SUMMARY ====")
for (const k of Object.keys(results)) console.log(k, results[k].length)
const { writeFileSync } = await import("node:fs")
writeFileSync("/tmp/qa-census-results.json", JSON.stringify(results, null, 2))
