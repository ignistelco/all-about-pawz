"use client";

// ---------------------------------------------------------------------------
// PawzslyChat — the floating AI triage assistant, wired to the owner's
// `triage-chat` Supabase edge function (deployed + verified live).
//
// The owner supplied this widget code verbatim; the only change is the vet
// escalation link: the spec's /vet-care/book route does not exist on this
// site, so escalation goes to the real booking flow (/book).
//
// Contract (edge function v6, tested):
//   POST { message, conversation_history } →
//   { triage_id, urgency, message, red_flags, escalate_to_vet, products[] }
//   products: { id, name, slug, brand, short_description, price(cents), reason }
// ---------------------------------------------------------------------------

import { useState, useRef, useEffect } from "react";
import { usePathname } from "next/navigation";
import { Sparkle, X } from "@phosphor-icons/react";
import { useCart } from "@/lib/wizard/cart-store";
import { usePetProfile } from "@/lib/pet-store";

const RED = "#E53935";
const STORE_KEY = "pawzsly:v1";
const HIDDEN_PREFIXES = ["/admin", "/groomer", "/seller", "/access-", "/learn", "/auth", "/products/"];

interface Product {
  id: string;
  name: string;
  slug: string;
  brand: string;
  short_description: string;
  price: number | null;
  image?: string | null;
  reason: string;
}

interface Message {
  role: "user" | "pawzsly";
  content: string;
  urgency?: string;
  products?: Product[];
  escalate_to_vet?: boolean;
}

const URGENCY_COLORS: Record<string, string> = {
  EMERGENCY: "bg-red-100 text-red-800 border-red-300",
  URGENT: "bg-orange-100 text-orange-800 border-orange-300",
  ROUTINE: "bg-neutral-100 text-neutral-800 border-neutral-300",
  INFO: "bg-gray-100 text-gray-700 border-gray-300",
};

const GREETING: Message = {
  role: "pawzsly",
  content: "Hey! I'm Pawzsly. How can I help your pet today? Describe any symptoms or ask me about products.",
};

const SITE_SUGGESTIONS = [
  "What should my dog eat?",
  "Best treats for training?",
  "My cat keeps scratching the couch",
];

function ProductCardWithAdd({ product }: { product: Product }) {
  // NO STARS — user hates star ratings in chat. Do not add Star icons, rating
  // displays, or review counts to this component. Ever.
  const cart = useCart();
  const [added, setAdded] = useState(false);

  const handleAdd = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    cart.add({
      id: product.id,
      name: product.name,
      priceCents: product.price || 0,
      image: product.image || "",
      slug: product.slug,
    } as any);
    setAdded(true);
    setTimeout(() => setAdded(false), 2000);
  };

  return (
    <div className="block bg-white border border-neutral-200 rounded-xl p-3">
      <a href={`/products/${product.slug}`} className="block hover:opacity-90 transition">
        <div className="flex items-center gap-2">
          {product.image && <img src={product.image} alt="" className="h-12 w-12 shrink-0 rounded object-cover" loading="lazy" />}
          <div className="min-w-0">
            <div className="font-medium text-sm text-gray-900 truncate">{product.name}</div>
            <div className="text-xs text-gray-500">{product.brand}</div>
          </div>
        </div>
        <div className="flex items-center justify-between mt-1">
          <span className="text-xs text-neutral-500">{product.reason}</span>
          {product.price && (
            <span className="text-sm font-semibold text-gray-900">
              ${(product.price / 100).toFixed(2)}
            </span>
          )}
        </div>
      </a>
      <button
        onClick={handleAdd}
        className={`mt-2 w-full rounded-full py-1.5 text-xs font-semibold transition-colors ${
          added ? "bg-green-600 text-white" : "cursor-pointer bg-black text-white hover:bg-neutral-800"
        }`}
      >
        {added ? "✓ Added to Bag" : "Add to Bag"}
      </button>
    </div>
  );
}

export default function PawzslyChat() {
  const pathname = usePathname() || "/";
  const [open, setOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [messages, setMessages] = useState<Message[]>([GREETING]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [history, setHistory] = useState<Array<{ role: string; content: string }>>([]);
  const [mode, setMode] = useState<"pet" | "general">("pet");
  const { activePet } = usePetProfile();
  const bottomRef = useRef<HTMLDivElement>(null);

  // Restore the conversation + open state so context follows the visitor
  // across every page (including into the customer portal).
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(STORE_KEY);
      if (raw) {
        const saved = JSON.parse(raw);
        if (Array.isArray(saved.messages) && saved.messages.length) setMessages(saved.messages);
        if (Array.isArray(saved.history)) setHistory(saved.history);
        if (typeof saved.sessionId === "string") setSessionId(saved.sessionId);
        if (typeof saved.open === "boolean") setOpen(saved.open);
      }
    } catch {}
    setHydrated(true);
  }, []);

  // Any page can open the side card (home banner, PDP links, etc.).
  useEffect(() => {
    const openCard = () => setOpen(true);
    window.addEventListener("pawzsly:open", openCard);
    return () => window.removeEventListener("pawzsly:open", openCard);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify({ open, messages, history, sessionId }));
    } catch {}
  }, [hydrated, open, messages, history, sessionId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const sendText = async (text: string) => {
    const msg = text.trim();
    if (!msg || loading) return;

    setInput("");
    setMessages((m) => [...m, { role: "user", content: msg }]);
    setLoading(true);

    try {
      const res = await fetch("/api/pawzly/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: msg, history, sessionId, mode, activePet }),
      });
      const data = await res.json();

      const reply: Message = {
        role: "pawzsly",
        content: data.message || "Sorry, I had trouble with that. Can you try again?",
        urgency: data.urgency,
        products: data.products || [],
        escalate_to_vet: data.escalate_to_vet,
      };

      if (data.session_id) setSessionId(data.session_id);
      setMessages((m) => [...m, reply]);
      setHistory((h) => [
        ...h.slice(-6),
        { role: "user", content: msg },
        { role: "assistant", content: data.message || "" },
      ]);
    } catch {
      setMessages((m) => [
        ...m,
        { role: "pawzsly", content: "Something went wrong. Please try again." },
      ]);
    }
    setLoading(false);
  };

  const send = () => sendText(input);

  if (HIDDEN_PREFIXES.some((p) => pathname.startsWith(p))) return null;

  return (
    <>
      {/* Collapsed: slim side tab on the right edge */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed right-0 top-1/2 z-50 flex -translate-y-1/2 cursor-pointer items-center gap-2 rounded-l-2xl py-4 pl-3 pr-4 text-white shadow-lg transition-transform hover:translate-x-[-4px]"
          style={{ backgroundColor: RED }}
          aria-label="Open Pawzsly chat"
        >
          <Sparkle size={20} weight="fill" aria-hidden />
          <span className="text-[13px] font-bold tracking-wide [writing-mode:vertical-lr]">Ask Pawzsly</span>
        </button>
      )}

      {/* Open: drawer slides in from right edge, full height */}
      {open && (
        <div className="fixed inset-y-0 right-0 z-50 w-full sm:w-[400px] bg-white shadow-2xl flex flex-col border-l border-neutral-200 overflow-hidden transform transition-transform duration-300 ease-out">
          {/* Header */}
          <div className="flex items-start justify-between gap-3 border-b border-neutral-200 p-5">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-[13px] font-bold" style={{ color: RED }}>
                <Sparkle size={15} weight="fill" aria-hidden /> Pawzsly AI
              </p>
              <p className="mt-1 text-[12.5px] text-neutral-500">
                Pet care help, powered by AI
              </p>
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

          {/* Mode switcher: For my pet vs General shopping */}
          <div className="bg-white border-b border-neutral-200 px-4 py-2 flex items-center gap-2">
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

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-5 space-y-3">
            {messages.map((m, i) => (
              <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[85%] rounded-2xl p-3.5 text-[13.5px] leading-relaxed ${
                    m.role === "user"
                      ? "bg-black text-white rounded-br-md"
                      : "bg-neutral-100 text-neutral-800 rounded-tl-md"
                  }`}
                >
                  {m.urgency && m.urgency !== "INFO" && (
                    <span className={`inline-block text-xs font-semibold px-2 py-0.5 rounded-full border mb-1 ${URGENCY_COLORS[m.urgency]}`}>
                      {m.urgency}
                    </span>
                  )}
                  <p className="whitespace-pre-wrap">{m.content}</p>

                  {/* Vet escalation */}
                  {m.escalate_to_vet && (
                    <a
                      href="/book"
                      className="mt-2 inline-block bg-red-600 text-white text-xs font-semibold px-3 py-1.5 rounded-full hover:bg-red-700"
                    >
                      🩺 Book a Vet Consult
                    </a>
                  )}

                  {/* Product recommendations */}
                  {m.products && m.products.length > 0 && (
                    <div className="mt-2 space-y-2">
                      <div className="text-xs font-semibold text-gray-500">Recommended for you:</div>
                      {m.products.map((p) => (
                        <ProductCardWithAdd key={p.id} product={p} />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {loading && (
              <div className="flex justify-start">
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
              </div>
            )}
            {messages.length <= 1 && !loading && (
              <div className="flex flex-wrap gap-2">
                {SITE_SUGGESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => sendText(q)}
                    className="cursor-pointer rounded-full border border-neutral-300 bg-white px-3.5 py-2 text-[12.5px] font-semibold text-neutral-800 transition-colors hover:border-black"
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Input */}
          <div className="border-t border-neutral-200 p-4 bg-white">
            <div className="flex items-center gap-2">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && send()}
                placeholder="Ask Pawzsly…"
                className="h-12 flex-1 rounded-full border border-neutral-300 bg-white px-4 text-[14px] text-neutral-900 placeholder:text-neutral-400 focus:border-black focus:outline-none"
                disabled={loading}
              />
              <button
                onClick={send}
                disabled={loading || !input.trim()}
                aria-label="Send message"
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
          </div>
        </div>
      )}
    </>
  );
}
