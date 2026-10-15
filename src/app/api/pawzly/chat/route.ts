import { NextRequest, NextResponse } from "next/server"
import { repo } from "@/lib/repo"
import { sessionForSiteFlow } from "@/lib/portal-session-scope"
import { searchAlgoliaProducts, type SearchProductResult } from "@/lib/algolia"
import { TENANT_ID, withPg } from "@/lib/crm/enterprise"
import { getCatalogStockByIds } from "@/lib/enterprise/catalog"
import { getDayAvailability, parseTimeToMin } from "@/lib/booking/availability"
import { logAiInvocation } from "@/lib/ai/log-invocation"
import { getCatalogEntries, getCatalogTopics } from "@/lib/seopages/catalog"
import {
  PAWZSLY_CONTEXT_META,
  TELEMEDICINE_NOT_AVAILABLE,
  isPawzslyContext,
  type PawzslyContext,
} from "@/lib/pawzsly/context"

// POST /api/pawzly/chat
//   Triage + shopping assistant. Triage (urgency, red flags, vet escalation)
//   comes from the deployed `triage-chat` edge function; product picks are
//   resolved HERE against the live enterprise catalog (search_enterprise_
//   products), because the edge function still reads the legacy `products`
//   table and returns nothing. Signed-in customers also get their pets on
//   file as context and their conversation saved; guests can still chat.

export const dynamic = "force-dynamic"
export const maxDuration = 45

const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || "").replace(/\/$/, "")
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || ""
const GATEWAY_KEY = process.env.AI_GATEWAY_API_KEY || ""
// Free model first; the paid model only answers if the free one is down or empty.
const MODELS = ["inclusionai/ling-3.1-flash-free", "openai/gpt-4o-mini"]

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

async function gateway(messages: { role: string; content: string }[], maxTokens = 400, json = false, feature = "pawzsly_chat") {
  if (!GATEWAY_KEY) return null
  for (const model of MODELS) {
    const startedAt = Date.now()
    try {
      const r = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${GATEWAY_KEY}` },
        body: JSON.stringify({
          model,
          messages,
          max_tokens: model.endsWith("-free") ? maxTokens + 600 : maxTokens,
          temperature: 0.2,
          ...(json ? { response_format: { type: "json_object" } } : {}),
        }),
        signal: AbortSignal.timeout(model.endsWith("-free") ? 12_000 : 20_000),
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

async function petContext(user: { email?: string; authUserId?: string }): Promise<string> {
  try {
    const email = String(user.email || "").toLowerCase()
    const seen = new Map<string, string>()
    const addPet = (name: string, bits: (string | null)[]) => {
      const key = String(name || "").trim().toLowerCase()
      if (!key || seen.has(key)) return
      seen.set(key, `${String(name).trim()} (${bits.filter(Boolean).join(", ") || "dog"})`)
    }
    // 1) Registered pets (dogs table, via customer record)
    const customers = (await repo.list("customers").catch(() => [])) as any[]
    const customer = customers.find((c) => String(c.email || "").toLowerCase() === email || c.userId === user.authUserId)
    if (customer) {
      const dogs = (await repo.list("dogs").catch(() => [])) as any[]
      for (const d of dogs.filter((d) => d.customerId === customer.id).slice(0, 4)) {
        addPet(d.name, [d.breedName || d.breed, d.weightLbs ? `${d.weightLbs} lb` : null, d.birthDate ? `born ${String(d.birthDate).slice(0, 10)}` : null])
      }
    }
    // 2) Pets from grooming bookings (pet name/breed live on the booking row —
    //    a customer can book with a pet that's never registered in dogs)
    if (email) {
      const bookings = (await repo.list("bookings").catch(() => [])) as any[]
      for (const b of bookings) {
        if (String(b.email || "").toLowerCase() !== email) continue
        if (!b.dogName) continue
        addPet(b.dogName, [b.breed, b.weightLbs ? `${b.weightLbs} lb` : null, b.size ? `size ${b.size}` : null])
        if (seen.size >= 4) break
      }
    }
    return [...seen.values()].join("; ")
  } catch {
    return ""
  }
}

// Shared with the recommendations route — pets the signed-in user owns,
// from registrations AND bookings.
export { petContext }

async function productQuery(message: string, reply: string, pets: string) {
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
// Book mode availability. Pawzsly reads the SAME slot truth the booking
// flow renders (lib/booking/availability: operating hours + bookings +
// blocked times) and answers in chat. Before this, Book mode had no data
// source for availability at all, so the model honestly — and uselessly —
// said "I can't check specific appointment availability."
// ---------------------------------------------------------------------------

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
const MONTH_LOOKUP: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
}

type Ymd = { y: number; m: number; d: number }

function chicagoToday(): Ymd {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago", year: "numeric", month: "numeric", day: "numeric",
  }).formatToParts(new Date())
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0)
  return { y: get("year"), m: get("month") - 1, d: get("day") }
}

function ymdToIso({ y, m, d }: Ymd): string {
  return `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`
}

function ymdLabel({ y, m, d }: Ymd): string {
  const dow = new Date(Date.UTC(y, m, d)).getUTCDay()
  return `${WEEKDAY_NAMES[dow]}, ${MONTH_NAMES[m]} ${d}`
}

function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
}

function cmpYmd(a: Ymd, b: Ymd): number {
  return a.y - b.y || a.m - b.m || a.d - b.d
}

function addDays({ y, m, d }: Ymd, n: number): Ymd {
  const t = new Date(Date.UTC(y, m, d + n))
  return { y: t.getUTCFullYear(), m: t.getUTCMonth(), d: t.getUTCDate() }
}

/** Resolve a calendar day from a visitor's message, or null when the
 *  message names no day. Handles "tomorrow", weekday names ("friday",
 *  "this friday"), day-of-month ("the 16th", "on the 16"), and explicit
 *  month + day ("october 16", "10/16"). Anchored to the salon's timezone. */
function parseBookDate(message: string, today: Ymd): Ymd | null {
  const text = ` ${message.toLowerCase()} `
  if (/\btomorrow\b/.test(text)) return addDays(today, 1)
  if (/\btoday\b/.test(text)) return today

  // Explicit month + day: "october 16", "oct 16th", "10/16"
  const monthDay =
    text.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+(\d{1,2})(?:st|nd|rd|th)?\b/) ||
    text.match(/\b(1[0-2]|0?[1-9])\/(\d{1,2})\b/)
  if (monthDay) {
    let m: number | undefined
    if (isNaN(Number(monthDay[1]))) {
      const w = monthDay[1]
      m = MONTH_LOOKUP[w] ?? MONTH_LOOKUP[w.slice(0, 3)]
    } else {
      m = Number(monthDay[1]) - 1
    }
    const d = Number(monthDay[2])
    if (m !== undefined && d >= 1 && d <= daysInMonth(today.y, m)) {
      const cand: Ymd = { y: today.y, m, d }
      return cmpYmd(cand, today) < 0 ? { y: today.y + 1, m, d } : cand
    }
  }

  // Day of month only: "the 16th", "on the 16"
  const dom = text.match(/\bthe\s+(\d{1,2})(?:st|nd|rd|th)?\b/) || text.match(/\bon\s+the\s+(\d{1,2})\b/)
  if (dom) {
    const d = Number(dom[1])
    if (d >= 1 && d <= daysInMonth(today.y, today.m)) {
      return d < today.d ? (() => { const nm = today.m === 11 ? { y: today.y + 1, m: 0 } : { y: today.y, m: today.m + 1 }; return { ...nm, d: Math.min(d, daysInMonth(nm.y, nm.m)) } })() : { y: today.y, m: today.m, d }
    }
  }

  // Weekday name: the coming occurrence (today counts).
  const wd = text.match(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)\b/)
  if (wd) {
    const target = WEEKDAY_NAMES.findIndex((n) => n.toLowerCase().startsWith(wd[1].slice(0, 3)))
    const todayDow = new Date(Date.UTC(today.y, today.m, today.d)).getUTCDay()
    let delta = (target - todayDow + 7) % 7
    if (/\bnext\b/.test(text) && delta <= 1) delta += 7
    return addDays(today, delta)
  }
  return null
}

function joinTimes(times: string[]): string {
  if (times.length <= 1) return times.join("")
  if (times.length === 2) return `${times[0]} and ${times[1]}`
  return `${times.slice(0, -1).join(", ")}, and ${times[times.length - 1]}`
}

/** Deterministic availability answer for Book mode, composed entirely
 *  from the slot tables — no model improvisation. Returns null when the
 *  message names no day (the conversational path then takes over). */
async function bookAvailabilityReply(message: string): Promise<string | null> {
  const today = chicagoToday()
  const date = parseBookDate(message, today)
  if (!date) return null
  const label = ymdLabel(date)
  if (cmpYmd(date, today) < 0) {
    return `${label} has already passed — pick a day from today on and I'll check it against the book.`
  }
  const avail = await getDayAvailability(ymdToIso(date), 120)
  if (avail.closed) {
    return avail.reason === "Closed Mondays"
      ? `We're closed on Mondays, so ${label} has no openings. Any other day that week, I can check the book for you.`
      : `${label} is unavailable (${avail.reason.toLowerCase()}). Pick another day and I'll check it.`
  }
  if (!avail.times.length) {
    return `${label} is fully booked right now for a standard appointment. Another day may have room — name the day and I'll check it against the book.`
  }
  const lower = message.toLowerCase()
  const daypart = /\bmorning\b|\bmoring\b/.test(lower) ? "morning" : /\bafternoon\b/.test(lower) ? "afternoon" : /\bevening\b/.test(lower) ? "evening" : null
  const inPart = (t: string) => {
    const mins = parseTimeToMin(t)
    if (daypart === "morning") return mins < 12 * 60
    if (daypart === "afternoon") return mins >= 12 * 60 && mins < 17 * 60
    if (daypart === "evening") return mins >= 17 * 60
    return true
  }
  const partTimes = avail.times.filter(inPart)
  const restTimes = avail.times.filter((t) => !inPart(t))
  if (daypart) {
    if (!partTimes.length) {
      return `No ${daypart} openings on ${label} — the ${daypart} is booked. ${restTimes.length ? `Later openings that day: ${joinTimes(restTimes)}.` : "The whole day is full."} Times are for a standard appointment; tap Book an appointment to grab one.`
    }
    return `${label} ${daypart} openings: ${joinTimes(partTimes)}. ${restTimes.length ? `Also open that day: ${joinTimes(restTimes)}. ` : ""}Times are for a standard appointment — tap Book an appointment to grab one before it goes.`
  }
  const morning = avail.times.filter((t) => parseTimeToMin(t) < 12 * 60)
  const afternoon = avail.times.filter((t) => parseTimeToMin(t) >= 12 * 60)
  const bits: string[] = []
  if (morning.length) bits.push(`Morning: ${joinTimes(morning)}`)
  if (afternoon.length) bits.push(`Afternoon: ${joinTimes(afternoon)}`)
  return `Openings on ${label} — ${bits.join(". ")}. Times are for a standard appointment; tap Book an appointment to grab one.`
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
    const found = await searchAlgoliaProducts(query, OPEN_POOL).catch(() => [])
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
    .slice(-8)
    .map((h: any) => ({ role: h.role === "user" ? "user" : "assistant", content: String(h.content || "").slice(0, 1200) }))

  const { user } = await sessionForSiteFlow().catch(() => ({ user: null as any }))
  const mode = body?.mode === "general" ? "general" : "pet"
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
  let actions: { type: "context"; context: PawzslyContext; label: string }[] = []
  let triageId: string | null = null
  let triageSessionId: string | null = null

  if (context === "telemedicine") {
    // The B.13 consult product is not built — never invent a consult
    // capability. Honest state + the two real alternatives.
    reply = TELEMEDICINE_NOT_AVAILABLE
    actions = [{ type: "context", context: "triage", label: "Start tele-triage" }]
    links = [{ label: "Book an appointment", href: "/book/appointment" }]
  } else if (context === "book") {
    // Availability questions get a deterministic answer from the slot
    // tables (see bookAvailabilityReply above) — the model never
    // improvises times. Anything else in Book mode goes through the
    // services-grounded conversational path below.
    const availReply = await bookAvailabilityReply(message).catch(() => null)
    if (availReply) {
      reply = availReply
      links = [{ label: "Book an appointment", href: "/book/appointment" }]
    } else {
    // Booking mode: answer from the shop's real services list (the same
    // CMS services the site renders), then hand off to the real booking
    // flow. Pawzsly never claims a completed booking.
    const serviceRows = ((await repo.list("services").catch(() => [])) as any[]).filter((s) => s.visible !== false)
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
              "Rules: quote ONLY services and prices from that list; never invent open times or prices; never claim you booked, held, or confirmed anything — booking happens in the booking flow at /book/appointment, which takes about a minute (sign in, pet details, pick services, choose a time). You CAN check real appointment availability: if the visitor asks about openings and hasn't named a specific day, ask which day they want and say you'll check the book for it — never say you can't check availability. If asked about a deposit, say the booking flow shows the exact deposit before they confirm — never state a deposit amount yourself. Keep it brief and practical. Never mention suppliers or internal sourcing.",
          },
          ...history,
          { role: "user", content: pets ? `${message}\n\n(Pets on file: ${pets})` : message },
        ],
        350,
        false,
        "pawzsly_book",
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
    reply =
      (await gateway(
        [
          {
            role: "system",
            content:
              "You are Pawzly in LEARN mode, answering pet-care questions from the Pawzsly U library for All About Pawz in Memphis. " +
              (matched.length
                ? `Pawzsly U articles matched to this question (title — topic):\n${matched.map((e) => `- "${e.title}" (${e.group})`).join("\n")}\nAnswer the question in your own words, briefly and practically, and point them to the matched article(s) for the full guide. You may ONLY name those articles — never invent other articles, guides, or content. `
                : `No Pawzsly U article matched this question. The library's topics are: ${topicNames}. Say plainly that Pawzsly U doesn't have a guide on that yet, name the closest topic area from that list, and offer the library link. Never invent an article. `) +
              "You are not a veterinarian and must not diagnose; for anything urgent, tell them to contact a vet.",
          },
          ...history,
          { role: "user", content: message },
        ],
        350,
        false,
        "pawzsly_learn",
      )) || ""
    if (!reply) {
      reply = matched.length
        ? `Pawzsly U has a full guide on that: "${matched[0].title}" — it's linked below.`
        : `Pawzsly U doesn't have a guide on that yet. The library covers ${topicNames} — browse it below, or ask me about one of those.`
    }
    links = matched.length
      ? matched.map((e) => ({ label: e.title, href: e.href }))
      : [{ label: "Browse Pawzsly U", href: "/pawzsly-u" }]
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
          )) || ""
        if (!reply) reply = `Here's your account at a glance:\n${dataBlock}`
        links = [
          { label: "My orders", href: "/customer/orders" },
          { label: "My appointments", href: "/customer/appointments" },
        ]
      }
    }
  } else {
  // 1) Triage + conversational reply
  let triage: any = null
  if (SUPABASE_URL && ANON) {
    try {
      const r = await fetch(`${SUPABASE_URL}/functions/v1/triage-chat`, {
        method: "POST",
        headers: { "content-type": "application/json", apikey: ANON, Authorization: `Bearer ${ANON}` },
        body: JSON.stringify({
          message: pets ? `${message}\n\n(Context from the customer's account — pets on file: ${pets})` : message,
          conversation_history: history,
        }),
        signal: AbortSignal.timeout(30_000),
      })
      if (r.ok) triage = await r.json()
    } catch {
      /* fall through to the gateway reply */
    }
  }

  reply = triage?.message || ""
  if (!reply) {
    reply =
      (await gateway([
        {
          role: "system",
          content:
            "You are Pawzly, the shopping and pet-care helper for All About Pawz in Memphis. Give brief, practical answers. You are not a veterinarian: for anything that sounds urgent (trouble breathing, collapse, seizures, poisoning, bloat, repeated vomiting, blood, inability to urinate) tell them to contact an emergency vet immediately. Never diagnose. Only claim what you can do: answer care questions and suggest products from the store. CRITICAL: Never invent, assume, or hallucinate pet names, breeds, weights, or details. Only reference pets explicitly listed in 'Pets on file'. If no pets are listed, do not mention any specific pet. Never mention suppliers, distributors, or internal sourcing (e.g. CJ Dropshipping). Never say you cannot add items to cart — you can suggest products and the user adds them via the site.",
        },
        ...history,
        { role: "user", content: pets ? `${message}\n\n(Pets on file: ${pets})` : message },
      ], 400, false, "pawzsly_chat")) || ""
  }
  if (!reply) {
    return NextResponse.json({ message: "I couldn't reach the assistant just now. Please try again in a moment — and for anything urgent, call your vet.", urgency: "INFO", products: [] })
  }

  urgency = triage?.urgency || "INFO"
  escalate = Boolean(triage?.escalate_to_vet) || urgency === "EMERGENCY"

  // 2) Products via Algolia (fast, ~15ms) — swapped from DB which timed out (504)
  // The searchAlgoliaProducts function already filters zero-prices and cleans
  // names/brands of supplier junk. Shop context only: Tele-triage stays a
  // clinical conversation, no product picks.
  if (urgency !== "EMERGENCY" && context === "shop") {
    const pick = await productQuery(message, reply, pets)
    if (pick) {
      const hits = await searchAlgoliaProducts(pick.query, 4).catch(() => [])
      products = await attachStock(hits.map((p) => toProductCard(p, pick.reason || "Matches what you asked about")))
    }
  }

  // 2b) Ground the final wording on the real products so the reply never
  // invents a brand or product line. Emergencies keep the triage text as-is.
  // Shop context only — Tele-triage keeps the triage engine's words verbatim.
  if (triage?.message && urgency !== "EMERGENCY" && context === "shop") {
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
            " You are not a veterinarian and must not diagnose.",
        },
        { role: "user", content: `Shopper: ${message}\nPets on file: ${pets || "none"}\nDraft answer: ${reply}` },
      ],
      260,
      false,
      "pawzsly_grounding",
    )
    if (grounded) reply = grounded.trim()
  }

  redFlags = triage?.red_flags || []
  triageId = triage?.triage_id || null

  // Tele-triage context: record the intake in the real triage_sessions
  // table (the original tree's AI tele-triage store). One row per triage
  // conversation — the first message inserts, later messages update the
  // same row; the client carries the id. The row id is an unguessable
  // uuid held only in the visitor's session storage (the session-token
  // model), and the update is tenant-scoped. client_id is the caller's
  // shop customer record when signed in and uuid-shaped, NULL for guests
  // (nullable by design). A failed write leaves triage_session_id null in
  // the response — a save is never claimed that didn't happen.
  if (context === "triage") {
    try {
      triageSessionId = await withPg(async (c) => {
        const tenant = TENANT_ID()
        let clientId: string | null = null
        if (user) {
          const cust = await c.query(
            `SELECT id FROM customers WHERE tenant_id=$1 AND (lower(email)=lower($2) OR "userId"=$3) LIMIT 1`,
            [tenant, String(user.email || "").toLowerCase(), user.authUserId || ""],
          )
          if (cust.rowCount) {
            const cid = String(cust.rows[0].id)
            clientId = /^[0-9a-f-]{36}$/i.test(cid) ? cid : null
          }
        }
        const symptoms = [...history.filter((h) => h.role === "user").map((h) => h.content), message]
          .join("\n")
          .slice(0, 4000)
        const flags = Array.isArray(triage?.red_flags) ? triage.red_flags.map(String) : []
        const sidIn =
          body?.triageSessionId && /^[0-9a-f-]{36}$/i.test(body.triageSessionId) ? body.triageSessionId : null
        if (sidIn) {
          const upd = await c.query(
            `UPDATE clinical.triage_sessions SET symptoms_text=$1, ai_urgency=$2, ai_recommendation=$3, red_flags=$4, escalated_to_booking=$5 WHERE id=$6 AND tenant_id=$7 RETURNING id`,
            [symptoms, urgency, reply.slice(0, 2000), flags, escalate, sidIn, tenant],
          )
          if (upd.rowCount) return String(upd.rows[0].id)
        }
        const ins = await c.query(
          `INSERT INTO clinical.triage_sessions (tenant_id, client_id, symptoms_text, ai_urgency, ai_recommendation, ai_model, escalated_to_booking, red_flags) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
          [tenant, clientId, symptoms, urgency, reply.slice(0, 2000), triage?.message ? "triage-chat" : null, escalate, flags],
        )
        return String(ins.rows[0].id)
      })
    } catch (e) {
      console.error("[pawzly/chat] triage session write failed", e)
      triageSessionId = null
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
  })
}
