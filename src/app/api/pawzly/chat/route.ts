import { NextRequest, NextResponse } from "next/server"
import { repo } from "@/lib/repo"
import { sessionForSiteFlow } from "@/lib/portal-session-scope"
import { searchAlgoliaProducts, type SearchProductResult } from "@/lib/algolia"
import { TENANT_ID, withPg } from "@/lib/crm/enterprise"
import { logAiInvocation } from "@/lib/ai/log-invocation"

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
  }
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
  return out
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

  let reply: string = triage?.message || ""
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

  const urgency: string = triage?.urgency || "INFO"
  const escalate = Boolean(triage?.escalate_to_vet) || urgency === "EMERGENCY"

  // 2) Products via Algolia (fast, ~15ms) — swapped from DB which timed out (504)
  // The searchAlgoliaProducts function already filters zero-prices and cleans
  // names/brands of supplier junk.
  let products: any[] = []
  if (urgency !== "EMERGENCY") {
    const pick = await productQuery(message, reply, pets)
    if (pick) {
      const hits = await searchAlgoliaProducts(pick.query, 4).catch(() => [])
      products = hits.map((p) => toProductCard(p, pick.reason || "Matches what you asked about"))
    }
  }

  // 2b) Ground the final wording on the real products so the reply never
  // invents a brand or product line. Emergencies keep the triage text as-is.
  if (triage?.message && urgency !== "EMERGENCY") {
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

  // 3) Persist for signed-in customers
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
            `INSERT INTO pawzly_chat_sessions (tenant_id, auth_user_id, email, title) VALUES ($1,$2,$3,$4) RETURNING id`,
            [TENANT_ID(), user.authUserId, user.email || null, message.slice(0, 80)],
          )
          sid = s.rows[0].id
        }
        await c.query(`INSERT INTO pawzly_chat_messages (session_id, role, content) VALUES ($1,'user',$2)`, [sid, message])
        await c.query(
          `INSERT INTO pawzly_chat_messages (session_id, role, content, urgency, red_flags, products, triage_id) VALUES ($1,'assistant',$2,$3,$4,$5,$6)`,
          [sid, reply, urgency, JSON.stringify(triage?.red_flags || []), JSON.stringify(products), triage?.triage_id || null],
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
    red_flags: triage?.red_flags || [],
    escalate_to_vet: escalate,
    products,
    triage_id: triage?.triage_id || null,
    session_id: sessionId,
    signed_in: Boolean(user),
  })
}
