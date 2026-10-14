"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { Check, ShoppingBag, Sparkle, X } from "@phosphor-icons/react"
import { useCart, formatCents } from "@/lib/wizard/cart-store"
import { usePetProfile } from "@/lib/pet-store"
import type { MiniRec } from "@/lib/shop/taxonomy-db"
import { PawzslyContextMenu } from "./pawzsly-context-menu"
import {
  PAWZSLY_CONTEXT_META,
  TELE_TRIAGE_DISCLOSURE,
  isPawzslyContext,
  type PawzslyContext,
} from "@/lib/pawzsly/context"

// ---------------------------------------------------------------------------
// PdpPawzsly — the red "Ask Pawzsly" tab + slide-over panel.
//
// Wired to the REAL /api/pawzly/chat endpoint (triage-chat edge function +
// enterprise catalog product picks). No fake responses: if the backend is
// unreachable the panel shows an honest error and the recommendation cards
// still work via the cart store.
//
// The panel receives the current product as context so questions like
// "Is this good for senior dogs?" are answered in context.
// ---------------------------------------------------------------------------

const RED = "#E53935"

type ChatMsg = {
  role: "user" | "pawzsly"
  content: string
  links?: { label: string; href: string }[]
  actions?: { type: "context"; context: PawzslyContext; label: string }[]
}

export type PawzslyProductCtx = {
  id: string
  name: string
  brand: string | null
  priceCents: number | null
}

function RecCard({ item }: { item: MiniRec }) {
  // NO STARS — user hates star ratings in chat. Do not add Star icons, rating
  // displays, or review counts to this component. Ever.
  const s = useCart()
  const [added, setAdded] = useState(false)
  return (
    <div className="flex items-center gap-3 rounded-xl border border-neutral-200 bg-white p-3">
      <Link
        href={`/products/${item.slug}`}
        className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-white"
        aria-label={item.name}
      >
        {item.image ? (
          <img src={item.image} alt="" width={112} height={112} loading="lazy" className="h-full w-full object-contain" />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-[10px] text-neutral-400">No image</span>
        )}
      </Link>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-[12.5px] font-semibold leading-snug text-neutral-900">{item.name}</p>
        <p className="mt-0.5 text-[13px] font-bold text-neutral-900">
          {item.priceCents != null ? formatCents(item.priceCents) : ""}
        </p>
      </div>
      <button
        type="button"
        onClick={() => {
          s.add({
            productId: item.id,
            name: item.name,
            price: item.priceCents != null ? formatCents(item.priceCents) : "",
            image: item.image,
            category: item.brand,
          })
          setAdded(true)
        }}
        disabled={added}
        className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-bold transition-colors ${
          added ? "bg-neutral-100 text-neutral-500" : "cursor-pointer bg-black text-white hover:bg-neutral-800"
        }`}
      >
        {added ? (
          <>
            <Check size={13} weight="bold" /> Added
          </>
        ) : (
          <>
            <ShoppingBag size={13} weight="fill" /> Add
          </>
        )}
      </button>
    </div>
  )
}

export function PdpPawzsly({
  product,
  recommendations,
}: {
  product: PawzslyProductCtx
  recommendations: MiniRec[]
}) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<"pet" | "general">("pet")
  // Pawzsly's operating context (hamburger menu), shared with the drawer
  // through the same session-storage conversation blob.
  const [context, setContext] = useState<PawzslyContext>("shop")
  const [triageSessionId, setTriageSessionId] = useState<string | null>(null)
  const { activePet } = usePetProfile()
  const [messages, setMessages] = useState<ChatMsg[]>([])
  const [input, setInput] = useState("")
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [openProducts, setOpenProducts] = useState<MiniRec[]>([])
  const openFetched = useRef(false)
  const scrollRef = useRef<HTMLDivElement>(null)

  // Sync with the shared Pawzsly conversation (same key as the main chat)
  // so the conversation persists across PDP ↔ shop ↔ admin navigation.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("pawzsly:v1")
      if (raw) {
        const saved = JSON.parse(raw)
        if (Array.isArray(saved.messages) && saved.messages.length) {
          // Only restore text messages (not product cards, which are PDP-specific)
          const textMsgs = saved.messages.filter((m: any) => m.role && m.content && !m.products)
          if (textMsgs.length) setMessages(textMsgs.slice(-20))
        }
        if (isPawzslyContext(saved.context)) setContext(saved.context)
        if (typeof saved.triageSessionId === "string") setTriageSessionId(saved.triageSessionId)
      }
    } catch {}
  }, [])

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("pawzsly:v1")
      const saved = raw ? JSON.parse(raw) : {}
      saved.messages = messages.slice(-20)
      saved.history = messages.slice(-8).map((m) => ({
        role: m.role === "user" ? "user" : "assistant",
        content: m.content,
      }))
      saved.context = context
      saved.triageSessionId = triageSessionId
      sessionStorage.setItem("pawzsly:v1", JSON.stringify(saved))
    } catch {}
  }, [messages, context, triageSessionId])

  // Switching context never wipes the conversation — Pawzsly acknowledges
  // the switch in-thread with one short line and carries on.
  const switchContext = (next: PawzslyContext) => {
    if (next === context) return
    setContext(next)
    setMessages((m) => [...m, { role: "pawzsly", content: PAWZSLY_CONTEXT_META[next].ack }])
  }

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })
  }, [messages, open])

  // Lock body scroll when the panel is open.
  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = "hidden"
    return () => {
      document.body.style.overflow = prev
    }
  }, [open ])

  // On first open, pull the chat route's open picks (real products, shown
  // before the shopper asks anything) and render them with RecCard.
  useEffect(() => {
    if (!open || openFetched.current) return
    openFetched.current = true
    fetch("/api/pawzly/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ open: true, activePet, mode, context }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const products = Array.isArray(data?.products) ? data.products : []
        setOpenProducts(
          products.map((p: any) => ({
            id: String(p.id),
            slug: String(p.slug || ""),
            name: String(p.name || ""),
            brand: p.brand || null,
            image: p.image || null,
            shortDescription: "",
            priceCents: typeof p.price === "number" ? p.price : null,
            isBestseller: false,
            isOnSale: false,
            isNew: false,
          })),
        )
      })
      .catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open ])

  const send = async (text: string) => {
    const msg = text.trim()
    if (!msg || sending) return
    setError(null)
    const userMsg: ChatMsg = { role: "user", content: msg }
    const next = [...messages, userMsg]
    setMessages(next)
    setInput("")
    setSending(true)
    try {
      // Product context rides along so answers are about THIS product.
      const contextual =
        messages.length === 0
          ? `I'm looking at "${product.name}"${product.brand ? ` by ${product.brand}` : ""}${product.priceCents != null ? ` (${formatCents(product.priceCents)})` : ""} on All About Pawz. ${msg}`
          : msg
      const res = await fetch("/api/pawzly/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          message: contextual,
          history: next.slice(-8).map((m) => ({ role: m.role === "user" ? "user" : "assistant", content: m.content })),
          mode,
          activePet,
          context,
          triageSessionId,
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.message) {
        throw new Error(data?.message || "chat_failed")
      }
      if (data.triage_session_id) setTriageSessionId(data.triage_session_id)
      setMessages((m) => [
        ...m,
        {
          role: "pawzsly",
          content: String(data.message),
          links: Array.isArray(data.links) ? data.links : undefined,
          actions: Array.isArray(data.actions) ? data.actions : undefined,
        },
      ])
    } catch {
      setError("Pawzsly couldn't be reached just now. Try again in a moment — and for anything urgent, call your vet.")
    } finally {
      setSending(false)
    }
  }

  const suggestions = [
    "Is this good for senior dogs?",
    "How does this compare to similar products?",
    "What size should I get?",
  ]

  return (
    <>
      {/* Tab — desktop: fixed right edge, vertically centered */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Ask Pawzsly about this product"
        className="fixed right-0 top-1/2 z-40 hidden -translate-y-1/2 cursor-pointer items-center gap-2 rounded-l-2xl py-4 pl-3 pr-4 text-white shadow-lg transition-transform hover:translate-x-[-4px] md:flex"
        style={{ backgroundColor: RED }}
      >
        <Sparkle size={20} weight="fill" aria-hidden />
        <span className="text-[13px] font-bold tracking-wide [writing-mode:vertical-lr]">Ask Pawzsly</span>
      </button>

      {/* Tab — mobile: floating circular button */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Ask Pawzsly about this product"
        className="fixed bottom-6 right-6 z-40 flex h-14 w-14 cursor-pointer items-center justify-center rounded-full text-white shadow-xl md:hidden"
        style={{ backgroundColor: RED }}
      >
        <Sparkle size={24} weight="fill" aria-hidden />
      </button>

      {/* Slide-over */}
      {open && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Ask Pawzsly">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} aria-hidden />
          <div className="absolute right-0 top-0 flex h-full w-full max-w-[380px] flex-col bg-white shadow-2xl">
            {/* Header */}
            <div className="flex items-start justify-between gap-3 border-b border-neutral-200 p-5">
              <div className="flex min-w-0 items-start gap-2">
                <PawzslyContextMenu context={context} onSelect={switchContext} />
                <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-[13px] font-bold" style={{ color: RED }}>
                  <Sparkle size={15} weight="fill" aria-hidden /> Pawzsly AI
                </p>
                <p className="mt-1 line-clamp-2 text-[12.5px] text-neutral-500">
                  Asking about <span className="font-semibold text-neutral-900">{product.name}</span>
                </p>
                <span className="mt-2 inline-block rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] font-semibold text-neutral-700">
                  {PAWZSLY_CONTEXT_META[context].label} mode
                </span>
                {/* Mode switcher */}
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-[11px] text-neutral-500">Shopping for:</span>
                  <div className="flex rounded-full bg-neutral-100 p-0.5">
                    <button
                      type="button"
                      onClick={() => setMode("pet")}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        mode === "pet" ? "bg-neutral-900 text-white" : "text-neutral-600"
                      }`}
                    >
                      My pet
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode("general")}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        mode === "general" ? "bg-neutral-900 text-white" : "text-neutral-600"
                      }`}
                    >
                      Someone else
                    </button>
                  </div>
                </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close Pawzsly panel"
                className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-neutral-100"
              >
                <X size={18} />
              </button>
            </div>

            {/* AI tele-triage disclosure — visible the whole time Tele-triage
                context is active (disclosure tag: pawzsly-ai-tele-triage). */}
            {context === "triage" && (
              <div
                data-disclosure="pawzsly-ai-tele-triage"
                className="border-b border-amber-200 bg-amber-50 px-5 py-2.5 text-[11.5px] leading-relaxed text-amber-900"
              >
                {TELE_TRIAGE_DISCLOSURE}
              </div>
            )}

            {/* Messages */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto p-5">
              {messages.length === 0 ? (
                <div className="space-y-4">
                  <div className="rounded-2xl rounded-tl-md bg-neutral-100 p-4">
                    <p className="text-[13.5px] leading-relaxed text-neutral-800">
                      Hi! I can help with this product — ingredients, sizing, whether it fits your pet, or how it
                      compares to similar picks. What would you like to know?
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {suggestions.map((q) => (
                      <button
                        key={q}
                        type="button"
                        onClick={() => send(q)}
                        className="cursor-pointer rounded-full border border-neutral-300 bg-white px-3.5 py-2 text-[12.5px] font-semibold text-neutral-800 transition-colors hover:border-black"
                      >
                        {q}
                      </button>
                    ))}
                  </div>
                  {openProducts.length > 0 && (
                    <div className="pt-2">
                      <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-400">
                        Recommended for you
                      </p>
                      <div className="space-y-2">
                        {openProducts.slice(0, 4).map((r) => (
                          <RecCard key={r.id} item={r} />
                        ))}
                      </div>
                    </div>
                  )}
                  {recommendations.length > 0 && (
                    <div className="pt-2">
                      <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.12em] text-neutral-400">
                        Goes well with
                      </p>
                      <div className="space-y-2">
                        {recommendations.slice(0, 3).map((r) => (
                          <RecCard key={r.id} item={r} />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {messages.map((m, i) => (
                    <div
                      key={i}
                      className={`max-w-[85%] rounded-2xl p-3.5 text-[13.5px] leading-relaxed ${
                        m.role === "user"
                          ? "ml-auto rounded-br-md bg-black text-white"
                          : "rounded-tl-md bg-neutral-100 text-neutral-800"
                      }`}
                    >
                      {m.content}
                      {m.role === "pawzsly" && m.links && m.links.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {m.links.map((l) => (
                            <a
                              key={l.href + l.label}
                              href={l.href}
                              className="inline-block rounded-full bg-black px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-neutral-800"
                            >
                              {l.label}
                            </a>
                          ))}
                        </div>
                      )}
                      {m.role === "pawzsly" && m.actions && m.actions.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {m.actions.map((a) => (
                            <button
                              key={a.label}
                              type="button"
                              onClick={() => a.type === "context" && switchContext(a.context)}
                              className="cursor-pointer rounded-full border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-800 transition-colors hover:border-black"
                            >
                              {a.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                  {sending && (
                    <div className="max-w-[85%] rounded-2xl rounded-tl-md bg-neutral-100 p-3.5">
                      <span className="inline-flex gap-1" aria-label="Pawzsly is typing">
                        {[0, 1, 2].map((d) => (
                          <span
                            key={d}
                            className="h-1.5 w-1.5 animate-bounce rounded-full bg-neutral-400"
                            style={{ animationDelay: `${d * 150}ms` }}
                          />
                        ))}
                      </span>
                    </div>
                  )}
                </div>
              )}
              {error && (
                <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3.5 text-[13px] font-medium text-[#E53935]">
                  {error}
                </p>
              )}
            </div>

            {/* Input */}
            <form
              className="border-t border-neutral-200 p-4"
              onSubmit={(e) => {
                e.preventDefault()
                send(input)
              }}
            >
              <div className="flex items-center gap-2">
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask about this product…"
                  maxLength={500}
                  aria-label="Ask Pawzsly about this product"
                  className="h-12 flex-1 rounded-full border border-neutral-300 bg-white px-4 text-[14px] text-neutral-900 placeholder:text-neutral-400 focus:border-black focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sending || !input.trim()}
                  aria-label="Send question"
                  className="flex h-12 w-12 shrink-0 cursor-pointer items-center justify-center rounded-full text-white transition-colors disabled:opacity-40"
                  style={{ backgroundColor: RED }}
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
                    <path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </button>
              </div>
              <p className="mt-2 text-center text-[11px] text-neutral-400">
                Pawzsly helps with care questions — not a vet. Urgent issue? Call your vet.
              </p>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
