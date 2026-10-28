import { NextRequest, NextResponse } from "next/server"
import { repo } from "@/lib/repo"
import { sessionForSiteFlow } from "@/lib/portal-session-scope"
import { isAlgoliaConfigured, searchAlgoliaProducts, type SearchProductResult } from "@/lib/algolia"
import { TENANT_ID, withPg } from "@/lib/crm/enterprise"
import { getCatalogStockByIds } from "@/lib/enterprise/catalog"
import { getDayAvailability, parseTimeToMin, checkSlotAvailable } from "@/lib/booking/availability"
import { listBookableServiceItems, unitCentsFor, sizeTierFromWeight } from "@/lib/booking/pricing"
import {
  extractCapture,
  missingSlots,
  captureReady,
  isBookConfirm,
  carriesNewSlot,
  parseBeforeDeadline,
  findEarliestOpenings,
  presentDaypart,
  joinTimes,
  chicagoToday,
  ymdToIso,
  ymdLabel,
  type Capture,
  type CaptureService,
  type Ymd,
} from "@/lib/pawzly/booking-capture"
import { logAiInvocation } from "@/lib/ai/log-invocation"
import {
  PAWZSLY_TOOLS,
  priceCeilingFromMessage,
  type ToolAction,
  type ToolCard,
} from "@/lib/pawzly/tools"
import {
  actorFromCapabilityActor,
  executeToolViaRouter,
  guestActor,
  type RouterActor,
} from "@/lib/ai/intent-router"
import { resolveCapabilityActor } from "@/lib/capabilities/guards"
import { getCatalogEntries, getCatalogTopics } from "@/lib/seopages/catalog"
import { pgQuery } from "@/lib/pg"
import { getPawzslyGrounding } from "@/lib/rag/grounding"
import {
  BOOK_DOCTOR_HREF,
  EMERGENCY_VET_HREF,
  PAWZSLY_CONTEXT_META,
  TELEMEDICINE_STATUS,
  isPawzslyContext,
  type PawzslyContext,
} from "@/lib/pawzsly/context"
import {
  findBreedInMessage,
  formatBreedProfileAnswer,
  getBreedProfile,
  isBreedFactQuestion,
  type BreedProfile,
} from "@/lib/pawzly/breeds"
import {
  classifyTriage,
  retrieveTriageDocs,
} from "@/lib/telemedicine/triage-engine"
import type { KbDoc } from "@/lib/telemedicine/triage-rules"
import {
  ensureCrmPetForDog,
  listTelemedPets,
  resolveTelemedIdentity,
} from "@/lib/telemedicine/customer"
import { getTriageCoverage } from "@/lib/telemedicine/triage"
import {
  normalizeStateCode,
  resolveDisposition,
  type DispositionDecision,
} from "@/lib/telemedicine/triage-disposition"

// POST /api/pawzly/chat
//   Triage + shopping assistant. Triage (urgency, red flags, vet escalation)
//   comes from the IN-REPO triage engine (lib/telemedicine/triage-engine.ts
//   + triage-rules.ts — framework installation I-7), which replaced the
//   deployed-only `triage-chat` edge function whose source was never in
//   this repository and which stopped answering in production. Product
//   picks are resolved HERE against the live enterprise catalog
//   (search_enterprise_products). Signed-in customers also get their pets
//   on file as context and their conversation saved; guests can still chat.

export const dynamic = "force-dynamic"
export const maxDuration = 45

const GATEWAY_KEY = process.env.AI_GATEWAY_API_KEY || ""
// FREE-MODEL ROTATION (owner direction, 2026-10-22): every entry is a
// $0-priced model on the gateway that supports tool calls (verified against
// the gateway catalog 2026-10-22) — the route walks the list until one
// answers, which is the rotation he ordered across the free models. Two
// things are deliberately GONE from the old chain: the paid gpt-4o-mini
// entry (it entered history unlabeled inside the 2026-10-11 gift-cards bulk
// commit 5a47a8c2 — per the owner there was never an authorized paid
// fallback, and model spend is the client's call) and inclusionai/
// ling-3.1-flash-free (no longer listed in the gateway catalog at all,
// which is consistent with the timeouts that began after it disappeared).
const MODELS = [
  "minimax/minimax-m3.1-flash",
  "nvidia/nemotron-3.5-lightning-free",
  "poolside/laguna-s-2.1-free",
  "reflection/beam-free",
  "stealth/glyph-cluster",
]

const hits = new Map<string, { n: number; t: number }>()
function limited(ip: string): boolean {
  const now = Date.now()
  const h = hits.get(ip)
  if (!h || now - h.t > 60_000) {
    hits.set(ip, { n: 1, t: now })
    return false
  }
  return ++h.n > 20
}

// Per-request gateway budget — the budget half of dea9e05c, WITHOUT its
// paid model (never restored: no authorized paid fallback). A single shop
// turn stacks several gateway() calls (classify, generic reply, tool loop,
// product picker, grounding rewrite); each model gets up to 15s, so an
// unbounded chain routinely exceeds maxDuration=45 and Vercel kills the
// invocation (504 FUNCTION_INVOCATION_TIMEOUT) before ANY fallback runs —
// which is exactly what the drawer renders as "currently unavailable".
// POST opens one 38s deadline; every attempt clamps its abort signal to
// the remaining budget and returns null when ~3s remain, so the
// deterministic paths (Algolia noun backstop, scripted fallbacks) always
// get their turn inside the limit and the route answers 200, never 504.
function budgetSpent(deadline: number): boolean {
  return !!deadline && Date.now() >= deadline - 3_000
}
function attemptTimeout(deadline: number): number {
  if (!deadline) return 15_000
  return Math.max(1_000, Math.min(15_000, deadline - Date.now()))
}

async function gateway(messages: { role: string; content: string }[], maxTokens = 400, json = false, feature = "pawzsly_chat", deadline = 0) {
  if (!GATEWAY_KEY) return null
  for (const model of MODELS) {
    if (budgetSpent(deadline)) return null
    const startedAt = Date.now()
    try {
      const r = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${GATEWAY_KEY}` },
        body: JSON.stringify({
          model,
          messages,
          max_tokens: maxTokens + 600,
          temperature: 0.2,
          ...(json ? { response_format: { type: "json_object" } } : {}),
        }),
        signal: AbortSignal.timeout(attemptTimeout(deadline)),
      })
      if (!r.ok) {
        await logAiInvocation({
          feature,
          provider: "vercel-ai-gateway",
          modelRef: model,
          tenantId: TENANT_ID(),
          latencyMs: Date.now() - startedAt,
          status: "error",
          error: `gateway HTTP ${r.status}`,
          metadata: { http_status: r.status },
        })
        continue
      }
      const j = await r.json()
      const out = (j.choices?.[0]?.message?.content as string) || ""
      const usage = {
        inputTokens: j?.usage?.prompt_tokens ?? null,
        outputTokens: j?.usage?.completion_tokens ?? null,
      }
      if (out.trim()) {
        await logAiInvocation({
          feature,
          provider: "vercel-ai-gateway",
          modelRef: model,
          tenantId: TENANT_ID(),
          ...usage,
          latencyMs: Date.now() - startedAt,
          status: "success",
        })
        return out
      }
      await logAiInvocation({
        feature,
        provider: "vercel-ai-gateway",
        modelRef: model,
        tenantId: TENANT_ID(),
        ...usage,
        latencyMs: Date.now() - startedAt,
        status: "error",
        error: "gateway returned empty content",
        metadata: { reason: "empty_content" },
      })
    } catch (e) {
      await logAiInvocation({
        feature,
        provider: "vercel-ai-gateway",
        modelRef: model,
        tenantId: TENANT_ID(),
        latencyMs: Date.now() - startedAt,
        status: e instanceof Error && /timeout|abort/i.test(`${e.name} ${e.message}`) ? "timeout" : "error",
        error: e instanceof Error ? e.message : String(e),
      })
      continue
    }
  }
  return null
}

type GatewayToolCall = { id: string; name: string; args: Record<string, unknown> }

/** Tool-calling loop on the gateway (I-6): the model may call the Pawzsly
 *  tools (src/lib/pawzly/tools.ts) for up to 4 rounds; every call executes
 *  through the same server paths a human click uses, and the final answer
 *  is worded ONLY from tool results. Returns null when the gateway is
 *  unreachable — the caller then runs today's code-decides pipeline
 *  unchanged. A first response with content and no tool calls IS the
 *  answer (the degrade-to-today path). Triage never runs through here:
 *  the clinical path's behavior is untouched. */
async function gatewayWithTools(args: {
  system: string
  history: { role: string; content: string }[]
  message: string
  user: any
  deadline?: number
  /** M6: the router actor resolved once per chat turn — every tool
   *  execution below goes through the intent router under this actor
   *  (lens + active grant). The model never calls the executor
   *  directly, and no request cookie is handed to the tools. */
  routerActor: RouterActor
}): Promise<{ reply: string; cards: ToolCard[]; actions: ToolAction[]; usedTools: boolean } | null> {
  if (!GATEWAY_KEY) return null
  const deadline = args.deadline ?? 0
  const seen = new Map<string, ToolCard>()
  const cards: ToolCard[] = []
  const actions: ToolAction[] = []
  let usedTools = false
  for (const model of MODELS) {
    const convo: any[] = [
      { role: "system", content: args.system },
      ...args.history,
      { role: "user", content: args.message },
    ]
    let modelFailed = false
    for (let round = 0; round <= 4; round++) {
      if (budgetSpent(deadline)) return null
      const startedAt = Date.now()
      let j: any = null
      try {
        const r = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
          method: "POST",
          headers: { "content-type": "application/json", Authorization: `Bearer ${GATEWAY_KEY}` },
          body: JSON.stringify({
            model,
            messages: convo,
            tools: PAWZSLY_TOOLS,
            tool_choice: "auto",
            max_tokens: 1000,
            temperature: 0.2,
          }),
          signal: AbortSignal.timeout(attemptTimeout(deadline)),
        })
        if (!r.ok) {
          await logAiInvocation({
            feature: "pawzsly_tool_loop",
            provider: "vercel-ai-gateway",
            modelRef: model,
            tenantId: TENANT_ID(),
            latencyMs: Date.now() - startedAt,
            status: "error",
            error: `gateway HTTP ${r.status}`,
            metadata: { http_status: r.status, round },
          })
          modelFailed = true
          break
        }
        j = await r.json()
      } catch (e) {
        await logAiInvocation({
          feature: "pawzsly_tool_loop",
          provider: "vercel-ai-gateway",
          modelRef: model,
          tenantId: TENANT_ID(),
          latencyMs: Date.now() - startedAt,
          status: "error",
          error: e instanceof Error ? e.message : String(e),
          metadata: { round },
        })
        modelFailed = true
        break
      }
      const msg = j?.choices?.[0]?.message || {}
      const usage = {
        inputTokens: j?.usage?.prompt_tokens ?? null,
        outputTokens: j?.usage?.completion_tokens ?? null,
      }
      const rawCalls: any[] = Array.isArray(msg.tool_calls) ? msg.tool_calls : []
      const calls: GatewayToolCall[] = rawCalls
        .map((tc) => {
          let parsed: Record<string, unknown> = {}
          try {
            parsed = JSON.parse(String(tc?.function?.arguments || "{}"))
          } catch { /* malformed args → the tool answers with its own guard */ }
          return { id: String(tc?.id || ""), name: String(tc?.function?.name || ""), args: parsed }
        })
        .filter((c) => c.name)
      if (!calls.length) {
        const out = String(msg.content || "").trim()
        await logAiInvocation({
          feature: "pawzsly_tool_loop",
          provider: "vercel-ai-gateway",
          modelRef: model,
          tenantId: TENANT_ID(),
          ...usage,
          latencyMs: Date.now() - startedAt,
          status: out ? "success" : "error",
          ...(out ? {} : { error: "gateway returned empty content" }),
          metadata: { round, used_tools: usedTools },
        })
        if (out) return { reply: out, cards, actions, usedTools }
        modelFailed = true
        break
      }
      // Execute this round's calls through the real server paths.
      usedTools = true
      convo.push({ role: "assistant", content: msg.content ?? null, tool_calls: rawCalls })
      for (const call of calls) {
        // M6: every tool execution is a router client — the router
        // validates the intent (purpose, capability, object, lens,
        // grant), mints a scoped actor token, and writes the §2.6
        // event row. The old cookie-replay path is retired: no cookie
        // or origin is passed to the tools anymore.
        const res = await executeToolViaRouter({
          actor: args.routerActor,
          tool: call.name,
          toolArgs: call.args,
          ctx: {
            user: args.user,
            tenantId: TENANT_ID(),
            userMessage: args.message,
          },
          seen,
        })
        for (const c of res.cards || []) {
          if (!cards.some((x) => x.id === c.id)) cards.push(c)
        }
        for (const a of res.actions || []) actions.push(a)
        convo.push({ role: "tool", tool_call_id: call.id, content: res.text.slice(0, 3000) })
      }
      if (round === 4) {
        // Tool budget spent: one final worded answer grounded only in the
        // tool results already in the conversation (no tools offered).
        const final = await gateway(
          [
            {
              role: "system",
              content:
                "You are Pawzly. Answer the shopper now in under 110 words using ONLY the tool results in this conversation. Never invent products, prices, pets, orders, or outcomes. If a tool said something didn't happen, say so plainly.",
            },
            ...convo.filter((m) => m.role !== "system").map((m) => ({
              role: m.role === "tool" ? "user" : m.role,
              content: String(m.content || "").slice(0, 1200),
            })),
          ],
          260,
          false,
          "pawzsly_tool_loop",
          deadline,
        )
        if (final) return { reply: final.trim(), cards, actions, usedTools }
        modelFailed = true
      }
    }
    if (!modelFailed) return null
    // fall through to the next model
  }
  return null
}

async function petContext(user: { email?: string; authUserId?: string }): Promise<string> {
    const email = String(user.email || "").toLowerCase()
    const seen = new Map<string, string>()
    const addPet = (name: string, bits: (string | null)[]) => {
      const key = String(name || "").trim().toLowerCase()
      if (!key || seen.has(key)) return
      seen.set(key, `${String(name).trim()} (${bits.filter(Boolean).join(", ") || "dog"})`)
    }
    // 1) Registered pets (dogs table, via customer record)
    const customers = (await repo.list("customers")) as any[]
    const customer = customers.find((c) => String(c.email || "").toLowerCase() === email || c.userId === user.authUserId)
    if (customer) {
      const dogs = (await repo.list("dogs")) as any[]
      for (const d of dogs.filter((d) => d.customerId === customer.id).slice(0, 4)) {
        addPet(d.name, [d.breedName || d.breed, d.weightLbs ? `${d.weightLbs} lb` : null, d.birthDate ? `born ${String(d.birthDate).slice(0, 10)}` : null])
      }
    }
    // 2) Pets from grooming bookings (pet name/breed live on the booking row —
    //    a customer can book with a pet that's never registered in dogs)
    if (email) {
      const bookings = (await repo.list("bookings")) as any[]
      for (const b of bookings) {
        if (String(b.email || "").toLowerCase() !== email) continue
        if (!b.dogName) continue
        addPet(b.dogName, [b.breed, b.weightLbs ? `${b.weightLbs} lb` : null, b.size ? `size ${b.size}` : null])
        if (seen.size >= 4) break
      }
    }
    return [...seen.values()].join("; ")
}

// Shared with the recommendations route — pets the signed-in user owns,
// from registrations AND bookings.
export { petContext }

async function productQuery(message: string, reply: string, pets: string, deadline = 0) {
  const out = await gateway(
    [
      {
        role: "system",
        content:
          'You pick a pet-store search for a shopper. Reply JSON only: {"shop":boolean,"query":string,"reason":string}. shop=true only if the shopper asks for or would clearly benefit from buying a product. query = 2-5 plain words a store search would match (include dog or cat if known). reason = under 10 words.',
      },
      { role: "user", content: `Shopper: ${message}\nPets on file: ${pets || "none"}\nAssistant reply: ${reply.slice(0, 400)}` },
    ],
    120,
    true,
    "pawzsly_product_pick",
    deadline,
  )
  if (!out) return null
  try {
    const j = JSON.parse(out)
    return j.shop && typeof j.query === "string" && j.query.trim() ? { query: j.query.trim().slice(0, 80), reason: String(j.reason || "").slice(0, 80) } : null
  } catch {
    return null
  }
}

/** Algolia hit → chat product card. The one mapping every card in this
 *  route uses (search picks and drawer-open picks alike). */
function toProductCard(p: SearchProductResult, reason: string) {
  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    brand: p.brand || "",
    short_description: "",
    price: p.priceCents,
    image: p.image || "",
    reason,
    inStock: undefined as boolean | undefined,
  }
}

type ChatCard = ReturnType<typeof toProductCard>

/** Join the catalog's stock truth onto Algolia-sourced cards by item id.
 *  Algolia carries no availability, so without this a sold-out product
 *  offered Add to Bag in chat while its shop card said Sold Out. Only an
 *  explicit false gates the card — an unresolvable id stays undefined
 *  (unknown availability is not sold out). Never throws: on any failure
 *  the cards go out exactly as before. */
async function attachStock(cards: ChatCard[]): Promise<ChatCard[]> {
  if (!cards.length) return cards
  try {
    const stock = await getCatalogStockByIds(cards.map((c) => c.id))
    for (const c of cards) {
      const v = stock.get(c.id)
      if (v !== undefined) c.inStock = v
    }
  } catch { /* cards ship without the flag rather than not at all */ }
  return cards
}

// ---------------------------------------------------------------------------
// Book mode. Pawzsly reads the SAME slot truth the booking flow renders
// (lib/booking/availability: operating hours + bookings + blocked times)
// and CAPTURES the booking the way the 5-step flow does — pet,
// breed/weight, services, date, time — across the whole conversation
// (lib/pawzly/booking-capture), instead of answering each message in
// isolation and dumping the day's full slot list on repeat. When the
// capture is complete he presents the PRE-CHECK; on "book it" from a
// signed-in customer he creates the real booking through
// /api/bookings/checkout — the flow's own spine, so pricing, slot
// enforcement, Stripe, and the emails all stay single-sourced — and
// hands back the two links that finish the job: complete your
// checkout, and complete your pre check-in. Guests get the pre-check
// plus a booking-flow link carrying everything captured, so sign-in
// is the only step they repeat.
// ---------------------------------------------------------------------------

type BookTurn = { reply: string; links: { label: string; href: string }[] }

const FLOW_LINK = { label: "Book an appointment", href: "/book/appointment" }
const PRECHECK_LINK = { label: "Complete your pre check-in", href: "/customer/appointments" }

function money(cents: number): string {
  return `$${(cents / 100).toFixed(2).replace(/\.00$/, "")}`
}

type OnFilePet = { id: string | null; name: string; breedName: string | null; weightLbs: number | null }

async function petsOnFileFor(user: any): Promise<OnFilePet[]> {
  if (!user) return []
  const out: OnFilePet[] = []
    const email = String(user.email || "").toLowerCase()
    const customers = (await repo.list("customers")) as any[]
    const customer = customers.find((c) => String(c.email || "").toLowerCase() === email || c.userId === user.authUserId)
    if (customer) {
      const dogs = (await repo.list("dogs")) as any[]
      for (const d of dogs.filter((d) => d.customerId === customer.id).slice(0, 4)) {
        out.push({ id: d.id ? String(d.id) : null, name: String(d.name || ""), breedName: d.breedName || d.breed || null, weightLbs: d.weightLbs ? Number(d.weightLbs) : null })
      }
    }
    if (email) {
      const bookings = (await repo.list("bookings")) as any[]
      for (const b of bookings) {
        if (String(b.email || "").toLowerCase() !== email || !b.dogName) continue
        if (out.some((p) => p.name.toLowerCase() === String(b.dogName).toLowerCase())) continue
        out.push({ id: null, name: String(b.dogName), breedName: b.breed || null, weightLbs: b.weightLbs ? Number(b.weightLbs) : null })
        if (out.length >= 4) break
      }
    }
  return out.filter((p) => p.name)
}

function prefillUrl(cap: Capture): string {
  const sp = new URLSearchParams()
  if (cap.services.length) sp.set("svc", cap.services.map((s) => s.id).join(","))
  if (cap.date) sp.set("date", ymdToIso(cap.date))
  if (cap.time) sp.set("time", cap.time)
  if (cap.petName) sp.set("pet", cap.petName)
  if (cap.breedName) sp.set("breed", cap.breedName)
  if (cap.weightLbs) sp.set("weight", String(cap.weightLbs))
  const q = sp.toString()
  return q ? `/book/appointment?${q}` : "/book/appointment"
}

function preCheckText(cap: Capture, priceFor: (s: CaptureService) => string): string {
  const svcLines = cap.services.map((s) => {
    const pr = priceFor(s)
    return `${s.name}${pr ? ` (${pr})` : ""}`
  })
  let est = 0
  let priced = true
  // estimated subtotal only when every service priced at the pet's size
  const cents = cap.services.map((s) => {
    const row = s as CaptureService & { _cents?: number | null }
    return row._cents ?? null
  })
  if (cents.some((c) => c == null)) priced = false
  else est = cents.reduce((a: number, c) => a + (c || 0), 0)
  return [
    `Here's your pre-check — give it a once-over before I book it:`,
    `• Pup: ${cap.petName}${cap.breedName ? ` — ${cap.breedName}` : ""}${cap.weightLbs ? `, ${cap.weightLbs} lbs` : ""}`,
    `• Services: ${svcLines.join(" + ")}`,
    `• When: ${cap.date ? ymdLabel(cap.date) : ""} at ${cap.time}`,
    priced && est > 0 ? `Estimated subtotal ${money(est)} before tax — the final total is confirmed before you pay.` : "",
  ].filter(Boolean).join("\n")
}

async function createBookingFromChat(cap: Capture, req: NextRequest): Promise<BookTurn> {
  const origin = req.nextUrl.origin
  const res = await fetch(`${origin}/api/bookings/checkout`, {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: req.headers.get("cookie") || "" },
    body: JSON.stringify({
      dogId: cap.petId || undefined,
      dogName: cap.petName,
      breedName: cap.breedName,
      weightLbs: cap.weightLbs,
      date: cap.date ? ymdToIso(cap.date) : undefined,
      time: cap.time,
      items: cap.services.map((s) => ({ id: s.id, qty: 1 })),
      payMode: "DEPOSIT",
    }),
  }).catch(() => null)
  const data: any = res ? await res.json().catch(() => ({})) : {}
  const names = cap.services.map((s) => s.name).join(" + ")
  const when = `${cap.date ? ymdLabel(cap.date) : ""} at ${cap.time}`
  if (res && res.ok && data.bookingId) {
    if (data.paymentReady && data.url) {
      return {
        reply: `${cap.petName} is on the book — ${names}, ${when}. Two things finish it:\n1. Complete your checkout — pay the deposit and the slot locks in.\n2. Complete your pre check-in — five quick steps (matting, health, needs, behavior, emergency contact) so check-in at the salon takes seconds.`,
        links: [{ label: "Complete your checkout", href: String(data.url) }, PRECHECK_LINK],
      }
    }
    return {
      reply: `${cap.petName} is on the book — ${names}, ${when}. Nothing is due online for this one; the salon settles up at the visit. Your pre check-in is ready whenever you are — five quick steps that save time at the salon.`,
      links: [{ label: "View your booking", href: String(data.url || "/customer/appointments") }, PRECHECK_LINK],
    }
  }
  const errText = typeof data?.error === "string" ? data.error : "the booking didn't go through"
  return {
    reply: `That hit a snag — ${errText} Everything you told me is still captured; adjust what's needed and say "book it" again.`,
    links: [FLOW_LINK],
  }
}

async function bookTurn(args: {
  history: { role: string; content: string }[]
  message: string
  user: any
  req: NextRequest
}): Promise<BookTurn | null> {
  const { history, message, user, req } = args
  const today = chicagoToday()
  const itemRows = (await listBookableServiceItems()) as any[]
  const services: CaptureService[] = itemRows
    .map((r) => ({ id: String(r.id), name: String(r.name || ""), isPackage: !!r.isPackage }))
    .filter((s) => s.name)
  if (!services.length) return null
  const rowById = new Map(itemRows.map((r) => [String(r.id), r]))
  const onFile = await petsOnFileFor(user)
  const cap = extractCapture(history, message, services, onFile, today)
  // Registry fill: a pet matched on file already carries breed/weight.
  if (cap.petName) {
    const reg = onFile.find((p) => p.name.toLowerCase() === cap.petName!.toLowerCase())
    if (reg) {
      if (!cap.petId && reg.id) cap.petId = reg.id
      if (!cap.breedName && reg.breedName) cap.breedName = reg.breedName
      if (cap.weightLbs == null && reg.weightLbs != null) cap.weightLbs = reg.weightLbs
    }
  }
  const missing = missingSlots(cap)
  const prevAssistant = [...history].reverse().find((h) => h.role === "assistant")?.content.toLowerCase() || ""

  const centsFor = (s: CaptureService): number | null => {
    const row = rowById.get(s.id)
    if (!row || !cap.weightLbs) return null
    return unitCentsFor(row, sizeTierFromWeight(cap.weightLbs))
  }
  const priceFor = (s: CaptureService): string => {
    const cents = centsFor(s)
    if (cents != null) return money(cents)
    const row = rowById.get(s.id)
    const raw = row?.price != null ? String(row.price).trim() : ""
    return raw ? (raw.startsWith("$") ? raw : `$${raw}`) : ""
  }
  for (const s of cap.services) (s as CaptureService & { _cents?: number | null })._cents = centsFor(s)

  const dayTimesText = async (date: Ymd): Promise<string> => {
    const avail = await getDayAvailability(ymdToIso(date), 120)
    const label = ymdLabel(date)
    if (!avail) return "I couldn't reach the book just now — give it a moment and ask again."
    if (avail.closed) return `${label} — ${avail.reason.toLowerCase()}. Another day that week? Name it and I'll check the book.`
    if (!avail.times.length) return `${label} is fully booked right now. Another day may have room — name the day and I'll check it.`
    const morning = avail.times.filter((t) => parseTimeToMin(t) < 12 * 60)
    const afternoon = avail.times.filter((t) => parseTimeToMin(t) >= 12 * 60)
    const bits: string[] = []
    if (morning.length) bits.push(`Morning: ${presentDaypart(morning, "morning")}`)
    if (afternoon.length) bits.push(`Afternoon: ${presentDaypart(afternoon, "afternoon")}`)
    return `Openings on ${label} —\n${bits.join("\n")}\nWhich time suits${cap.petName ? ` for ${cap.petName}` : ""}?`
  }

  const nextQuestion = (slot: string): string => {
    if (slot === "pet") {
      return onFile.length
        ? `Who's this appointment for? I have ${onFile.map((p) => p.name).join(", ")} on file — or tell me your pup's name.`
        : "What's your pup's name?"
    }
    if (slot === "breedWeight") {
      if (!cap.breedName && cap.weightLbs == null) return `What breed is ${cap.petName}, and about how much do they weigh (in pounds)?`
      if (!cap.breedName) return `What breed is ${cap.petName}?`
      return `And about how much does ${cap.petName} weigh, in pounds?`
    }
    if (slot === "package") {
      const pkgs = services.filter((s) => s.isPackage)
      const lines = pkgs.map((s) => {
        const pr = priceFor(s)
        return `• ${s.name}${pr ? ` — ${pr}` : ""}`
      })
      return `Which groom would you like${cap.petName ? ` for ${cap.petName}` : ""}?\n${lines.join("\n")}\nAdd-ons like a nail trim can ride along — just name them.`
    }
    if (slot === "date") return "What day works for you? A weekday or a date is fine — or say \"anytime\" and I'll find the first opening."
    return "Which time suits?"
  }

  // — "Book it" against a pre-check that was just presented.
  if (captureReady(cap) && isBookConfirm(message) && !carriesNewSlot(message, today) && prevAssistant.includes("pre-check")) {
    if (!user) {
      return {
        reply: `${preCheckText(cap, priceFor)}\nOne last step is sign-in — tap Finish booking and the flow opens with all of this filled in; you check it over and pay the deposit there.`,
        links: [{ label: "Finish booking", href: prefillUrl(cap) }],
      }
    }
    return createBookingFromChat(cap, req)
  }

  // — Complete capture: validate the exact slot, then the PRE-CHECK.
  if (captureReady(cap)) {
    const slot = await checkSlotAvailable(ymdToIso(cap.date!), cap.time!)
    if (slot && slot.ok === false) {
      const alt = await dayTimesText(cap.date!)
      return {
        reply: `${cap.time} on ${ymdLabel(cap.date!)} won't work — ${slot.reason} Here's what that day still has:\n${alt}`,
        links: [FLOW_LINK],
      }
    }
    if (!user) {
      return {
        reply: `${preCheckText(cap, priceFor)}\nIf that all looks right, tap Finish booking — you'll sign in, see it in the flow with everything filled in, and pay the deposit to lock it in.`,
        links: [{ label: "Finish booking", href: prefillUrl(cap) }],
      }
    }
    return {
      reply: `${preCheckText(cap, priceFor)}\nSay "book it" and I'll put it on the book — you'll get your checkout link for the deposit and your pre check-in link right after.`,
      links: [],
    }
  }

  // — Earliest-opening asks: "anytime", "first available", "before Sat".
  const deadline = parseBeforeDeadline(message, today)
  if ((deadline || /\bany ?time\b|\bearliest\b|\bfirst available\b|\bsoonest\b|\bnext available\b/i.test(message)) && !cap.time) {
    const found = await findEarliestOpenings({ from: today, untilExclusive: deadline, daysWanted: 2, perDay: 3 })
    if (found.length) {
      const lines = found.map((f) => `• ${f.label} — ${joinTimes(f.times)}`)
      const rest = missing.filter((s) => s !== "date" && s !== "time")
      const tail = rest.length ? `\n${nextQuestion(rest[0])}` : "\nTell me which time you'd like and I'll take it from there."
      return {
        reply: `First openings I can find${deadline ? ` before ${ymdLabel(deadline)}` : ""}:\n${lines.join("\n")}${tail}`,
        links: [FLOW_LINK],
      }
    }
    return {
      reply: deadline
        ? `Nothing's open before ${ymdLabel(deadline)} — want me to look at later days?`
        : "Nothing open in the next few days — want me to look further out?",
      links: [FLOW_LINK],
    }
  }

  // — A day is chosen, time isn't: that day's openings, capped.
  if (cap.date && !cap.time) {
    const times = await dayTimesText(cap.date)
    const rest = missing.filter((s) => s !== "time" && s !== "date")
    return {
      reply: rest.length ? `${times}\nAlso — ${nextQuestion(rest[0]).charAt(0).toLowerCase()}${nextQuestion(rest[0]).slice(1)}` : times,
      links: [FLOW_LINK],
    }
  }

  // — Mid-capture: the next missing slot, in wizard order.
  const anySlot = !!(cap.petName || cap.services.length || cap.date || cap.time)
  const intent = /\b(book|schedule|appointment|groom|bath|haircut|nails?|opening|available|anytime)\b/i.test(message)
  if (missing.length && (anySlot || intent)) {
    return { reply: nextQuestion(missing[0]), links: [FLOW_LINK] }
  }
  return null
}


// Drawer-open picks: real products shown the moment the chat opens, before
// the shopper types anything. Same Algolia source and card mapping as the
// search path; only the queries differ — species staples when the shopper's
// pet is known, a dog + cat staple mix otherwise. Queries are plain store
// search terms (the same shape the picker produces); no product is ever
// named here, so an empty index honestly yields an empty list.
const OPEN_CARD_CAP = 4 // same card count the search path returns
// Each plan leg displays at most `want` cards but searches a deeper pool:
// searchAlgoliaProducts filters undisplayable hits (no slug, zero price)
// AFTER the index answers, so a shallow pool can come back all-filtered.
const OPEN_POOL = 8

async function openProducts(species: "dog" | "cat" | null) {
  const plans: Array<[string, number]> =
    species === "dog"
      ? [["dog food", 2], ["dog treats", 2], ["dog toys", 2]]
      : species === "cat"
        ? [["cat food", 2], ["cat treats", 2], ["cat toys", 2]]
        : [["dog food", 2], ["cat food", 2], ["dog treats", 2], ["cat treats", 2]]
  const seen = new Set<string>()
  const out: ReturnType<typeof toProductCard>[] = []
  for (const [query, want] of plans) {
    if (out.length >= OPEN_CARD_CAP) break
    const found = isAlgoliaConfigured() ? await searchAlgoliaProducts(query, OPEN_POOL) : []
    let took = 0
    for (const p of found) {
      if (took >= want || out.length >= OPEN_CARD_CAP) break
      if (seen.has(p.id)) continue
      seen.add(p.id)
      out.push(toProductCard(p, query.charAt(0).toUpperCase() + query.slice(1)))
      took++
    }
  }
  return attachStock(out)
}

export async function POST(req: NextRequest) {
  // The request budget (see the note above gateway): 38s of the 45s
  // function limit, leaving room for the deterministic fallbacks + response.
  const deadline = Date.now() + 38_000
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "anon"
  if (limited(ip)) return NextResponse.json({ message: "You're sending messages quickly — give me a moment and try again." }, { status: 429 })

  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 })
  }
  const message = String(body?.message || "").trim().slice(0, 1500)
  // Pawzsly's operating context, set by the chat header's hamburger menu.
  // Anything unrecognized falls back to Shop — the chat's original behavior.
  const context: PawzslyContext = isPawzslyContext(body?.context) ? body.context : "shop"
  // Drawer-open request: no shopper message yet — the client asks for the
  // greeting + product picks shown the moment the drawer opens.
  const isOpen = body?.open === true
  if (!message && !isOpen) return NextResponse.json({ error: "message_required" }, { status: 400 })
  const history = (Array.isArray(body?.history) ? body.history : [])
    .slice(-24)
    .map((h: any) => ({ role: h.role === "user" ? "user" : "assistant", content: String(h.content || "").slice(0, 1200) }))

  const { user } = await sessionForSiteFlow().catch(() => ({ user: null as any }))
  // M6: resolve the router actor once per turn (M3 capability actor:
  // roles + per-grant capabilities + the session's active grant). A
  // null resolution is a guest actor — guests keep chatting under the
  // guest lens, exactly as before; the router, not the cookie, scopes
  // every tool execution that follows.
  const capabilityActor = await resolveCapabilityActor().catch(() => null)
  const routerActor: RouterActor = capabilityActor
    ? actorFromCapabilityActor(capabilityActor)
    : guestActor()
  const mode = body?.mode === "general" ? "general" : "pet"
  // pgvector grounding (owner direction, 2026-10-22): retrieve the closest
  // chunks from the platform's own catalog / policies / help library / vet
  // knowledge base and hand them to the model as verified facts, extending
  // its context instead of stacking more calls. Fail-open — null when the
  // store is empty or slow, and the conversation proceeds ungrounded
  // exactly as before. Skipped for the drawer-open greeting (no message).
  const ragBlock = message ? await getPawzslyGrounding(message) : null
  const ragSuffix = ragBlock ? `\n\n${ragBlock}` : ""
  // Breed-library step (2026-10-25 fix): when the message NAMES a
  // catalogued breed, execute get_breed_info HERE, deterministically,
  // through the intent router — the same validated, token-scoped,
  // audited execution a model-chosen call takes. This step exists
  // because the tool loop below is gated on the triage engine producing
  // no message, and the triage classifier words a reply for ordinary
  // questions — so the model-chosen tool path never ran and breed
  // questions were answered from model memory with figures that
  // contradict the library (probe: Irish Water Spaniel). The library
  // entry is then handed to every wording path below as grounding
  // (breedSuffix), and when a breed-facts question's reply would
  // otherwise be the triage wording standing unrevised, the library
  // entry itself is the answer (see the substitution after section 2b).
  // A governor decline is respected: no facts are injected and no
  // substitution happens. Fail-open throughout — a detection or
  // execution failure leaves the conversation exactly as it was.
  let breedSuffix = ""
  let breedProfile: BreedProfile | null = null
  if (message && (context === "shop" || context === "learn")) {
    const breedHit = await findBreedInMessage(message).catch(() => null)
    if (breedHit) {
      const res = await executeToolViaRouter({
        actor: routerActor,
        tool: "get_breed_info",
        toolArgs: { species: breedHit.species, breedName: breedHit.name },
        ctx: { user, tenantId: TENANT_ID(), userMessage: message },
        seen: new Map<string, ToolCard>(),
      }).catch(() => null)
      if (res && !res.declined && res.text.startsWith("Breed profile for")) {
        breedSuffix =
          `\n\nBREED LIBRARY — the platform's own breed catalogue entry for ${breedHit.name}. For anything about this breed (life span, weight, size, temperament, care), use ONLY these facts — never breed figures from memory:\n${res.text}`
        breedProfile = await getBreedProfile(breedHit.species, breedHit.name).catch(() => null)
      }
    }
  }
  // Pet context: prefer the activePet from the frontend store (header dropdown,
  // works for guests), fall back to database lookup for logged-in users.
  // In "general" mode (shopping for someone else), don't include pet context.
  let pets = ""
  let species: "dog" | "cat" | null = null
  if (mode === "pet") {
    const activePet = body?.activePet
    if (activePet?.name) {
      // From the usePetProfile store (client-side, works for guests)
      const bits = [
        activePet.breed || null,
        activePet.weightLbs ? `${activePet.weightLbs} lb` : null,
        activePet.size ? `size ${activePet.size}` : null,
      ].filter(Boolean)
      pets = `${activePet.name} (${bits.join(", ") || activePet.species || "pet"}) [active]`
      const sp = String(activePet.species || "").toLowerCase()
      species = sp === "cat" ? "cat" : sp === "dog" ? "dog" : null
    } else if (user) {
      // Fall back to database for logged-in users
      pets = await petContext(user)
      // Pets on file resolve from dog registrations + dog bookings.
      if (pets) species = "dog"
    }
  }

  // Drawer-open path: greet and put real product cards in front of the
  // shopper immediately — no picker, no triage, nothing to persist yet.
  if (isOpen) {
    // Non-Shop contexts open on their own greeting; product picks on open
    // are a Shop-context behavior and stay exactly as they were.
    if (context !== "shop") {
      return NextResponse.json({
        message: PAWZSLY_CONTEXT_META[context].greeting,
        urgency: "INFO",
        red_flags: [],
        escalate_to_vet: false,
        products: [],
        triage_id: null,
        session_id: null,
        signed_in: Boolean(user),
        context,
      })
    }
    const products = await openProducts(species)
    const petName = pets ? pets.split(";")[0].split("(")[0].trim() : ""
    return NextResponse.json({
      message: products.length
        ? petName
          ? `Here are some picks for ${petName} to get you started:`
          : "Here are some picks to get you started:"
        : "Hey! I'm Pawzsly. How can I help your pet today? Describe any symptoms or ask me about products.",
      urgency: "INFO",
      red_flags: [],
      escalate_to_vet: false,
      products,
      triage_id: null,
      session_id: null,
      signed_in: Boolean(user),
    })
  }

  // Per-context reply state. Shop and Tele-triage run the original
  // pipeline at the bottom; the other contexts fill these in their own
  // branches. Nothing below invents data: each branch either reads a real
  // source or says so.
  let reply = ""
  let urgency = "INFO"
  let redFlags: any[] = []
  let escalate = false
  let products: any[] = []
  let links: { label: string; href: string }[] = []
  let actions: ToolAction[] = []
  let triageId: string | null = null
  let triageSessionId: string | null = null
  let triageUnavailable = false
  // The session's disposition (architecture document §2), resolved in
  // the triage context below when the engine classified — null when no
  // disposition was decided (other contexts, or no verdict to route).
  let dispositionDecision: DispositionDecision | null = null

  if (context === "telemedicine") {
    // Consults are requestable today (the §19 hub is live); the vet
    // roster is still empty, so the reply states exactly that and
    // links the real doors — never a promised live visit.
    reply = TELEMEDICINE_STATUS
    actions = [{ type: "context", context: "triage", label: "Start tele-triage" }]
    links = [
      { label: "Telemedicine", href: "/customer/health/telemedicine" },
      { label: "Book an appointment", href: "/book/appointment" },
    ]
  } else if (context === "book") {
    // The capture machine first: it remembers the conversation, fills
    // the booking slots in wizard order, presents the pre-check, and
    // books for real on confirmation. Anything it doesn't claim (a
    // services question with no booking in motion) falls through to
    // the services-grounded conversational path below.
    const turn = await bookTurn({ history, message, user, req }).catch(() => null)
    if (turn) {
      reply = turn.reply
      links = turn.links
    } else {
    // Booking mode: answer from the shop's real services list (the same
    // CMS services the site renders), then hand off to the real booking
    // flow. Pawzsly never claims a completed booking.
    const serviceRows = ((await repo.list("services")) as any[]).filter((s) => s.visible !== false)
    const svcLines = serviceRows
      .slice(0, 14)
      .map((s) => {
        const nm = String(s.title || s.name || "").trim()
        if (!nm) return ""
        const raw = s.price != null ? String(s.price).trim() : ""
        const pr = raw ? ` — ${raw.startsWith("$") || /[a-z]/i.test(raw) ? raw : `$${raw}`}` : ""
        return `- ${nm}${pr}`
      })
      .filter(Boolean)
      .join("\n")
    reply =
      (await gateway(
        [
          {
            role: "system",
            content:
              "You are Pawzly in BOOKING mode for All About Pawz, a pet grooming salon and shop in Memphis. Help the visitor pick a service and get booked. " +
              (svcLines
                ? `The salon's real services (name — listed price):\n${svcLines}\n`
                : "The service list could not be loaded; do not name services or prices, just guide them to the booking page. ") +
              "Rules: quote ONLY services and prices from that list; never invent open times or prices; never claim you booked, held, or confirmed anything — booking happens in the booking flow at /book/appointment, which takes about a minute (sign in, pet details, pick services, choose a time). You CAN check real appointment availability: if the visitor asks about openings and hasn't named a specific day, ask which day they want and say you'll check the book for it — never say you can't check availability. If asked about a deposit, say the booking flow shows the exact deposit before they confirm — never state a deposit amount yourself. Keep it brief and practical. Never mention suppliers or internal sourcing." + ragSuffix,
          },
          ...history,
          { role: "user", content: pets ? `${message}\n\n(Pets on file: ${pets})` : message },
        ],
        350,
        false,
        "pawzsly_book",
        deadline,
      )) || ""
    if (!reply) {
      reply = svcLines
        ? `Here's what we book:\n${svcLines}\n\nBooking takes about a minute — pick your services and a time in the booking flow and you're set.`
        : "You can book a grooming appointment online — it takes about a minute: pick your services, choose a time, and you're set."
    }
    links = [{ label: "Book an appointment", href: "/book/appointment" }]
    }
  } else if (context === "learn") {
    // Learn mode: grounded in the real Pawzsly U catalog — the same
    // library the /pawzsly-u pages serve. Keyword-match the question
    // against article titles; only matched articles may be named/linked.
    const entries = getCatalogEntries()
    const STOPWORDS = new Set([
      "what", "how", "when", "why", "who", "your", "yours", "with", "that", "this",
      "does", "should", "would", "could", "about", "from", "into", "have", "has",
      "the", "and", "are", "can", "for", "tell", "about", "please",
    ])
    const words = [
      ...new Set(
        message
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length > 2 && !STOPWORDS.has(w)),
      ),
    ]
    const matched = entries
      .map((e) => {
        const t = e.title.toLowerCase()
        const g = e.group.toLowerCase()
        let score = 0
        for (const w of words) {
          if (t.includes(w)) score += 2
          if (g.includes(w)) score += 1
        }
        return { e, score }
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .map((x) => x.e)
    const topicNames = getCatalogTopics().map((t) => t.name).join(", ")
    // The Learning Center joins Learn mode: the published career programs
    // and pathways from the lms schema — the same catalog the customer
    // portal's Learn section serves. Program questions are answered from
    // these rows alone; a program is never named that isn't published.
    const programs = await pgQuery<{
      title: string
      course_type: string | null
      total_clock_hours: number | null
      total_estimated_hours: number | null
    }>(
      `SELECT title, course_type, total_clock_hours, total_estimated_hours
         FROM lms.courses WHERE is_published ORDER BY sort_order, title`,
    )
    const pathwayNames = (
      await pgQuery<{ name: string }>(
        `SELECT name FROM lms.pathways WHERE is_published ORDER BY name`,
      )
    ).map((p) => p.name)
    const programIntent =
      /course|program|classes|career|become|enroll|training|certificate|school|study|learn to|groomer|technician|trainer|sitter/i.test(
        message,
      )
    const matchedPrograms = programs
      .map((p) => {
        const t = p.title.toLowerCase()
        let score = 0
        for (const w of words) if (t.includes(w)) score += 2
        // Vocation words that name a program family without literally
        // appearing in its title ("groomer" vs "Pet Grooming").
        if (/groom/i.test(message) && /groom/i.test(p.title)) score += 2
        if (/train/i.test(message) && /train/i.test(p.title)) score += 2
        if (/vet/i.test(message) && /veterinary/i.test(p.title)) score += 2
        return { p, score }
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4)
      .map((x) => x.p)
    const hoursOf = (p: { total_clock_hours: number | null; total_estimated_hours: number | null }) =>
      p.total_clock_hours
        ? `${p.total_clock_hours} clock hours`
        : p.total_estimated_hours
          ? `about ${p.total_estimated_hours} hours`
          : ""
    let programReply: string | null = null
    let programLinks: { label: string; href: string }[] | null = null
    if (programIntent && matchedPrograms.length) {
      programReply =
        `The Learning Center offers ${matchedPrograms.length === 1 ? "this program" : "these programs"}:\n` +
        matchedPrograms
          .map((p) => `• ${p.title}${hoursOf(p) ? ` — ${hoursOf(p)}` : ""}`)
          .join("\n") +
        `\nYou can see the full program${matchedPrograms.length === 1 ? "" : "s"} and enroll in the Learning Center — and if you're signed in, there's an AI tutor there that works through the course material with you.`
      programLinks = [{ label: "Learning Center", href: "/customer/learn" }]
    } else if (programIntent && programs.length) {
      programReply =
        `The Learning Center is our career school — it runs ${programs.length} programs` +
        (pathwayNames.length ? ` across ${pathwayNames.join(", ")}` : "") +
        `. Tell me the work you're aiming for — grooming, veterinary support, training, pet sitting — and I'll name the exact program. The full catalog is in the Learning Center.`
      programLinks = [{ label: "Learning Center", href: "/customer/learn" }]
    }
    const programGrounding = programs.length
      ? ` The Learning Center (All About Pawz's career school) offers these published programs: ${programs.map((p) => p.title).join(", ")}. When the conversation turns to careers, courses, or learning a pet-care trade, recommend the matching program from that list ONLY — never invent a program — and point them to the Learning Center at /customer/learn.`
      : ""
    reply =
      programReply ??
      ((await gateway(
        [
          {
            role: "system",
            content:
              "You are Pawzly in LEARN mode, answering pet-care questions from the Pawzsly U library for All About Pawz in Memphis. " +
              (matched.length
                ? `Pawzsly U articles matched to this question (title — topic):\n${matched.map((e) => `- "${e.title}" (${e.group})`).join("\n")}\nAnswer the question in your own words, briefly and practically, and point them to the matched article(s) for the full guide. You may ONLY name those articles — never invent other articles, guides, or content. `
                : `No Pawzsly U article matched this question. The library's topics are: ${topicNames}. Say plainly that Pawzsly U doesn't have a guide on that yet, name the closest topic area from that list, and offer the library link. Never invent an article. `) +
              "You are not a veterinarian and must not diagnose; for anything urgent, tell them to contact a vet." +
              programGrounding +
              ragSuffix +
              breedSuffix,
          },
          ...history,
          { role: "user", content: message },
        ],
        350,
        false,
        "pawzsly_learn",
        deadline,
      )) || "")
    if (!reply) {
      reply = matched.length
        ? `Pawzsly U has a full guide on that: "${matched[0].title}" — it's linked below.`
        : `Pawzsly U doesn't have a guide on that yet. The library covers ${topicNames} — browse it below, or ask me about one of those.`
    }
    links = matched.length
      ? matched.map((e) => ({ label: e.title, href: e.href }))
      : [{ label: "Browse Pet Education", href: "/pet-education" }]
    if (programLinks) {
      links = [...programLinks, ...links].slice(0, 4)
    } else if (
      reply &&
      programs.some((p) => reply.toLowerCase().includes(p.title.toLowerCase()))
    ) {
      links = [{ label: "Learning Center", href: "/customer/learn" }, ...links].slice(0, 4)
    }
  } else if (context === "manage") {
    if (!user) {
      // Guests get a sign-in prompt — never data.
      reply =
        "Manage mode works on your own account, so I need you signed in first. Sign in and I'll pull up your orders, bookings, and pets right here."
      links = [{ label: "Sign in", href: "/access-customer" }]
    } else {
      // Session-scoped snapshot: every query carries the tenant predicate
      // AND the caller's own identity (customer id / email / auth user id)
      // at the query level — never a whole-table list filtered in memory.
      let snapError = false
      const snap = await withPg(async (c) => {
        const tenant = TENANT_ID()
        const email = String(user.email || "").toLowerCase()
        const cust = await c.query(
          `SELECT id FROM customers WHERE tenant_id=$1 AND (lower(email)=lower($2) OR "userId"=$3) LIMIT 1`,
          [tenant, email, user.authUserId || ""],
        )
        const customerId: string | null = cust.rowCount ? String(cust.rows[0].id) : null
        const petsQ = customerId
          ? await c.query(
              `SELECT name, "breedName", "weightLbs" FROM dogs WHERE tenant_id=$1 AND "customerId"=$2 LIMIT 4`,
              [tenant, customerId],
            )
          : { rows: [] as any[] }
        const bookingsQ = await c.query(
          `SELECT "dogName", service, date, time, status FROM bookings WHERE tenant_id=$1 AND ("customerId"=$2 OR lower(email)=lower($3)) ORDER BY "createdAt" DESC LIMIT 5`,
          [tenant, customerId || "", email],
        )
        const ordersQ = await c.query(
          `SELECT id, total_amount, status, fulfillment_status, tracking_number, created_at FROM commerce_orders WHERE tenant_id=$1 AND (customer_id=$2 OR lower(customer_email)=lower($3) OR lower(email)=lower($3)) ORDER BY created_at DESC LIMIT 5`,
          [tenant, customerId || "", email],
        )
        return { customerId, pets: petsQ.rows, bookings: bookingsQ.rows, orders: ordersQ.rows }
      }).catch(() => {
        snapError = true
        return null
      })

      if (snapError) {
        reply = "I couldn't pull your account details just now — try again in a moment. Your account page has everything in the meantime."
        links = [{ label: "My account", href: "/customer" }]
      } else if (!snap || (!snap.customerId && !snap.bookings.length && !snap.orders.length)) {
        reply =
          "You're signed in, but I couldn't find a customer record linked to this account yet — so there's nothing to show here. Once you've booked or ordered with us, it'll show up in this chat too."
        links = [{ label: "My account", href: "/customer" }]
      } else {
        const petLines =
          snap.pets
            .map((p: any) => `${p.name}${p.breedName ? ` (${p.breedName}${p.weightLbs ? `, ${p.weightLbs} lb` : ""})` : ""}`)
            .join("; ") || "none"
        const bookingLines =
          snap.bookings
            .map(
              (b: any) =>
                `- ${b.service || "Appointment"} for ${b.dogName || "your pet"} on ${b.date}${b.time ? ` at ${b.time}` : ""} — status ${b.status}`,
            )
            .join("\n") || "- none"
        const orderLines =
          snap.orders
            .map((o: any) => {
              const placed = o.created_at ? new Date(o.created_at).toISOString().slice(0, 10) : ""
              return `- Order ${String(o.id).slice(0, 8)}${placed ? ` placed ${placed}` : ""} — ${o.status}${o.fulfillment_status ? ` / ${o.fulfillment_status}` : ""}, total $${o.total_amount}${o.tracking_number ? `, tracking ${o.tracking_number}` : ""}`
            })
            .join("\n") || "- none"
        const dataBlock = `Pets on file: ${petLines}\nRecent bookings:\n${bookingLines}\nRecent orders:\n${orderLines}`
        reply =
          (await gateway(
            [
              {
                role: "system",
                content:
                  "You are Pawzly in MANAGE mode for All About Pawz in Memphis, answering a signed-in customer about THEIR OWN account. Answer ONLY from the account data below — never invent orders, bookings, pets, dates, totals, or tracking numbers. If the answer isn't in the data, say you can't see it here and point them to their account page. Brief and factual.\n\nACCOUNT DATA:\n" +
                  dataBlock,
              },
              ...history,
              { role: "user", content: message },
            ],
            300,
            false,
            "pawzsly_manage",
            deadline,
          )) || ""
        if (!reply) reply = `Here's your account at a glance:\n${dataBlock}`
        links = [
          { label: "My orders", href: "/customer/orders" },
          { label: "My appointments", href: "/customer/appointments" },
        ]
      }
    }
  } else {
  // 1) Triage classification + conversational reply — the in-repo engine
  // (lib/telemedicine/triage-engine.ts, I-7): deterministic red-flag
  // screen → KB retrieval → gateway classification floored by the
  // screen. This replaces the deployed-only `triage-chat` edge function
  // (source never in this repo; silent in production since 2026-10-14).
  let triageMsg = ""
  let engineModel: string | null = null
  let engineDocIds: string[] = []
  let engineFollowUps: string[] = []
  let engineOk = false
  const reportText = [
    ...history.filter((h) => h.role === "user").map((h) => h.content),
    message,
  ].join("\n")
  const triageDocs: KbDoc[] =
    (await withPg((c) => retrieveTriageDocs(c, reportText, species))) ?? []
  const cls = await classifyTriage(
    {
      message,
      history,
      petContext: pets,
      species,
      chat: (msgs, maxTokens, json, feature) => gateway(msgs, maxTokens, json, feature, deadline),
    },
    triageDocs,
  ).catch(() => null)
  if (cls?.ok) {
    engineOk = true
    urgency = cls.urgency
    escalate = cls.escalate
    redFlags = cls.redFlags
    triageMsg = cls.message
    engineModel = cls.model
    engineDocIds = cls.retrievedDocIds
    engineFollowUps = cls.followUpQuestions
  } else {
    engineDocIds = cls?.retrievedDocIds ?? triageDocs.map((d) => d.id)
    // Fail-safe (I-7): in Tele-triage, when the engine cannot classify a
    // symptom report, the surface says so and routes to the emergency
    // directory — no unclassifying fallback improvises reassurance. In
    // Shop context the generic conversational fallback below still
    // answers (shopping help makes no clinical claim; urgency stays
    // INFO and no triage session is written from Shop).
    if (context === "triage") triageUnavailable = true
  }

  if (triageUnavailable) {
    reply =
      "I'm sorry — I can't assess symptoms right now, because the triage assessment isn't available at this moment. If your pet is struggling to breathe, has collapsed, is seizing, is bleeding heavily, can't urinate, or may have eaten something poisonous, please go to an emergency vet right away — don't wait on this chat. Otherwise, book a vet consult below and describe the symptoms there; a veterinarian will review them."
    links = [
      { label: "Find emergency vet near you", href: EMERGENCY_VET_HREF },
      { label: "Book a Dr", href: BOOK_DOCTOR_HREF },
    ]
  } else {
    reply = triageMsg
  }
  if (!reply) {
    reply =
      (await gateway([
        {
          role: "system",
          content:
            "You are Pawzly, the shopping and pet-care helper for All About Pawz in Memphis. Give brief, practical answers. You are not a veterinarian: for anything that sounds urgent (trouble breathing, collapse, seizures, poisoning, bloat, repeated vomiting, blood, inability to urinate) tell them to contact an emergency vet immediately. Never diagnose. Only claim what you can do: answer care questions and suggest products from the store. CRITICAL: Never invent, assume, or hallucinate pet names, breeds, weights, or details. Only reference pets explicitly listed in 'Pets on file'. If no pets are listed, do not mention any specific pet. Never mention suppliers, distributors, or internal sourcing (e.g. CJ Dropshipping). Never say you cannot add items to cart — you can suggest products and the user adds them via the site. Never claim you cannot name, hand-pick, hand out, or recommend specific brands or products — describe the type of product instead, and matching store picks are shown below the reply when available. Never claim the store doesn't carry or endorse specific products — the picks shown below are products the store carries. Never claim you don't have live pricing or can't confirm which picks fall under a price limit — the picks shown below the reply carry their prices." + breedSuffix,
        },
        ...history,
        { role: "user", content: pets ? `${message}\n\n(Pets on file: ${pets})` : message },
      ], 400, false, "pawzsly_chat", deadline)) || ""
  }
  // No live reply (gateway down or budget spent): do NOT early-return.
  // The old early return discarded the deterministic product backstop
  // below, so a gateway outage also hid real shop matches. Fall through
  // with the honest scripted line; the noun backstop still runs and the
  // route still answers 200 — the drawer only shows "unavailable" on a
  // non-200 / empty reply, which this path can no longer produce.
  if (!reply) {
    reply = "I couldn't reach the assistant just now. Please try again in a moment — and for anything urgent, call your vet."
  }

  // urgency / escalate / redFlags were set from the engine result above
  // (defaults INFO / false / [] stand when the engine could not run and
  // the generic reply answered — no clinical claim is made then).

  // 1b) Tool-calling operator loop (I-6) — Shop context only, and never
  // for emergencies (the triage text stands verbatim there) or when the
  // triage engine already answered a symptom report. The model calls the
  // real tools; the final wording is grounded only in their results.
  // When the loop runs, it owns products + actions and sections 2/2b are
  // skipped; when the gateway is unreachable it returns null and today's
  // pipeline runs exactly as before.
  let toolDriven = false
  if (context === "shop" && urgency !== "EMERGENCY" && !triageMsg) {
    const loop = await gatewayWithTools({
      system:
        "You are Pawzly, the shopping and pet-care helper for All About Pawz in Memphis, working through tools. Use search_products whenever the shopper wants a product, add_to_bag only with an id from search results and only when they asked to add it, list_my_pets / create_pet for pet questions and new pets (new-pet owners are a primary path — gather name, species, breed, weight), lookup_orders for order questions, get_breed_info for breed facts. Final answers may ONLY use facts from tool results — never invent products, prices, pets, orders, or outcomes. You are not a veterinarian and must not diagnose; for anything urgent, tell them to contact an emergency vet immediately. Never mention suppliers or internal sourcing." +
        (pets ? `\nPets on file: ${pets}` : "") +
        ragSuffix +
        breedSuffix,
      history,
      message,
      user,
      deadline,
      routerActor,
    }).catch(() => null)
    if (loop && loop.reply) {
      reply = loop.reply
      toolDriven = true
      if (loop.cards.length) products = loop.cards
      if (loop.actions.length) actions = loop.actions
    }
  }

  // 2) Products via Algolia (fast, ~15ms) — swapped from DB which timed out (504)
  // The searchAlgoliaProducts function already filters zero-prices and cleans
  // names/brands of supplier junk. Shop context only: Tele-triage stays a
  // clinical conversation, no product picks.
  if (urgency !== "EMERGENCY" && context === "shop" && !toolDriven) {
    // Price ceiling on THIS path too, not just the tool loop: 32109fef
    // filtered only toolSearchProducts, but when the tool loop returns
    // null (free-model rotation / budget spent) this section serves the
    // cards — and its two searches passed no ceiling, so "under $50"
    // came back $79/$66/$95. The ceiling is derived deterministically
    // from the shopper's own message, same parser the tool path uses;
    // the cents filter after the stock join is the backstop for any
    // unfiltered source.
    const ceiling = priceCeilingFromMessage(message)
    const ceilingOpts = ceiling != null ? { maxPriceCents: ceiling } : undefined
    const underCeiling = (cards: typeof products) =>
      ceiling != null ? cards.filter((p) => p.price <= ceiling) : cards
    const pick = await productQuery(message, reply, pets, deadline)
    if (pick) {
      const hits = isAlgoliaConfigured() ? await searchAlgoliaProducts(pick.query, 4, ceilingOpts) : []
      products = underCeiling(await attachStock(hits.map((p) => toProductCard(p, pick.reason || "Matches what you asked about"))))
    }
    // Deterministic backstop (owner report 2026-10-22: conversational
    // shopping returned advice with products: []): the picker is an LLM
    // call — it can decline a symptom-led food question ("senior dog,
    // sensitive stomach — what should I feed?") or time out, and the
    // shopper gets no products either way. When the shopper's own words
    // name a product category outright, search it directly; the LLM
    // picker stays the primary path, this only fills its gaps.
    if (!products.length) {
      const noun = message.match(
        /\b(food|kibble|treats?|toys?|leash|lead|collar|harness|bed|crate|carrier|bowl|litter|shampoo|brush|chews?|supplements?|flea|tick|scratcher|stroller|gate|sweater|coat|jacket)\b/i,
      )?.[1]
      if (noun) {
        const sp =
          species ?? (/\b(cat|kitten|kitty)\b/i.test(message) ? "cat" : /\b(dog|puppy|labrador|retriever|poodle|bulldog|shepherd|corgi|dachshund)\b/i.test(message) ? "dog" : null)
        const q = `${sp ? `${sp} ` : ""}${noun.toLowerCase()}`
        const hits = isAlgoliaConfigured() ? await searchAlgoliaProducts(q, 4, ceilingOpts) : []
        if (hits.length) {
          products = underCeiling(await attachStock(hits.map((p) => toProductCard(p, "Matches what you asked about"))))
        }
      }
    }
  }

  // 2b) Ground the final wording on the real products so the reply never
  // invents a brand or product line. Emergencies keep the triage text as-is.
  // Shop context only — Tele-triage keeps the triage engine's words verbatim.
  if (triageMsg && urgency !== "EMERGENCY" && context === "shop" && !toolDriven) {
    const list = products.map((p) => `- ${p.name} (${p.brand})`).join("\n")
    const grounded = await gateway(
      [
        {
          role: "system",
          content:
            "You are Pawzly, the friendly pet-care and shopping helper for All About Pawz in Memphis. Rewrite the draft answer for the shopper in under 110 words. Keep every safety point. Rules: never invent products, brands or product lines. Never invent, assume, or hallucinate pet names, breeds, weights, or details — only reference pets explicitly listed. Never mention suppliers, distributors, or internal sourcing. " +
            (products.length
              ? "You may mention ONLY these store products by name, and only when relevant:\n" + list
              : "Do not name any specific product or brand; describe the type of product instead.") +
            " You are not a veterinarian and must not diagnose." + ragSuffix + breedSuffix,
        },
        { role: "user", content: `Shopper: ${message}\nPets on file: ${pets || "none"}\nDraft answer: ${reply}` },
      ],
      260,
      false,
      "pawzsly_grounding",
      deadline,
    )
    if (grounded) reply = grounded.trim()
  }

  // Breed-library substitution: a breed-FACTS question whose reply is
  // still the triage engine's own wording, untouched by any grounded
  // path above (the tool loop never ran for it — its gate is
  // `!triageMsg` — and the 2b rewrite didn't land), gets the library's
  // answer instead of model-memory figures. Narrow by construction:
  // a catalogued breed was named AND its tool execution succeeded
  // above, the message asks for breed facts, the turn is not an
  // emergency, and the reply is byte-identical to the triage wording.
  if (
    context === "shop" &&
    breedProfile &&
    isBreedFactQuestion(message) &&
    urgency !== "EMERGENCY" &&
    !toolDriven &&
    reply &&
    reply === triageMsg
  ) {
    reply = formatBreedProfileAnswer(breedProfile)
  }

  // 2c) Handoffs out of a symptom conversation in Shop context (owner
  // report 2026-10-22: the chat emitted no Book / triage / vet actions
  // at all). The triage engine answered above; give the shopper the real
  // doors next to its words — the tele-triage context switch, the vet
  // booking, the salon booking. Emergencies get the emergency doors
  // instead. Never duplicates what the tool loop already supplied.
  if (context === "shop" && triageMsg) {
    if (urgency === "EMERGENCY") {
      if (!links.length) {
        links = [
          { label: "Find emergency vet near you", href: EMERGENCY_VET_HREF },
          { label: "Book a Dr", href: BOOK_DOCTOR_HREF },
        ]
      }
    } else {
      if (!actions.some((a) => a.type === "context")) {
        actions = [...actions, { type: "context", context: "triage", label: "Start tele-triage" }]
      }
      if (!links.length) {
        links = [
          { label: "Book a vet", href: "/book/vet" },
          { label: "Book an appointment", href: "/book/appointment" },
        ]
      }
    }
  }

  // triageId is the in-repo triage session's id — assigned after the
  // session write below (the engine has no separate id space).

  // Tele-triage context: record the intake in the real triage_sessions
  // table (the original tree's AI tele-triage store). One row per triage
  // conversation — the first message inserts, later messages update the
  // same row; the client carries the id. The row id is an unguessable
  // uuid held only in the visitor's session storage (the session-token
  // model), and the update is tenant-scoped.
  //
  // Identity (I-7): client_id is the caller's CRM customer id — the
  // identity space the triage readers match (lib/telemedicine/triage.ts
  // listMyTriageSessions joins on crm_customers.id). The old write used
  // the SHOP `customers` row id, which no reader matches — one reason
  // every historical row reads as ownerless. pet_id is the crm_pets id
  // the readers join: the visitor's active pet matched by name (a
  // shop-only dog gets its crm_pets twin via ensureCrmPetForDog), else
  // the only pet on file, else NULL — never a guessed pet. Both are
  // NULL for guests (nullable by design). A failed write leaves
  // triage_session_id null in the response — a save is never claimed
  // that didn't happen.
  if (context === "triage") {
    let clientId: string | null = null
    let petId: string | null = null
    if (user) {
      try {
        const identity = await resolveTelemedIdentity(user)
        if (identity && identity.crmCustomerId) {
          clientId = identity.crmCustomerId
          petId = await withPg(async (c) => {
            const { pets: mine, shopOnlyPets } = await listTelemedPets(c, identity)
            const activeName = String(body?.activePet?.name || "")
              .trim()
              .toLowerCase()
            if (activeName) {
              const m = mine.find((p) => p.name.trim().toLowerCase() === activeName)
              if (m) return m.crmPetId
              const s = shopOnlyPets.find(
                (p) => p.name.trim().toLowerCase() === activeName,
              )
              if (s) return ensureCrmPetForDog(c, identity, s.dogId)
              return null
            }
            if (mine.length === 1) return mine[0].crmPetId
            if (mine.length === 0 && shopOnlyPets.length === 1) {
              return ensureCrmPetForDog(c, identity, shopOnlyPets[0].dogId)
            }
            return null
          })
        }
      } catch (e) {
        console.error("[pawzly/chat] triage identity resolution failed", e)
      }
    }
    try {
      triageSessionId = await withPg(async (c) => {
        const tenant = TENANT_ID()
        const symptoms = [...history.filter((h) => h.role === "user").map((h) => h.content), message]
          .join("\n")
          .slice(0, 4000)
        const flags = redFlags.map(String)
        // An unavailable engine writes ai_urgency/ai_model NULL — the
        // same "nobody classified this" marker the historical rows
        // carry — never a defaulted INFO dressed as a verdict.
        const urgencyValue = engineOk ? urgency : null
        const sidIn =
          body?.triageSessionId && /^[0-9a-f-]{36}$/i.test(body.triageSessionId) ? body.triageSessionId : null
        if (sidIn) {
          const upd = await c.query(
            `UPDATE clinical.triage_sessions SET symptoms_text=$1, ai_urgency=$2, ai_recommendation=$3, red_flags=$4, escalated_to_booking=$5, client_id=COALESCE(client_id,$6), pet_id=COALESCE(pet_id,$7), ai_model=$8, retrieved_doc_ids=$9, follow_up_questions=$10 WHERE id=$11 AND tenant_id=$12 RETURNING id`,
            [symptoms, urgencyValue, reply.slice(0, 2000), flags, escalate, clientId, petId, engineModel, engineDocIds, engineFollowUps, sidIn, tenant],
          )
          if (upd.rowCount) return String(upd.rows[0].id)
        }
        const ins = await c.query(
          `INSERT INTO clinical.triage_sessions (tenant_id, client_id, pet_id, symptoms_text, ai_urgency, ai_recommendation, ai_model, escalated_to_booking, red_flags, retrieved_doc_ids, follow_up_questions) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
          [tenant, clientId, petId, symptoms, urgencyValue, reply.slice(0, 2000), engineModel, escalate, flags, engineDocIds, engineFollowUps],
        )
        return String(ins.rows[0].id)
      })
    } catch (e) {
      console.error("[pawzly/chat] triage session write failed", e)
      triageSessionId = null
    }
    if (triageSessionId) triageId = triageSessionId

    // Disposition (Pawzsly Tele-Triage Architecture Documentation §2):
    // the urgency verdict above is only half the routing — the session
    // resolves to one of three dispositions "chosen by the safety gate
    // first, then location and species". Location = the caller's state:
    // the request's own state when the surface collected one (the
    // e-triage onboard asks at step 04), else the signed-in customer's
    // recorded state (customers.state, via the telemed identity), else
    // unknown. Coverage is read live from clinical.state_vcpr_rules —
    // the "11 states" are that table's virtual_vcpr_allowed set, the
    // same store the §19 booking gate enforces — by getTriageCoverage.
    // A failed resolution leaves the disposition null and the surfaces
    // fall back to the tier action exactly as before; a disposition is
    // never guessed. Shop context never resolves one (no clinical
    // routing decision is made there).
    if (engineOk && !triageUnavailable) {
      try {
        let stateCode = normalizeStateCode(body?.state)
        let identity: Awaited<ReturnType<typeof resolveTelemedIdentity>> = null
        if (user) {
          identity = await resolveTelemedIdentity(user).catch(() => null)
          if (!stateCode) stateCode = normalizeStateCode(identity?.shopState)
        }
        const coverage = await withPg((c) =>
          getTriageCoverage(c, { stateCode, identity, crmPetId: petId }),
        )
        if (coverage) {
          dispositionDecision = resolveDisposition({
            urgency,
            escalateToVet: escalate,
            species:
              typeof body?.species === "string" && body.species
                ? body.species
                : species,
            coverage,
          })
        }
      } catch (e) {
        console.error("[pawzly/chat] disposition resolution failed", e)
        dispositionDecision = null
      }
    }
  }
  } // end Shop / Tele-triage pipeline

  // 3) Persist for signed-in customers — the Pawzsly Memory store the
  // Memory page (/customer/pawzsly) reads back. Each exchange is stamped
  // with the context it ran in (so a saved conversation shows which
  // contexts it passed through), the session row tracks the active
  // context + last activity, and the assistant row carries a payload of
  // the extras the thread needs to re-render (links, context actions,
  // vet escalation, tele-triage session). Fail-soft by design: a failed
  // save logs and returns no session id — the chat never claims a save
  // that didn't happen, and guests are never persisted.
  // Cards attached + text claiming products can't be named = contradiction.
  // The draft reply is written BEFORE section 2 attaches cards, and the
  // grounding rewrite (2b) only runs on triage replies — so a plain shop
  // draft's hedge ("I can't name specific brands or products") ships
  // verbatim next to real cards, exactly in the gateway-down state where
  // section 2 serves. Strip the disclaimer deterministically (no model
  // call, so it holds in that state); unknown/empty stays honest.
  if (context === "shop" && urgency !== "EMERGENCY" && products.length > 0) {
    const stripped = reply
      // Inventory-denial variant ("We don't carry or endorse specific
      // products") runs FIRST: its colon stop protects the guidance after
      // a "...shop:" opener from being eaten by the verb patterns below.
      .replace(
        /\b(?:we|I)\s+do(?:n['’]t| not)\s+(?:[\w-]+\s+){0,3}?specific\s+(?:brands?|products?|items?|picks?)\b[^.?!:]*(?:[.?!:]|$)/gi,
        "",
      )
      .replace(
        /\bI\s+(?:can['’]t|cannot|am not able to|won['’]t|will not)\s+(?:name|recommend|suggest|list|hand-?pick|hand out|give out|pick out|choose|select|point to|single out)\s+(?:any\s+|a\s+|an\s+)?(?:specific\s+)?(?:brands?|products?|items?|bags?)\b[^.?!:]*(?:[.?!:]|$)/gi,
        "",
      )
      .replace(
        /\bI['’]m\s+unable to\s+(?:name|recommend|suggest|list|hand-?pick|hand out|give out|pick out|choose|select)\s+(?:any\s+|a\s+|an\s+)?(?:specific\s+)?(?:brands?|products?|items?|bags?)\b[^.?!:]*(?:[.?!:]|$)/gi,
        "",
      )
      .replace(
        /\bI\s+do(?:n['’]t| not)\s+have\s+(?:any\s+)?(?:specific\s+)?(?:brands?|products?|recommendations?)\b[^.?!:]*(?:[.?!:]|$)/gi,
        "",
      )
      // Catch-all for the verb-of-the-run: ANY sentence disclaiming giving
      // specific product picks/brands when cards are attached ("I don't
      // hand out specific product picks", "I can't give you specific brand
      // recommendations"), not just the listed verbs. The noun set is what
      // keeps non-product specifics ("a specific day") and symptom hedges
      // ("can't assess symptoms", no "specific" at all) untouched. The
      // colon terminator covers disclaimer openings that end in ":" with
      // the picks below ("...within about $50:").
      .replace(
        /(?:\bI\s+(?:don['’]t|do not|can['’]t|cannot|am not able to|am unable to|won['’]t|will not)\s+|\bI['’]m\s+unable\s+to\s+)(?:[\w-]+\s+){0,5}?specific\s+(?:brands?|products?|items?|picks?|recommendations?)\b[^.?!:]*(?:[.?!:]|$)/gi,
        "",
      )
      .replace(/\s{2,}/g, " ")
      .trim()
    reply = stripped || "Here are some options from the store that match what you asked about."
  }

  // Same contradiction, pricing edition: the attached cards carry exact
  // prices, so a claim of no live pricing — or of being unable to confirm
  // which picks fall under the shopper's ceiling — ships false next to
  // them. Strip deterministically, but only when priced cards are actually
  // attached; with unpriced cards the hedge stays honest.
  if (context === "shop" && urgency !== "EMERGENCY" && products.some((p) => typeof p.price === "number" && p.price > 0)) {
    const priceStripped = reply
      .replace(
        /\bI\s+do(?:n['’]t| not)\s+have\s+(?:access\s+to\s+)?(?:live\s+|current\s+|real-?time\s+|up-?to-?date\s+)?(?:pricing|prices?)\b[^.?!:]*(?:[.?!:]|$)/gi,
        "",
      )
      .replace(
        /\bI\s+(?:can['’]t|cannot|am not able to|am unable to)\s+(?:see|access|check|view)\s+(?:live\s+|current\s+|real-?time\s+)?(?:pricing|prices?)\b[^.?!:]*(?:[.?!:]|$)/gi,
        "",
      )
      .replace(
        /\bI\s+(?:can['’]t|cannot|am not able to|am unable to)\s+(?:confirm|verify)\s+(?:current\s+|live\s+)?(?:pricing|prices?)\b[^.?!:]*(?:[.?!:]|$)/gi,
        "",
      )
      .replace(
        /\bI\s+(?:can['’]t|cannot|am not able to|am unable to)\s+(?:confirm|verify|tell you|say)(?:\s+for sure)?\s+(?:whether|which)\b[^.?!:]*\$\d[^.?!:]*(?:[.?!:]|$)/gi,
        "",
      )
      .replace(
        /\bI\s+do(?:n['’]t| not)\s+know\s+(?:the\s+)?(?:live|current|exact|these|those)\s+prices?\b[^.?!:]*(?:[.?!:]|$)/gi,
        "",
      )
      .replace(/\s{2,}/g, " ")
      .trim()
    reply = priceStripped || "Here are some options from the store that match what you asked about."
  }

  let sessionId: string | null = null
  if (user?.authUserId) {
    try {
      sessionId = await withPg(async (c) => {
        let sid: string | null = body?.sessionId && /^[0-9a-f-]{36}$/i.test(body.sessionId) ? body.sessionId : null
        if (sid) {
          const ok = await c.query(`SELECT 1 FROM pawzly_chat_sessions WHERE id=$1 AND auth_user_id=$2`, [sid, user.authUserId])
          if (!ok.rowCount) sid = null
        }
        if (!sid) {
          const s = await c.query(
            `INSERT INTO pawzly_chat_sessions (tenant_id, auth_user_id, email, title, context) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
            [TENANT_ID(), user.authUserId, user.email || null, message.slice(0, 80), context],
          )
          sid = s.rows[0].id
        } else {
          await c.query(
            `UPDATE pawzly_chat_sessions SET context=$1, last_urgency=$2, updated_at=now() WHERE id=$3`,
            [context, urgency, sid],
          )
        }
        const payload: Record<string, unknown> = {}
        if (links.length) payload.links = links
        if (actions.length) payload.actions = actions
        if (escalate) payload.escalate_to_vet = true
        if (triageSessionId) payload.triage_session_id = triageSessionId
        if (dispositionDecision) {
          payload.disposition = dispositionDecision.disposition
          payload.disposition_pathway = dispositionDecision.pathway
        }
        await c.query(
          `INSERT INTO pawzly_chat_messages (session_id, role, content, context) VALUES ($1,'user',$2,$3)`,
          [sid, message, context],
        )
        await c.query(
          `INSERT INTO pawzly_chat_messages (session_id, role, content, urgency, red_flags, products, triage_id, context, payload) VALUES ($1,'assistant',$2,$3,$4,$5,$6,$7,$8)`,
          [
            sid,
            reply,
            urgency,
            JSON.stringify(redFlags),
            JSON.stringify(products),
            triageId,
            context,
            Object.keys(payload).length ? JSON.stringify(payload) : null,
          ],
        )
        return sid
      })
    } catch (e) {
      console.error("[pawzly/chat] persist failed", e)
    }
  }

  return NextResponse.json({
    message: reply,
    urgency,
    red_flags: redFlags,
    escalate_to_vet: escalate,
    products,
    triage_id: triageId,
    session_id: sessionId,
    signed_in: Boolean(user),
    context,
    links,
    actions,
    triage_session_id: triageSessionId,
    triage_unavailable: triageUnavailable,
    // The disposition decision (triage-disposition.ts), triage context
    // only — surfaces render the disposition from these fields when
    // present and fall back to the urgency-tier action when null.
    disposition: dispositionDecision?.disposition ?? null,
    disposition_pathway: dispositionDecision?.pathway ?? null,
    coverage_state:
      dispositionDecision && dispositionDecision.coverage.kind !== "unknown"
        ? dispositionDecision.coverage.stateCode
        : null,
    telemedicine_offered: dispositionDecision
      ? dispositionDecision.disposition === 2
      : null,
  })
}
