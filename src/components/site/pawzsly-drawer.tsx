"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useCart } from "@/lib/wizard/cart-store"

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
//                "Hello from Pawzsly." (Georgia serif, "Pawzsly." teal) +
//                39px round × close
//   tabs — ASK PAWZSLY / BOOK CARE / START TRIAGE (active = teal text +
//          orange underline)
//   drawerbody — the three tabpanels with the reference's fields, black
//                "FIND MY NEXT STEP ↗"-style submit buttons, the
//                .response confirmation boxes, and the .note disclaimers.
//
// OPEN SOURCES (all dispatch the "pawzsly:open" window event): the design
// header's hamburger, the market header's hamburger, the mobile bar's
// Pawzsly button, the hero's "Ask Pawzsly", the story "Meet Pawzsly", and
// every OpenPawzslyButton. A CustomEvent may pass detail.tab to preselect
// a panel ("ask" | "book" | "triage"); the plain Event opens "ask".
// ---------------------------------------------------------------------------

type PawzslyTab = "ask" | "book" | "triage" | "shop"

interface SubmitResponse {
  ask: string
  book: string
  triage: string
}

const TABS: { id: PawzslyTab; label: string }[] = [
  { id: "ask", label: "Ask Pawzsly" },
  { id: "book", label: "Book care" },
  { id: "triage", label: "Start triage" },
  { id: "shop", label: "Shop" },
]

// A shop suggestion — the shape POST /api/pawzly/recommendations returns
// (the SAME endpoint the previous drawer's "picks to get you started" used;
// real Algolia products + catalog stock truth).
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

export function PawzslyDrawer() {
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<PawzslyTab>("ask")
  const [response, setResponse] = useState<SubmitResponse>({ ask: "", book: "", triage: "" })
  const lastFocusRef = useRef<HTMLElement | null>(null)
  const closeRef = useRef<HTMLButtonElement | null>(null)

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
  }, [open])

  const openDrawer = useCallback((nextTab: PawzslyTab = "ask") => {
    lastFocusRef.current = document.activeElement as HTMLElement | null
    setTab(nextTab)
    setResponse({ ask: "", book: "", triage: "" })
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

  // The reference submit handlers, verbatim copy.
  const submitAsk = (animal: string, question: string) => {
    const q = question.trim()
    setResponse({
      ...response,
      ask: q
        ? `Thanks for sharing that about your ${animal.toLowerCase()}. In the connected experience, Pawzsly would use this context to suggest relevant learning, products, or care options. For diagnosis or treatment, contact a veterinarian.`
        : "Add a question first so we can help you choose a next step.",
    })
  }
  const submitBook = (type: string, pet: string, location: string) => {
    const loc = location.trim()
    setResponse({
      ...response,
      book: loc
        ? `Your search is set for ${type.toLowerCase()} for a ${pet.toLowerCase()} near ${loc}. Live provider listings and appointment availability need to be connected to return real results.`
        : "Enter a city or ZIP code to continue.",
    })
  }
  const submitTriage = (animal: string, concern: string) => {
    setResponse({
      ...response,
      triage: `You've selected "${concern}" for your ${animal.toLowerCase()}. This prototype cannot assess symptoms or determine urgency. Contact your veterinarian for medical advice; if symptoms are severe or rapidly worsening, seek emergency veterinary care now.`,
    })
  }

  // Shop tab: add a pick to the REAL shared bag (the same store the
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
            <h2>What&apos;s on your mind?</h2>
            <p>Ask about pet care, finding a service, or choosing what to explore next.</p>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const data = new FormData(e.currentTarget)
                submitAsk(String(data.get("askAnimal") ?? "Dog"), String(data.get("askQuestion") ?? ""))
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
              <button type="submit" className="pawzsly-submit">
                Find my next step <span>↗</span>
              </button>
            </form>
            {response.ask && (
              <div className="pawzsly-response show" aria-live="polite">
                {response.ask}
              </div>
            )}
            <p className="pawzsly-note">
              Prototype only: AI responses are not connected. This experience is designed to connect questions to
              relevant resources and services.
            </p>
          </section>

          {/* -------------------------------------------------- BOOK CARE */}
          <section className="pawzsly-panel" role="tabpanel" hidden={tab !== "book"}>
            <div className="pawzsly-eyebrow">Book · Find · Connect</div>
            <h2>Let&apos;s find the right care.</h2>
            <p>Choose the kind of help you&apos;re looking for and where you need it.</p>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const data = new FormData(e.currentTarget)
                submitBook(
                  String(data.get("bookType") ?? "Grooming appointment"),
                  String(data.get("bookPet") ?? "Dog"),
                  String(data.get("bookLocation") ?? ""),
                )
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
              <button type="submit" className="pawzsly-submit">
                Find care options <span>↗</span>
              </button>
            </form>
            {response.book && (
              <div className="pawzsly-response show" aria-live="polite">
                {response.book}
              </div>
            )}
            <p className="pawzsly-note">
              Prototype only: live provider listings and appointment availability are not connected.
            </p>
          </section>

          {/* ---------------------------------------------- START TRIAGE */}
          <section className="pawzsly-panel" role="tabpanel" hidden={tab !== "triage"}>
            <div className="pawzsly-eyebrow">Triage · Understand · Act</div>
            <h2>What have you noticed?</h2>
            <p>Share a few details to start organizing your concern and identify an appropriate next step.</p>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const data = new FormData(e.currentTarget)
                submitTriage(String(data.get("triageAnimal") ?? "Dog"), String(data.get("triageConcern") ?? ""))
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
              <button type="submit" className="pawzsly-submit">
                Review next steps <span>↗</span>
              </button>
            </form>
            {response.triage && (
              <div className="pawzsly-response show" aria-live="polite">
                {response.triage}
              </div>
            )}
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
              real Add-to-bag, and the marketplace browse link. */}
          <section className="pawzsly-panel" role="tabpanel" hidden={tab !== "shop"}>
            <div className="pawzsly-eyebrow">Shop · Discover · Fill the basket</div>
            <h2>Some picks to get you started.</h2>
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
            <a className="pawzsly-submit pawzsly-shopall" href="/shop" onClick={closeDrawer}>
              Browse the whole marketplace <span>↗</span>
            </a>
            <p className="pawzsly-note">
              Picks come from the live marketplace catalog. Ask Pawzsly for care guidance; Shop is
              for filling the basket.
            </p>
          </section>
        </div>
      </aside>
    </>
  )
}

export default PawzslyDrawer
