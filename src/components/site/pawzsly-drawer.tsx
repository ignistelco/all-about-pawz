"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useCart } from "@/lib/wizard/cart-store"
import { usePetProfile } from "@/lib/pet-store"

// ---------------------------------------------------------------------------
// PawzslyDrawer — the AI drawer, ported EXACTLY from the owner's reference
// HTML (upload/all_about_pawz_marketplace_shop-landing (1).html —
// <aside class="drawer" id="drawer">…</aside> and its stylesheet block).
// This REPLACED the invented chat-style "Pawszly AI" drawer on 2026-10-21
// (owner: "I gave you the HTML 15 goddamn times. This is not my fucking
// sidebar design. It's your fucking creation.").
//
// Structure, copy, colors, type scale, spacing, and behavior are the
// reference file's own — only the class names carry a `pawzsly-` prefix so
// the drawer (mounted in the ROOT layout, outside the .pawz-landing scope)
// can never collide with the landing stylesheet:
//
//   backdrop + left slide-in drawer (min(470px,100%))
//   drawerhead — "YOUR PET-CARE COMPANION" micro (teal) +
//                "Hello from Pawzsly." (Inter, "Pawzsly." teal) +
//                39px round × close
//   tabs — ASK PAWZSLY / BOOK CARE / START TRIAGE / SHOP (active = teal
//          text + orange underline)
//   drawerbody — the tabpanels with the reference's fields, black
//                "FIND MY NEXT STEP ↗"-style submit buttons, and the
//                .note disclaimers.
//
// WIRING (2026-10-22, owner: "FIX THE AI DRAWER — add the context box"):
// the port shipped with prototype submit handlers that returned canned
// text ("AI responses are not connected"). Every panel now talks to the
// real engine at POST /api/pawzly/chat (Vercel AI Gateway — the key is
// AI_GATEWAY_API_KEY, set for Production in Vercel; the route falls back
// to grounded non-AI answers when the gateway is down, and this drawer
// shows a plain unavailable message when the route itself can't be
// reached — never a dead panel):
//   Ask    → context "shop"  (triage screen + product picks + grounding)
//   Book   → context "book"  (the booking capture machine + real services)
//   Triage → context "triage" (the tele-triage engine; session id carried
//            across turns so follow-ups update the same intake row)
//   Shop   → picks on open from /api/pawzly/recommendations (as before)
//            PLUS a context box: type "I need a leash for a large dog"
//            and the chat returns real product cards with Add buttons.
// Replies render as threads in-panel: message bubbles, product cards
// (same shape as the open picks), link chips, and context actions
// (e.g. "Start tele-triage" switches the drawer to the Triage tab).
//
// OPEN SOURCES (all dispatch the "pawzsly:open" window event): the design
// header's hamburger, the market header's hamburger, the mobile bar's
// Pawzsly button, the hero's "Ask Pawzsly", the story "Meet Pawzsly", and
// every OpenPawzslyButton. A CustomEvent may pass detail.tab to preselect
// a panel ("ask" | "book" | "triage" | "shop"); the plain Event opens
// "ask".
// ---------------------------------------------------------------------------

type PawzslyTab = "ask" | "book" | "triage" | "shop"

// A shop suggestion — the shape POST /api/pawzly/recommendations returns
// (the SAME endpoint the previous drawer's "picks to get you started" used;
// real Algolia products + catalog stock truth). The chat route's product
// cards (POST /api/pawzly/chat) carry this exact shape too.
type ShopPick = {
  id: string
  name: string
  slug: string
  brand: string
  price: number | null
  image: string
  reason: string
  inStock?: boolean
}

type ChatLink = { label: string; href: string }
type ChatAction =
  | { type: "context"; context: string; label: string }
  | { type: "add_to_bag"; productId: string; label: string }

type ChatMsg = {
  role: "user" | "pawzsly"
  content: string
  products?: ShopPick[]
  links?: ChatLink[]
  actions?: ChatAction[]
  urgent?: boolean
  error?: boolean
}

type Threads = Record<PawzslyTab, ChatMsg[]>
const EMPTY_THREADS: Threads = { ask: [], book: [], triage: [], shop: [] }

const PANEL_CONTEXT: Record<PawzslyTab, string> = {
  ask: "shop",
  book: "book",
  triage: "triage",
  shop: "shop",
}

// A route "context" action switches the drawer to the matching tab.
const CONTEXT_TAB: Record<string, PawzslyTab> = {
  shop: "shop",
  book: "book",
  triage: "triage",
  telemedicine: "triage",
  learn: "ask",
  manage: "ask",
}

const UNAVAILABLE = "Pawzsly AI is currently unavailable. Please try again."

export function PawzslyDrawer() {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<PawzslyTab>("ask")
  const lastFocusRef = useRef<HTMLElement | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)
  const { activePet } = usePetProfile()

  // SHOP SUGGESTIONS (owner directive 2026-10-22: "add shop to the nav —
  // that's where the shop suggestions show up, the same as before"): the
  // real product picks the previous drawer surfaced, from the SAME real
  // endpoint (Algolia + catalog stock). Fetched once per drawer open; a
  // failed fetch renders the browse-only fallback — never a spinner wall.
  const [picks, setPicks] = useState<ShopPick[] | null>(null)
  const [picksMessage, setPicksMessage] = useState("")
  const [addedIds, setAddedIds] = useState<string[]>([])
  useEffect(() => {
    if (!open) return
    let alive = true
    fetch("/api/pawzly/recommendations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive) return
        setPicks(Array.isArray(d?.products) ? d.products.slice(0, 4) : [])
        setPicksMessage(typeof d?.message === "string" ? d.message : "")
      })
      .catch(() => {
        if (alive) setPicks([])
      })
    return () => {
      alive = false
    }
  }, [open ])

  // LIVE CHAT — one thread per panel, the chat session id + tele-triage
  // session id carried across turns (the route persists signed-in
  // conversations and updates one triage intake row per conversation).
  const [threads, setThreads] = useState<Threads>(EMPTY_THREADS)
  const [busyPanel, setBusyPanel] = useState<PawzslyTab | null>(null)
  const [shopInput, setShopInput] = useState("")
  const sessionRef = useRef<string | null>(null)
  const triageSessionRef = useRef<string | null>(null)

  const openDrawer = useCallback((nextTab: PawzslyTab = "ask") => {
    lastFocusRef.current = document.activeElement as HTMLElement | null
    setTab(nextTab)
    setAddedIds([])
    setOpen(true)
  }, [])

  const closeDrawer = useCallback(() => {
    setOpen(false)
    lastFocusRef.current?.focus?.()
  }, [])

  // Every "pawzsly:open" dispatcher in the app (design header hamburger,
  // market header hamburger, mobile bar, hero/story CTAs, OpenPawzslyButton)
  // reaches this one listener.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const detailTab = (e as CustomEvent).detail?.tab
      openDrawer(
        detailTab === "book" || detailTab === "triage" || detailTab === "shop" ? detailTab : "ask",
      )
    }
    window.addEventListener("pawzsly:open", onOpen)
    return () => window.removeEventListener("pawzsly:open", onOpen)
  }, [openDrawer])

  // body scroll lock while open + Escape closes (the reference's body.lock).
  useEffect(() => {
    if (!open) return
    document.body.classList.add("pawzsly-lock")
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDrawer()
    }
    window.addEventListener("keydown", onKey)
    return () => {
      document.body.classList.remove("pawzsly-lock")
      window.removeEventListener("keydown", onKey)
    }
  }, [open, closeDrawer])

  // Shop tab + chat cards: add to the REAL shared bag (the same store the
  // product cards, PDP, and bag page use).
  const addToBag = useCart((s) => s.add)
  const money = (cents: number | null) =>
    cents != null && cents > 0 ? `$${(cents / 100).toFixed(2)}` : ""
  const handlePickAdd = (p: ShopPick) => {
    addToBag({
      productId: p.id,
      name: p.name,
      price: money(p.price),
      image: p.image || null,
      alt: p.name,
      badge: null,
      category: p.brand || undefined,
    })
    setAddedIds((ids) => [...ids, p.id])
  }

  // One send path for every panel's context box. Appends the user turn,
  // POSTs the panel's context + thread history, and renders the reply
  // with its product cards / links / actions. Any failure — network,
  // non-200, empty reply — lands as a visible unavailable message in the
  // thread, never a silent dead panel.
  const sendChat = async (panel: PawzslyTab, text: string, speciesHint?: string | null) => {
    const q = text.trim()
    if (!q || busyPanel) return
    const history = threads[panel]
      .filter((m) => !m.error)
      .slice(-12)
      .map((m) => ({ role: m.role === "user" ? "user" : "assistant", content: m.content }))
    setThreads((t) => ({ ...t, [panel]: [...t[panel], { role: "user", content: q }] }))
    setBusyPanel(panel)
    try {
      const pet = activePet
        ? activePet
        : speciesHint
          ? { name: "", species: speciesHint }
          : undefined
      const res = await fetch("/api/pawzly/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: q,
          history,
          context: PANEL_CONTEXT[panel],
          ...(pet ? { activePet: pet } : {}),
          ...(sessionRef.current ? { sessionId: sessionRef.current } : {}),
          ...(triageSessionRef.current ? { triageSessionId: triageSessionRef.current } : {}),
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data || typeof data.message !== "string" || !data.message.trim()) {
        const rateLimited = res.status === 429 && typeof data?.message === "string" && data.message
        setThreads((t) => ({
          ...t,
          [panel]: [
            ...t[panel],
            { role: "pawzsly", content: rateLimited ? data.message : UNAVAILABLE, error: true },
          ],
        }))
        return
      }
      if (typeof data.session_id === "string" && data.session_id) sessionRef.current = data.session_id
      if (typeof data.triage_session_id === "string" && data.triage_session_id) {
        triageSessionRef.current = data.triage_session_id
      }
      setThreads((t) => ({
        ...t,
        [panel]: [
          ...t[panel],
          {
            role: "pawzsly",
            content: data.message,
            products: Array.isArray(data.products) && data.products.length ? data.products : undefined,
            links: Array.isArray(data.links) && data.links.length ? data.links : undefined,
            actions: Array.isArray(data.actions) && data.actions.length ? data.actions : undefined,
            urgent: data.urgency === "EMERGENCY" || data.escalate_to_vet === true,
          },
        ],
      }))
    } catch {
      setThreads((t) => ({
        ...t,
        [panel]: [...t[panel], { role: "pawzsly", content: UNAVAILABLE, error: true }],
      }))
    } finally {
      setBusyPanel(null)
    }
  }

  const runAction = (msg: ChatMsg, a: ChatAction) => {
    if (a.type === "context") {
      const next = CONTEXT_TAB[a.context]
      if (next) setTab(next)
      return
    }
    if (a.type === "add_to_bag") {
      const card = (msg.products || []).find((p) => p.id === a.productId)
      if (card) handlePickAdd(card)
    }
  }

  // The thread renderer shared by all four panels: bubbles, the reply's
  // product cards (Add to the real bag), link chips, and context actions.
  const renderThread = (panel: PawzslyTab) => {
    const msgs = threads[panel]
    if (!msgs.length && busyPanel !== panel) return null
    return (
      <div className="pawzsly-thread" aria-live="polite">
        {msgs.map((m, i) => (
          <div key={i}>
            <div
              className={`pawzsly-msg ${m.role === "user" ? "user" : "ai"}${m.urgent ? " urgent" : ""}${
                m.error ? " error" : ""
              }`}
            >
              {m.content}
            </div>
            {m.products && m.products.length > 0 && (
              <div className="pawzsly-picks">
                {m.products.map((p) => {
                  const added = addedIds.includes(p.id)
                  const soldOut = p.inStock === false
                  return (
                    <div className="pawzsly-pick" key={p.id}>
                      <img src={p.image} alt={p.name} loading="lazy" referrerPolicy="no-referrer" />
                      <div className="pawzsly-pickinfo">
                        <strong>{p.name}</strong>
                        <span>
                          {p.brand || "All About Pawz"} · {money(p.price)}
                        </span>
                        <em>{p.reason}</em>
                        {p.inStock === true && <span className="pawzsly-stock">● In stock</span>}
                      </div>
                      <button
                        type="button"
                        className="pawzsly-pickadd"
                        onClick={() => handlePickAdd(p)}
                        disabled={added || soldOut}
                      >
                        {added ? "Added ✓" : soldOut ? "Sold out" : "Add"}
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
            {((m.links && m.links.length > 0) || (m.actions && m.actions.length > 0)) && (
              <div className="pawzsly-chips">
                {(m.links || []).map((l) => (
                  <a key={l.href + l.label} className="pawzsly-chip" href={l.href} onClick={closeDrawer}>
                    {l.label} <span>↗</span>
                  </a>
                ))}
                {(m.actions || []).map((a, j) =>
                  a.type === "context" ? (
                    <button key={j} type="button" className="pawzsly-chip" onClick={() => runAction(m, a)}>
                      {a.label} <span>↗</span>
                    </button>
                  ) : (
                    <button key={j} type="button" className="pawzsly-chip" onClick={() => runAction(m, a)}>
                      {a.label}
                    </button>
                  ),
                )}
              </div>
            )}
          </div>
        ))}
        {busyPanel === panel && (
          <div className="pawzsly-msg ai" role="status">
            Pawzsly is thinking…
          </div>
        )}
      </div>
    )
  }

  const TABS: { id: PawzslyTab; label: string }[] = [
    { id: "ask", label: "Ask Pawzsly" },
    { id: "book", label: "Book care" },
    { id: "triage", label: "Start triage" },
    { id: "shop", label: "Shop" },
  ]

  return (
    <>
      <div className={`pawzsly-backdrop${open ? " open" : ""}`} onClick={closeDrawer} aria-hidden="true" />
      <aside
        className={`pawzsly-drawer${open ? " open" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label="Pawzsly workspace"
        aria-hidden={!open}
      >
        <div className="pawzsly-drawerhead">
          <div>
            <div className="pawzsly-micro">YOUR PET-CARE COMPANION</div>
            <div className="pawzsly-drawertitle">
              Hello from <span>Pawzsly.</span>
            </div>
          </div>
          <button type="button" className="pawzsly-close" ref={closeRef} aria-label="Close drawer" onClick={closeDrawer}>
            ×
          </button>
        </div>
        <div className="pawzsly-tabs" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className="pawzsly-tab"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="pawzsly-drawerbody">
          {/* ------------------------------------------------ ASK PAWZSLY */}
          <section className="pawzsly-panel" role="tabpanel" hidden={tab !== "ask"}>
            <div className="pawzsly-eyebrow">Ask · Explore · Connect</div>
            <p className="pawzsly-steptitle">What&apos;s on your mind?</p>
            <p>Ask about pet care, finding a service, or choosing what to explore next.</p>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const data = new FormData(e.currentTarget)
                const animal = String(data.get("askAnimal") ?? "Dog")
                const q = String(data.get("askQuestion") ?? "")
                if (!q.trim()) return
                e.currentTarget.reset()
                void sendChat("ask", q, animal === "Dog" ? "dog" : animal === "Cat" ? "cat" : null)
              }}
            >
              <label className="pawzsly-label" htmlFor="askAnimal">
                Who are we talking about?
              </label>
              <select className="pawzsly-field" name="askAnimal" id="askAnimal" defaultValue="Dog">
                <option>Dog</option>
                <option>Cat</option>
                <option>Bird</option>
                <option>Reptile</option>
                <option>Small animal</option>
                <option>Not sure yet</option>
              </select>
              <label className="pawzsly-label" htmlFor="askQuestion">
                Your question
              </label>
              <textarea
                className="pawzsly-field"
                name="askQuestion"
                id="askQuestion"
                placeholder="Tell Pawzsly what you're trying to figure out…"
              />
              <button type="submit" className="pawzsly-submit" disabled={busyPanel === "ask"}>
                {busyPanel === "ask" ? "Thinking…" : <>Find my next step <span>↗</span></>}
              </button>
            </form>
            {renderThread("ask")}
            <p className="pawzsly-note">
              Pawzsly answers live — from the marketplace catalog, the salon&apos;s real services, and the
              Pawzsly U library. For diagnosis or treatment, contact a veterinarian.
            </p>
          </section>

          {/* -------------------------------------------------- BOOK CARE */}
          <section className="pawzsly-panel" role="tabpanel" hidden={tab !== "book"}>
            <div className="pawzsly-eyebrow">Book · Find · Connect</div>
            <p className="pawzsly-steptitle">Let&apos;s find the right care.</p>
            <p>Choose the kind of help you&apos;re looking for and where you need it — Pawzsly checks the real book in this chat.</p>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const data = new FormData(e.currentTarget)
                const type = String(data.get("bookType") ?? "Grooming appointment")
                const pet = String(data.get("bookPet") ?? "Dog")
                const loc = String(data.get("bookLocation") ?? "").trim()
                const details = String(data.get("bookDetails") ?? "").trim()
                const composed =
                  `I need ${type.toLowerCase()} for my ${pet.toLowerCase()}${loc ? ` near ${loc}` : ""}.` +
                  (details ? ` ${details}` : "")
                void sendChat("book", composed, pet === "Dog" ? "dog" : pet === "Cat" ? "cat" : null)
              }}
            >
              <label className="pawzsly-label" htmlFor="bookType">
                What do you need?
              </label>
              <select className="pawzsly-field" name="bookType" id="bookType" defaultValue="Grooming appointment">
                <option>Grooming appointment</option>
                <option>Veterinary care</option>
                <option>Virtual veterinary guidance</option>
                <option>Other pet service</option>
              </select>
              <label className="pawzsly-label" htmlFor="bookPet">
                Animal
              </label>
              <select className="pawzsly-field" name="bookPet" id="bookPet" defaultValue="Dog">
                <option>Dog</option>
                <option>Cat</option>
                <option>Bird</option>
                <option>Reptile</option>
                <option>Small animal</option>
              </select>
              <label className="pawzsly-label" htmlFor="bookLocation">
                City or ZIP code
              </label>
              <input
                className="pawzsly-field"
                name="bookLocation"
                id="bookLocation"
                defaultValue="Memphis, TN"
                autoComplete="postal-code"
              />
              <label className="pawzsly-label" htmlFor="bookDetails">
                Anything Pawzsly should know? (optional)
              </label>
              <textarea
                className="pawzsly-field"
                name="bookDetails"
                id="bookDetails"
                placeholder="Day you're hoping for, your pet's size, anything special…"
              />
              <button type="submit" className="pawzsly-submit" disabled={busyPanel === "book"}>
                {busyPanel === "book" ? "Checking…" : <>Find care options <span>↗</span></>}
              </button>
            </form>
            {renderThread("book")}
            <p className="pawzsly-note">
              Pawzsly works from the salon&apos;s real services and availability. The booking itself is
              confirmed in the booking flow — Pawzsly never claims a booking that isn&apos;t made.
            </p>
          </section>

          {/* ---------------------------------------------- START TRIAGE */}
          <section className="pawzsly-panel" role="tabpanel" hidden={tab !== "triage"}>
            <div className="pawzsly-eyebrow">Triage · Understand · Act</div>
            <p className="pawzsly-steptitle">What have you noticed?</p>
            <p>Share a few details to start organizing your concern and identify an appropriate next step.</p>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const data = new FormData(e.currentTarget)
                const animal = String(data.get("triageAnimal") ?? "Dog")
                const concern = String(data.get("triageConcern") ?? "Change in behavior")
                const details = String(data.get("triageDetails") ?? "").trim()
                const text = details
                  ? `Concern: ${concern}. ${details}`
                  : `My ${animal.toLowerCase()} has a concern: ${concern.toLowerCase()}.`
                void sendChat("triage", text, animal === "Dog" ? "dog" : animal === "Cat" ? "cat" : null)
              }}
            >
              <label className="pawzsly-label" htmlFor="triageAnimal">
                Animal
              </label>
              <select className="pawzsly-field" name="triageAnimal" id="triageAnimal" defaultValue="Dog">
                <option>Dog</option>
                <option>Cat</option>
                <option>Bird</option>
                <option>Reptile</option>
                <option>Small animal</option>
              </select>
              <label className="pawzsly-label" htmlFor="triageConcern">
                What&apos;s happening?
              </label>
              <select className="pawzsly-field" name="triageConcern" id="triageConcern" defaultValue="Change in behavior">
                <option>Change in behavior</option>
                <option>Eating or drinking differently</option>
                <option>Skin, coat, or grooming concern</option>
                <option>Digestive concern</option>
                <option>Breathing or mobility concern</option>
                <option>Something else</option>
              </select>
              <label className="pawzsly-label" htmlFor="triageDetails">
                Anything else to share?
              </label>
              <textarea
                className="pawzsly-field"
                name="triageDetails"
                id="triageDetails"
                placeholder="When did it start? What have you noticed?"
              />
              <button type="submit" className="pawzsly-submit" disabled={busyPanel === "triage"}>
                {busyPanel === "triage" ? "Reviewing…" : <>Review next steps <span>↗</span></>}
              </button>
            </form>
            {renderThread("triage")}
            <p className="pawzsly-note">
              <strong>Urgent:</strong> If your pet is struggling to breathe, collapsing, having seizures, experiencing
              severe bleeding, or may have ingested a toxin, contact an emergency veterinarian or animal poison-control
              service immediately. Do not wait for an online response.
            </p>
          </section>
          {/* ------------------------------------------------------- SHOP
              Owner directive 2026-10-22: "add shop to the nav — that's where
              the shop suggestions show up, the same as before." Real picks
              from /api/pawzly/recommendations (Algolia + catalog stock),
              real Add-to-bag, the marketplace browse link — and (owner,
              same day) a context box: type what you need and the chat
              returns real product cards right here. */}
          <section className="pawzsly-panel" role="tabpanel" hidden={tab !== "shop"}>
            <div className="pawzsly-eyebrow">Shop · Discover · Fill the basket</div>
            <p className="pawzsly-steptitle">Some picks to get you started.</p>
            <p>
              {picksMessage ||
                "Thoughtful picks from the marketplace — popular right now, ready for the bag."}
            </p>
            {picks === null ? (
              <p className="pawzsly-note">Finding a few good things…</p>
            ) : picks.length === 0 ? (
              <p className="pawzsly-note">
                No picks right now — the full marketplace is one tap away.
              </p>
            ) : (
              <div className="pawzsly-picks">
                {picks.map((p) => {
                  const added = addedIds.includes(p.id)
                  const soldOut = p.inStock === false
                  return (
                    <div className="pawzsly-pick" key={p.id}>
                      <img src={p.image} alt={p.name} loading="lazy" referrerPolicy="no-referrer" />
                      <div className="pawzsly-pickinfo">
                        <strong>{p.name}</strong>
                        <span>
                          {p.brand || "All About Pawz"} · {money(p.price)}
                        </span>
                        <em>{p.reason}</em>
                        {p.inStock === true && <span className="pawzsly-stock">● In stock</span>}
                      </div>
                      <button
                        type="button"
                        className="pawzsly-pickadd"
                        onClick={() => handlePickAdd(p)}
                        disabled={added || soldOut}
                      >
                        {added ? "Added ✓" : soldOut ? "Sold out" : "Add"}
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const q = shopInput
                if (!q.trim()) return
                setShopInput("")
                void sendChat("shop", q)
              }}
            >
              <div className="pawzsly-chatrow">
                <input
                  className="pawzsly-field"
                  value={shopInput}
                  onChange={(e) => setShopInput(e.target.value)}
                  placeholder="I need a leash for a large dog…"
                  aria-label="Ask Pawzsly to find a product"
                />
                <button type="submit" className="pawzsly-send" disabled={busyPanel === "shop"}>
                  {busyPanel === "shop" ? "…" : "Ask"}
                </button>
              </div>
            </form>
            {renderThread("shop")}
            <a className="pawzsly-submit pawzsly-shopall" href="/shop" onClick={closeDrawer}>
              Browse the whole marketplace <span>↗</span>
            </a>
            <p className="pawzsly-note">
              Picks come from the live marketplace catalog. Ask above and Pawzsly searches the shop
              for you — or use Ask Pawzsly for care guidance.
            </p>
          </section>
        </div>
      </aside>
    </>
  )
}

export default PawzslyDrawer
