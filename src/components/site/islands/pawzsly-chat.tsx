"use client";

// ---------------------------------------------------------------------------
// PawzslyChat — ONE Pawzsly. The site-wide drawer (this file's default
// export, mounted in the root layout) and the product-page drawer (the named
// PawzslyPanel export, mounted by the PDP) are two shells over a single
// chat implementation and a single conversation store.
//
// Both shells are DRAWERS, not modals: the drawer slides in from the right
// and the page content shifts left to make room (the shells toggle a push
// class on <body> — see usePawzslyDrawerPush and globals.css). On phones
// the drawer is full-width and overlays; there is nothing to shift.
//
// The conversation lives in a module-level store persisted to the
// sessionStorage blob "pawzsly:v1" (messages, history, sessionId, context,
// triageSessionId, open). Both shells read and write that one store, so a
// conversation started in the drawer continues on a product page (and back)
// with the same messages, the same active hamburger context, and the same
// tele-triage session — no restart, no parallel threads, no lossy copies.
//
// For signed-in customers sessionStorage is only a first-paint CACHE: the
// record is the server conversation (pawzly_chat_sessions /
// pawzly_chat_messages, read through /api/pawzly/conversations). On open,
// syncPawzslyFromServer() loads the server's active conversation and it
// overrides the cache; a guest transcript found in the cache at sign-in
// is merged into the server record instead of being lost (see the server
// sync section below). Guests keep the session-scoped cache behavior —
// their chats are never persisted server-side.
//
// The PDP shell keeps its placement/styling slot and passes the current
// product in as a conversation input (a prop, not a fork): the first
// outgoing message carries the product context, and sends can carry the
// panel's pet/general mode. Everything else — the request shape, product
// picks on open, the six hamburger contexts, add-to-bag — is the one shared
// behavior below.
//
// Contract (edge function v6, tested):
//   POST { message, conversation_history } →
//   { triage_id, urgency, message, red_flags, escalate_to_vet, products[] }
//   products: { id, name, slug, brand, short_description, price(cents), reason }
// ---------------------------------------------------------------------------

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check, ClockCounterClockwise, ShoppingBag, Sparkle, X } from "@phosphor-icons/react";
import { formatCents, useCart } from "@/lib/wizard/cart-store";
import { usePetProfile } from "@/lib/pet-store";
import type { MiniRec } from "@/lib/shop/taxonomy-db";
import { PawzslyContextMenu } from "./pawzsly-context-menu";
import {
  PAWZSLY_CONTEXT_META,
  TELE_TRIAGE_DISCLOSURE,
  actionForDisposition,
  isPawzslyContext,
  triageActionFor,
  type PawzslyContext,
} from "@/lib/pawzsly/context";

const RED = "#E53935";
/** Canonical brand orange (orange-600) — the drawer handle's color. */
const ORANGE = "#ea580c";
const STORE_KEY = "pawzsly:v1";
const HIDDEN_PREFIXES = ["/access-", "/learn", "/auth", "/products/"];
// Portal shells (admin / employee / seller): the floating side tab never
// renders here — the shell's top bar carries the Pawzsly entry instead
// (owner ruling 2026-10-15) — but the drawer itself DOES render, so the
// top-bar entry opens the same ONE conversation in these shells too.
const TAB_HIDDEN_PREFIXES = ["/admin", "/employee", "/seller"];

interface Product {
  id: string;
  name: string;
  slug: string;
  brand: string;
  short_description: string;
  price: number | null;
  image?: string | null;
  reason: string;
  /** Catalog stock truth joined server-side. Only an explicit false
   *  gates the card — undefined means availability is unknown. */
  inStock?: boolean;
}

interface ChatLink {
  label: string;
  href: string;
}

type ChatAction =
  | {
      type: "context";
      context: PawzslyContext;
      label: string;
    }
  // Additive (I-6): the Pawzsly tool loop's add_to_bag result. Executed
  // through the SAME cart path as the product card's Add to Bag button.
  | {
      type: "add_to_bag";
      productId: string;
      label: string;
    };

interface Message {
  role: "user" | "pawzsly";
  content: string;
  urgency?: string;
  products?: Product[];
  escalate_to_vet?: boolean;
  /** The server's disposition decision (architecture §2), when the
   *  triage pipeline resolved one for this turn. */
  disposition?: number;
  disposition_pathway?: string;
  links?: ChatLink[];
  actions?: ChatAction[];
}

/** The product a PDP is about — a conversation input for PawzslyPanel. */
export type PawzslyProductCtx = {
  id: string;
  name: string;
  brand: string | null;
  priceCents: number | null;
};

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

// ---------------------------------------------------------------------------
// The one conversation store.
//
// State is module-level so every mounted Pawzsly shell shares the same
// instance; sessionStorage is the persistence layer (the "pawzsly:v1" blob),
// not a second copy of the truth that shells re-interpret.
// ---------------------------------------------------------------------------

interface PawzslyState {
  hydrated: boolean;
  drawerOpen: boolean;
  messages: Message[];
  history: Array<{ role: string; content: string }>;
  sessionId: string | null;
  context: PawzslyContext;
  triageSessionId: string | null;
  loading: boolean;
}

const INITIAL_STATE: PawzslyState = {
  hydrated: false,
  drawerOpen: false,
  messages: [GREETING],
  history: [],
  sessionId: null,
  context: "shop",
  triageSessionId: null,
  loading: false,
};

let state: PawzslyState = INITIAL_STATE;
const listeners = new Set<() => void>();
let openPicksRequested = false;

function persist() {
  if (!state.hydrated) return;
  try {
    sessionStorage.setItem(
      STORE_KEY,
      JSON.stringify({
        open: state.drawerOpen,
        messages: state.messages,
        history: state.history,
        sessionId: state.sessionId,
        context: state.context,
        triageSessionId: state.triageSessionId,
      }),
    );
  } catch {}
}

function setState(patch: Partial<PawzslyState>) {
  state = { ...state, ...patch };
  persist();
  listeners.forEach((l) => l());
}

// Restore the conversation + open state so context follows the visitor
// across every page (including into the customer portal).
function hydrate() {
  if (state.hydrated) return;
  let patch: Partial<PawzslyState> = {};
  try {
    const raw = sessionStorage.getItem(STORE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (Array.isArray(saved.messages) && saved.messages.length) patch.messages = saved.messages;
      if (Array.isArray(saved.history)) patch.history = saved.history;
      if (typeof saved.sessionId === "string") patch.sessionId = saved.sessionId;
      if (isPawzslyContext(saved.context)) patch.context = saved.context;
      if (typeof saved.triageSessionId === "string") patch.triageSessionId = saved.triageSessionId;
      if (typeof saved.open === "boolean") patch.drawerOpen = saved.open;
    }
  } catch {}
  state = { ...state, ...patch, hydrated: true };
  persist();
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot() {
  return state;
}

function getServerSnapshot() {
  return INITIAL_STATE;
}

function usePawzsly() {
  const s = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  useEffect(() => {
    hydrate();
  }, []);
  return s;
}

function setDrawerOpen(open: boolean) {
  setState({ drawerOpen: open });
}

// ---------------------------------------------------------------------------
// Drawer mechanics — shared by both shells.
//
// SIDE: the site-wide AI drawer (Shell 1) opens to the LEFT edge — the
// owner's design (aapawz-landing globals.css: .drawer{inset:0 auto 0 0;
// transform:translateX(-102%); width:min(470px,100%)}), anchored under the
// top-left hamburger. The PDP shell (Shell 2) keeps its own right-edge
// drawer — it hangs off the right-edge handle on /products/* pages.
//
// Push, don't cover: while a drawer is open, <body> carries the push class
// for its side and globals.css gives it the matching margin, so the page
// content shifts to make room. Below md the class has no effect — the
// drawer is full-width and overlays (a phone has nothing to shift).
// The class is removed on close/unmount so no surface is left shifted.
// ---------------------------------------------------------------------------

const DRAWER_PUSH_CLASS_LEFT = "pawzsly-drawer-push";
const DRAWER_PUSH_CLASS_RIGHT = "pawzsly-drawer-push-right";

function usePawzslyDrawerPush(open: boolean, side: "left" | "right" = "left") {
  useEffect(() => {
    if (!open) return;
    const cls = side === "left" ? DRAWER_PUSH_CLASS_LEFT : DRAWER_PUSH_CLASS_RIGHT;
    document.body.classList.add(cls);
    return () => {
      document.body.classList.remove(cls);
    };
  }, [open, side]);
}

/** Escape closes the drawer — it is non-modal, so no library does it. */
function usePawzslyDrawerEscape(open: boolean, onClose: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
}

// Slide timing shared by both drawer shells — the owner's design timing
// (aapawz-landing: transform .35s var(--ease), --ease: cubic-bezier(.2,.75,.2,1)),
// in step with the body margin transition in globals.css. The visibility flip
// is delayed until the slide-out completes, so a closing drawer is seen
// leaving; while closed the drawer is hidden, inert and aria-hidden — never
// focusable, never announced. `side` picks the edge the drawer lives on:
// "left" (site-wide shell, per the design) hides at translateX(-100%).
function drawerSlideStyle(open: boolean, side: "left" | "right" = "left"): React.CSSProperties {
  return {
    transform: open ? "translateX(0)" : side === "left" ? "translateX(-100%)" : "translateX(100%)",
    visibility: open ? "visible" : "hidden",
    transitionProperty: "transform, visibility",
    transitionDuration: "350ms, 0s",
    transitionTimingFunction: "cubic-bezier(0.2, 0.75, 0.2, 1), linear",
    transitionDelay: open ? "0s, 0s" : "0s, 350ms",
  };
}

// Switching context never wipes the conversation — Pawzsly acknowledges
// the switch in-thread with one short line and carries on.
function switchPawzslyContext(next: PawzslyContext) {
  if (next === state.context) return;
  setState({
    context: next,
    messages: [...state.messages, { role: "pawzsly", content: PAWZSLY_CONTEXT_META[next].ack }],
  });
}

/** A saved conversation's thread, in the shape the Memory API returns. */
export interface PawzslyResumeMessage {
  role: "user" | "pawzsly";
  content: string;
  urgency?: string;
  products?: Product[];
  escalate_to_vet?: boolean;
  disposition?: number;
  disposition_pathway?: string;
  links?: ChatLink[];
  actions?: ChatAction[];
}

// Put a server conversation into the ONE store: the thread, the active
// context and the server session id all replace the current conversation,
// so continuing the chat appends to the same saved record (the chat route
// keys its persist step on this sessionId and returns it as session_id).
// A server conversation is never "fresh" — open picks must not be
// injected over it.
function applyServerConversation(input: {
  sessionId: string;
  context: PawzslyContext;
  triageSessionId?: string | null;
  messages: PawzslyResumeMessage[];
  openDrawer?: boolean;
}) {
  const messages: Message[] = input.messages.length
    ? input.messages.map((m) => ({ ...m }))
    : [GREETING];
  const history = input.messages
    .map((m) => ({ role: m.role === "user" ? "user" : "assistant", content: m.content }))
    .slice(-12);
  openPicksRequested = true;
  setState({
    messages,
    history,
    sessionId: input.sessionId,
    context: input.context,
    triageSessionId: input.triageSessionId ?? null,
    loading: false,
    ...(input.openDrawer ? { drawerOpen: true } : {}),
  });
}

// Resume a saved conversation (the Memory page, /customer/pawzsly) in the
// ONE store and open the drawer on it.
export function resumePawzslyConversation(input: {
  sessionId: string;
  context: PawzslyContext;
  triageSessionId?: string | null;
  messages: PawzslyResumeMessage[];
}) {
  applyServerConversation({ ...input, openDrawer: true });
}

// ---------------------------------------------------------------------------
// Server sync — the cross-surface unification.
//
// Contracts this is built on (read from the route sources):
//   GET  /api/pawzly/conversations      → 401 for guests; signed-in:
//        { signed_in: true, conversations: [...] } ordered by updated_at
//        DESC, so [0] is the user's most recent active conversation.
//   GET  /api/pawzly/conversations/[id] → owner-only (404 otherwise):
//        { conversation: { id, context, triage_session_id, messages } }
//        with messages in thread order, role "user" | "pawzsly", and the
//        product picks / links / actions a message carried — resuming
//        the messages restores the open-picks cards with them.
//   POST /api/pawzly/chat               → persists each signed-in
//        exchange into body.sessionId when it names an owned session
//        (otherwise a new one) and returns the id as session_id — the
//        panel already passes state.sessionId and adopts session_id.
//   POST /api/pawzly/conversations      → creates a server conversation
//        from a client transcript (the guest→sign-in merge, create leg).
//   POST /api/pawzly/conversations/[id] → appends a transcript to an
//        owned conversation (the merge's append leg).
//
// Failure honesty: any failure above (unreachable API, 5xx, timeout)
// leaves the sessionStorage cache exactly as it was and says nothing to
// the user — the chat degrades to cache-only, it never breaks.
// ---------------------------------------------------------------------------

export interface PawzslySavedConversation {
  id: string;
  title: string | null;
  context: PawzslyContext;
  triage_session_id: string | null;
  messages: PawzslyResumeMessage[];
}

export type PawzslyConversationLoad =
  | { status: "ok"; conversation: PawzslySavedConversation }
  | { status: "not_found" | "unauthorized" | "error" };

function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, { ...init, signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

/** The one loader for a saved conversation — the panel's server sync and
 *  the Memory page both go through it, so every surface renders the same
 *  record the same way. Never throws. */
export async function loadPawzslyConversation(id: string): Promise<PawzslyConversationLoad> {
  try {
    const res = await fetchWithTimeout(`/api/pawzly/conversations/${id}`);
    if (res.status === 401) return { status: "unauthorized" };
    if (res.status === 404) return { status: "not_found" };
    if (!res.ok) return { status: "error" };
    const data = await res.json();
    const conv = data?.conversation;
    if (!conv || typeof conv.id !== "string") return { status: "error" };
    return {
      status: "ok",
      conversation: {
        id: conv.id,
        title: typeof conv.title === "string" ? conv.title : null,
        context: isPawzslyContext(conv.context) ? conv.context : "shop",
        triage_session_id: typeof conv.triage_session_id === "string" ? conv.triage_session_id : null,
        messages: (Array.isArray(conv.messages) ? conv.messages : []).map((m: any) => ({
          role: m?.role === "user" ? ("user" as const) : ("pawzsly" as const),
          content: String(m?.content || ""),
          urgency: typeof m?.urgency === "string" ? m.urgency : undefined,
          products: Array.isArray(m?.products) ? m.products : undefined,
          escalate_to_vet: m?.escalate_to_vet === true ? true : undefined,
          disposition: typeof m?.disposition === "number" ? m.disposition : undefined,
          disposition_pathway: typeof m?.disposition_pathway === "string" ? m.disposition_pathway : undefined,
          links: Array.isArray(m?.links) ? m.links : undefined,
          actions: Array.isArray(m?.actions) ? m.actions : undefined,
        })),
      },
    };
  } catch {
    return { status: "error" };
  }
}

/** The local thread minus the static client greeting (never persisted
 *  server-side — server threads start at the first real message). */
function threadWithoutGreeting(messages: Message[]): Message[] {
  return messages.length && messages[0].role === "pawzsly" && messages[0].content === GREETING.content && !messages[0].products?.length
    ? messages.slice(1)
    : messages;
}

/** True when the local thread and the server thread agree on every
 *  message they share (role + content) — one is a prefix of the other. */
function threadMatchesServer(local: Message[], server: PawzslyResumeMessage[]): boolean {
  const a = threadWithoutGreeting(local);
  const n = Math.min(a.length, server.length);
  for (let i = 0; i < n; i++) {
    if (a[i].role !== server[i].role || a[i].content !== server[i].content) return false;
  }
  return true;
}

function transcriptPayload(messages: Message[]) {
  return messages.map((m) => ({
    role: m.role === "user" ? "user" : "assistant",
    content: m.content,
    urgency: m.urgency,
    products: m.products,
    links: m.links,
    actions: m.actions,
    escalate_to_vet: m.escalate_to_vet,
  }));
}

let serverSyncInFlight: Promise<void> | null = null;

/** Reconcile the store with the server record. Runs on drawer open in
 *  both shells; concurrent opens share one flight. Resolves in every
 *  case — guests and failures simply keep the cache. */
export function syncPawzslyFromServer(): Promise<void> {
  if (serverSyncInFlight) return serverSyncInFlight;
  if (state.loading) return Promise.resolve();
  serverSyncInFlight = (async () => {
    try {
      await syncPawzslyFromServerOnce();
    } catch {
      // Cache fallback is the behavior — nothing surfaces to the user.
    } finally {
      serverSyncInFlight = null;
    }
  })();
  return serverSyncInFlight;
}

async function syncPawzslyFromServerOnce() {
  // Captured up front: if the thread changes while the fetches are in
  // flight (the user typed, sent, or switched context), this pass is
  // stale — abandon it rather than clobber the newer local state. The
  // next open reconciles again.
  const startMessages = state.messages;
  const startSessionId = state.sessionId;
  const startContext = state.context;
  const startTriageSessionId = state.triageSessionId;
  const stale = () => state.messages !== startMessages;

  // An unsynced local transcript: real user messages but no server
  // session id. Signed-in sends adopt a session_id from the chat route
  // immediately, so this shape is a guest conversation (or one whose
  // sends never reached the server) — the merge candidate.
  const guestMessages =
    !startSessionId && startMessages.some((m) => m.role === "user")
      ? threadWithoutGreeting(startMessages)
      : null;

  // Which server conversation is active for this panel? The one the
  // store already tracks (an explicit Memory-page resume or a live
  // signed-in thread) wins; otherwise the most recent one.
  let targetId = startSessionId;
  if (!targetId) {
    let listRes: Response;
    try {
      listRes = await fetchWithTimeout("/api/pawzly/conversations");
    } catch {
      return; // unreachable — cache stands
    }
    if (!listRes.ok) return; // 401 = guest (cache is the behavior); 5xx = cache stands
    const data = await listRes.json().catch(() => null);
    const conversations = Array.isArray(data?.conversations) ? data.conversations : [];
    targetId = typeof conversations[0]?.id === "string" ? conversations[0].id : null;

    if (!targetId) {
      // Signed in with no saved conversation yet: a guest transcript in
      // the cache becomes their first server conversation, verbatim.
      if (!guestMessages?.length || stale()) return;
      try {
        const res = await fetchWithTimeout("/api/pawzly/conversations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: transcriptPayload(guestMessages),
            context: startContext,
          }),
        });
        if (!res.ok || stale()) return;
        const created = await res.json().catch(() => null);
        if (typeof created?.id !== "string" || stale()) return;
        // The cache thread IS this conversation now — same messages,
        // same context; it just gained its server identity, so future
        // sends continue the record instead of forking a new one.
        openPicksRequested = true;
        setState({ sessionId: created.id });
      } catch {
        // Merge failed — the cache thread stands, unsaved, as it was.
      }
      return;
    }
  }

  const loaded = await loadPawzslyConversation(targetId);
  if (loaded.status !== "ok" || stale()) return; // 404/401/5xx — cache stands
  const conv = loaded.conversation;
  const serverMessages = conv.messages;

  if (guestMessages?.length) {
    // Guest→sign-in merge, append leg: the guest transcript joins the
    // user's active server conversation — unless it is already there
    // (the local thread is the server thread, or a prefix of it).
    if (threadMatchesServer(startMessages, serverMessages)) {
      if (threadWithoutGreeting(startMessages).length <= serverMessages.length && serverMessages.length) {
        applyServerConversation({
          sessionId: conv.id,
          context: conv.context,
          triageSessionId: conv.triage_session_id,
          messages: serverMessages,
        });
      } else {
        openPicksRequested = true;
        setState({ sessionId: conv.id });
      }
      return;
    }
    let appended = false;
    try {
      const res = await fetchWithTimeout(`/api/pawzly/conversations/${conv.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: transcriptPayload(guestMessages),
          context: startContext,
        }),
      });
      appended = res.ok;
    } catch {
      appended = false;
    }
    if (!appended || stale()) return; // merge failed — cache thread stands untouched
    // The record now holds server thread + guest thread, in that order;
    // the store shows exactly that, in the guest's active context.
    const combined: PawzslyResumeMessage[] = [
      ...serverMessages,
      ...guestMessages.map((m) => ({ ...m })),
    ];
    applyServerConversation({
      sessionId: conv.id,
      context: startContext,
      triageSessionId: startTriageSessionId ?? conv.triage_session_id,
      messages: combined,
    });
    return;
  }

  // Plain resume: the server record overrides the first-paint cache —
  // unless the cache already covers it (same thread, possibly plus
  // client-only lines like a context-switch ack or an unsent-feeling
  // failed send, which a resume would silently erase) or the store is
  // tracking a different conversation than the target (an explicit
  // resume the server copy can't speak for).
  if (!serverMessages.length) return;
  if (threadMatchesServer(startMessages, serverMessages)) {
    if (threadWithoutGreeting(startMessages).length < serverMessages.length) {
      applyServerConversation({
        sessionId: conv.id,
        context: conv.context,
        triageSessionId: conv.triage_session_id,
        messages: serverMessages,
      });
    }
    return;
  }
  if (!startSessionId) {
    // Cache holds only the greeting / open picks (no user messages, no
    // session) — the server conversation takes over, picks included in
    // its saved messages.
    applyServerConversation({
      sessionId: conv.id,
      context: conv.context,
      triageSessionId: conv.triage_session_id,
      messages: serverMessages,
    });
  }
}

// Header affordance to the Memory page (saved conversations). A sibling
// of the hamburger menu — it never alters the six context entries.
function PawzslyMemoryLink({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link
      href="/customer/pawzsly"
      onClick={onNavigate}
      aria-label="Pawzsly Memory — your saved conversations"
      title="Saved conversations"
      className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900"
    >
      <ClockCounterClockwise size={18} aria-hidden />
    </Link>
  );
}

export interface PawzslySendOptions {
  activePet?: unknown;
  /** PDP product context — prefixed onto the first outgoing message. */
  product?: PawzslyProductCtx;
  /** The PDP panel's pet/general mode; the API defaults to "pet". */
  mode?: "pet" | "general";
}

async function sendPawzslyMessage(rawText: string, opts: PawzslySendOptions = {}) {
  const msg = rawText.trim();
  if (!msg || state.loading) return;

  const historyAtSend = state.history;
  const isFirstUserMessage = !state.messages.some((m) => m.role === "user");
  setState({ messages: [...state.messages, { role: "user", content: msg }], loading: true });

  try {
    // Product context rides along so answers are about THIS product. Only
    // the outgoing payload is prefixed — the bubble shows what was typed.
    let outgoing = msg;
    if (opts.product && isFirstUserMessage) {
      const p = opts.product;
      outgoing =
        `I'm looking at "${p.name}"${p.brand ? ` by ${p.brand}` : ""}` +
        `${p.priceCents != null ? ` (${formatCents(p.priceCents)})` : ""} on All About Pawz. ${msg}`;
    }

    const body: Record<string, unknown> = {
      message: outgoing,
      history: historyAtSend,
      sessionId: state.sessionId,
      activePet: opts.activePet,
      context: state.context,
      triageSessionId: state.triageSessionId,
    };
    if (opts.mode) body.mode = opts.mode;

    const res = await fetch("/api/pawzly/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json();

    const reply: Message = {
      role: "pawzsly",
      content: data.message || "Sorry, I had trouble with that. Can you try again?",
      urgency: data.urgency,
      products: data.products || [],
      escalate_to_vet: data.escalate_to_vet,
      disposition: typeof data.disposition === "number" ? data.disposition : undefined,
      disposition_pathway: typeof data.disposition_pathway === "string" ? data.disposition_pathway : undefined,
      links: Array.isArray(data.links) ? data.links : undefined,
      actions: Array.isArray(data.actions) ? data.actions : undefined,
    };

    const patch: Partial<PawzslyState> = {
      messages: [...state.messages, reply],
      history: [
        ...historyAtSend.slice(-6),
        { role: "user", content: msg },
        { role: "assistant", content: data.message || "" },
      ],
    };
    if (data.session_id) patch.sessionId = data.session_id;
    if (data.triage_session_id) patch.triageSessionId = data.triage_session_id;
    setState(patch);
  } catch {
    setState({
      messages: [...state.messages, { role: "pawzsly", content: "Something went wrong. Please try again." }],
    });
  }
  setState({ loading: false });
}

// Proactive picks: when a Pawzsly surface opens on a fresh conversation,
// the chat route's open path returns a greeting + real product cards
// immediately — the shopper never has to ask first. One fetch per store
// lifetime, whichever surface opens first; restored conversations
// (messages > 1) are left alone.
function ensureOpenPicks(activePet?: unknown, opts: { mode?: "pet" | "general" } = {}) {
  if (openPicksRequested) return;
  openPicksRequested = true;
  if (state.messages.length > 1) return;
  const contextAtOpen = state.context;
  fetch("/api/pawzly/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ open: true, activePet, context: contextAtOpen, ...(opts.mode ? { mode: opts.mode } : {}) }),
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      const products = (data?.products || []) as Product[];
      if (!products.length) {
        // Non-Shop contexts open on their own greeting instead of picks.
        if (contextAtOpen !== "shop" && data?.message) {
          setState({ messages: [...state.messages, { role: "pawzsly", content: String(data.message) }] });
        }
        return;
      }
      const rec: Message = {
        role: "pawzsly",
        content: String(data?.message || "Here are some picks to get you started:"),
        products,
      };
      setState({ messages: [...state.messages, rec] });
    })
    .catch(() => {});
}

// ---------------------------------------------------------------------------
// Shared building blocks — product cards, message rendering, the thread,
// the composer. Both shells render these; there is no second implementation.
// ---------------------------------------------------------------------------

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
        {/* Stock status: the API-level stock join already returns inStock,
           but the card never showed it — only Sold Out on false. True shows
           "In stock"; unknown (undefined) shows nothing rather than a claim. */}
        {product.inStock === true && (
          <div className="mt-1 text-xs font-medium text-green-700">● In stock</div>
        )}
      </a>
      {product.inStock === false ? (
        <div
          aria-disabled="true"
          className="mt-2 w-full rounded-full bg-neutral-100 py-1.5 text-center text-xs font-semibold text-neutral-500"
        >
          Sold Out
        </div>
      ) : (
        <button
          onClick={handleAdd}
          className={`mt-2 w-full rounded-full py-1.5 text-xs font-semibold transition-colors ${
            added ? "bg-green-600 text-white" : "cursor-pointer bg-white text-brand-teal border border-border hover:border-brand-teal/60 hover:bg-brand-teal/5"
          }`}
        >
          {added ? "✓ Added to Bag" : "Add to Bag"}
        </button>
      )}
    </div>
  );
}

function RecCard({ item }: { item: MiniRec }) {
  // NO STARS — user hates star ratings in chat. Do not add Star icons, rating
  // displays, or review counts to this component. Ever.
  const s = useCart();
  const [added, setAdded] = useState(false);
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
      {item.inStock === false ? (
        <span
          aria-disabled="true"
          className="flex h-9 shrink-0 items-center rounded-full bg-neutral-100 px-3.5 text-[12px] font-bold text-neutral-500"
        >
          Sold Out
        </span>
      ) : (
        <button
          type="button"
          onClick={() => {
            s.add({
              productId: item.id,
              name: item.name,
              price: item.priceCents != null ? formatCents(item.priceCents) : "",
              image: item.image,
              category: item.brand,
            });
            setAdded(true);
          }}
          disabled={added}
          className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-bold transition-colors ${
            added ? "bg-neutral-100 text-neutral-500" : "cursor-pointer bg-white text-brand-teal border border-border hover:border-brand-teal/60 hover:bg-brand-teal/5"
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
      )}
    </div>
  );
}

// The post-triage action (§10.1 emergency protocol). The render trigger
// stays the triage pipeline's own escalation signal (escalate_to_vet —
// unchanged); WHICH action renders is the server's disposition when the
// response carries one (architecture document §2, resolved in
// lib/telemedicine/triage-disposition.ts from the verdict + species +
// the caller's coverage in clinical.state_vcpr_rules): Disposition 3
// offers only the in-person emergency route and never "Book a Dr";
// Disposition 2 offers "Book a Dr"; Disposition 1 with a local pathway
// (a vet was needed but telemedicine cannot be offered — outside the
// covered states, or an uncovered species) offers the local route, the
// vet directory, instead of a booking the §19 gate would refuse. When
// no disposition was resolved, the action falls back to
// triageActionFor, the pure function of the message's urgency, exactly
// as before. The booking action carries the conversation's tele-triage
// session id so the consult filed from it links back to this intake
// (§2.1 handoff — the symptoms pass to the vet on the consult record).
function TriageOutcomeAction({ m }: { m: Message }) {
  const { triageSessionId } = usePawzsly();
  const action =
    actionForDisposition(m.disposition, m.disposition_pathway) ??
    triageActionFor(m.urgency);
  const href =
    action.kind === "book" && triageSessionId
      ? `${action.href}?triage=${encodeURIComponent(triageSessionId)}`
      : action.href;
  return (
    <div>
      <a
        href={href}
        className={
          action.kind === "emergency"
            ? "mt-2 inline-block bg-red-600 text-white text-xs font-semibold px-3 py-1.5 rounded-full hover:bg-red-700"
            : "mt-2 inline-block bg-white text-brand-teal border border-border text-xs font-semibold px-3 py-1.5 rounded-full hover:border-brand-teal/60 hover:bg-brand-teal/5"
        }
      >
        {action.kind === "emergency" ? "🚨 " : "🩺 "}
        {action.label}
      </a>
      {/* The §9 handoff's second door: a consented vet lead on the
          designed vet_leads path, linked to this triage session.
          Book-tier escalations only — at EMERGENCY the only route is
          in-person (the lead form itself is "not for emergencies"). */}
      {action.kind === "book" && triageSessionId && (
        <TriageLeadForm triageSessionId={triageSessionId} />
      )}
    </div>
  );
}

// Consent-gated vet-lead capture under a triage outcome. The lead is
// created by POST /api/pawzly/triage-lead against the visitor's own
// triage session; consent is the same hard gate as every vet_leads
// writer, and it is recorded as data on the lead.
function TriageLeadForm({ triageSessionId }: { triageSessionId: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/pawzly/triage-lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          triageSessionId,
          consent,
          ownerName: name,
          ownerEmail: email,
          ownerPhone: phone,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "Could not submit right now.");
      setDone(true);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Could not submit right now.");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <p className="mt-2 text-xs font-medium text-green-800">
        Request sent — a partner veterinarian will reach out using the details
        you gave. If your pet gets worse, go to an emergency vet.
      </p>
    );
  }
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-2 ml-2 inline-block rounded-full border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-800 transition-colors hover:border-black"
      >
        Or have a partner vet contact me
      </button>
    );
  }
  const inputCls =
    "w-full rounded-lg border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-neutral-900 focus:border-black focus:outline-none";
  return (
    <form onSubmit={submit} className="mt-3 space-y-2 rounded-xl bg-white p-3">
      <p className="text-xs font-semibold text-neutral-800">
        Have a partner vet contact you about this
      </p>
      <input
        className={inputCls}
        placeholder="Your name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        autoComplete="name"
      />
      <input
        className={inputCls}
        placeholder="Email"
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        autoComplete="email"
      />
      <input
        className={inputCls}
        placeholder="Phone (optional if you gave an email)"
        type="tel"
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        autoComplete="tel"
      />
      <label className="flex items-start gap-2 text-[11px] leading-snug text-neutral-600">
        <input
          type="checkbox"
          className="mt-0.5"
          checked={consent}
          onChange={(e) => setConsent(e.target.checked)}
        />
        I agree to be contacted by a licensed partner veterinarian about this
        request. This is not for emergencies.
      </label>
      {err && (
        <p className="text-xs text-red-700" role="alert">
          {err}
        </p>
      )}
      <button
        type="submit"
        disabled={busy || !consent}
        className="rounded-full border border-border bg-white px-3 py-1.5 text-xs font-semibold text-brand-teal transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-50"
      >
        {busy ? "Sending…" : "Send request"}
      </button>
    </form>
  );
}

/** I-6 additive action: Pawzsly's add_to_bag tool result. Executes through
 *  the SAME cart path as ProductCardWithAdd's button (useCart().add with
 *  the message's own product card) — no second cart implementation. */
function AddToBagAction({ action, product }: { action: { productId: string; label: string }; product?: Product }) {
  const cart = useCart();
  const [added, setAdded] = useState(false);
  if (!product) return null;
  return (
    <button
      type="button"
      onClick={() => {
        cart.add({
          id: product.id,
          name: product.name,
          priceCents: product.price || 0,
          image: product.image || "",
          slug: product.slug,
        } as any);
        setAdded(true);
        setTimeout(() => setAdded(false), 2000);
      }}
      className={`cursor-pointer rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
        added ? "bg-green-600 text-white" : "bg-white text-brand-teal border border-border hover:border-brand-teal/60 hover:bg-brand-teal/5"
      }`}
    >
      {added ? "✓ Added to Bag" : action.label}
    </button>
  );
}

function MessageBubble({ m }: { m: Message }) {
  return (
    <div className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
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

        {/* Post-triage action — WHICH action renders is the §10.1
            crisis gate's call (TriageOutcomeAction), never a fixed
            booking button: at high urgency a booking offer can send a
            pet in crisis to a video visit when it needs an ER table. */}
        {m.escalate_to_vet && <TriageOutcomeAction m={m} />}

        {/* Product recommendations */}
        {m.products && m.products.length > 0 && (
          <div className="mt-2 space-y-2">
            <div className="text-xs font-semibold text-gray-500">Recommended for you:</div>
            {m.products.map((p) => (
              <ProductCardWithAdd key={p.id} product={p} />
            ))}
          </div>
        )}

        {/* Context links (booking flow, Pawzsly U articles, account pages) */}
        {m.links && m.links.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {m.links.map((l) => (
              <a
                key={l.href + l.label}
                href={l.href}
                className="inline-block rounded-full border border-border bg-white px-3 py-1.5 text-xs font-semibold text-brand-teal transition-colors hover:border-brand-teal/60 hover:bg-brand-teal/5"
              >
                {l.label}
              </a>
            ))}
          </div>
        )}

        {/* Context actions (e.g. telemedicine offering tele-triage) */}
        {m.actions && m.actions.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {m.actions.map((a) =>
              a.type === "add_to_bag" ? (
                <AddToBagAction
                  key={a.label}
                  action={a}
                  product={m.products?.find((p) => p.id === a.productId)}
                />
              ) : (
              <button
                key={a.label}
                type="button"
                onClick={() => a.type === "context" && switchPawzslyContext(a.context)}
                className="cursor-pointer rounded-full border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-800 transition-colors hover:border-black"
              >
                {a.label}
              </button>
              )
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// The message thread. `freshExtras` renders under the thread while the
// conversation is still just the greeting (each shell's starter content:
// context chips in the drawer, product chips + recommendations on the PDP).
// `active` is the owning drawer's open state: the drawers stay mounted for
// the slide animation, so while closed the thread must not scroll (it
// would drag the page); when the drawer opens it lands on the latest
// message, as the old mount-on-open shells did.
function PawzslyThread({
  messages,
  loading,
  freshExtras,
  active = true,
}: {
  messages: Message[];
  loading: boolean;
  freshExtras?: React.ReactNode;
  active?: boolean;
}) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!active) return;
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, active]);

  return (
    <div className="flex-1 overflow-y-auto p-5 space-y-3">
      {messages.map((m, i) => (
        <MessageBubble key={i} m={m} />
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
      {messages.length <= 1 && !loading && freshExtras}
      <div ref={bottomRef} />
    </div>
  );
}

function PawzslyComposer({
  onSend,
  loading,
  placeholder,
  ariaLabel,
  maxLength,
}: {
  onSend: (text: string) => void;
  loading: boolean;
  placeholder: string;
  ariaLabel?: string;
  maxLength?: number;
}) {
  const [input, setInput] = useState("");

  const submit = () => {
    const text = input.trim();
    if (!text || loading) return;
    setInput("");
    onSend(text);
  };

  return (
    <div className="border-t border-neutral-200 p-4 bg-white">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="flex items-center gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={placeholder}
            aria-label={ariaLabel}
            maxLength={maxLength}
            className="h-12 flex-1 rounded-full border border-neutral-300 bg-white px-4 text-[14px] text-neutral-900 placeholder:text-neutral-400 focus:border-black focus:outline-none"
            disabled={loading}
          />
          <button
            type="submit"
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
      </form>
      <p className="mt-2 text-center text-[11px] text-neutral-400">
        Pawzsly helps with care questions — not a vet. Urgent issue? Call your vet.
      </p>
    </div>
  );
}

function ContextPill({ context }: { context: PawzslyContext }) {
  return (
    <span className="mt-2 inline-block rounded-full bg-neutral-100 px-2.5 py-0.5 text-[11px] font-semibold text-neutral-700">
      {PAWZSLY_CONTEXT_META[context].label} mode
    </span>
  );
}

// AI tele-triage disclosure — visible the whole time Tele-triage context
// is active (disclosure tag: pawzsly-ai-tele-triage).
function TriageDisclosure() {
  return (
    <div
      data-disclosure="pawzsly-ai-tele-triage"
      className="border-b border-amber-200 bg-amber-50 px-5 py-2.5 text-[11.5px] leading-relaxed text-amber-900"
    >
      {TELE_TRIAGE_DISCLOSURE}
    </div>
  );
}

function SuggestionChips({
  suggestions,
  onPick,
}: {
  suggestions: string[];
  onPick: (q: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {suggestions.map((q) => (
        <button
          key={q}
          type="button"
          onClick={() => onPick(q)}
          className="cursor-pointer rounded-full border border-neutral-300 bg-white px-3.5 py-2 text-[12.5px] font-semibold text-neutral-800 transition-colors hover:border-black"
        >
          {q}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shell 1 — the site-wide drawer (root layout mount).
// ---------------------------------------------------------------------------

export default function PawzslyChat() {
  const pathname = usePathname() || "/";
  const pawzsly = usePawzsly();
  const { activePet } = usePetProfile();
  const { drawerOpen: open, hydrated, messages, loading, context } = pawzsly;

  // Any page can open the side card (home banner, PDP links, the portal
  // shells' top-bar Pawzsly entry, etc.). A dispatcher may hand the drawer
  // a context via the event detail — the shell that owns the surface picks
  // the context its surface runs in (the admin OS passes Manage) — applied
  // through the same context switch the drawer's own menu uses. A plain
  // "pawzsly:open" with no detail just opens in the current context.
  useEffect(() => {
    const openCard = (e: Event) => {
      const context = (e as CustomEvent).detail?.context;
      if (isPawzslyContext(context)) switchPawzslyContext(context);
      setDrawerOpen(true);
    };
    window.addEventListener("pawzsly:open", openCard);
    return () => window.removeEventListener("pawzsly:open", openCard);
  }, []);

  useEffect(() => {
    if (!open || !hydrated) return;
    // Server record first (signed-in resume / guest merge), then open
    // picks — which stand down on their own if a conversation resumed.
    void syncPawzslyFromServer().then(() => ensureOpenPicks(activePet));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, hydrated]);

  const hidden = HIDDEN_PREFIXES.some((p) => pathname.startsWith(p));
  // Portal shells (admin / employee / seller): no floating tab — the
  // shell's top bar carries the Pawzsly entry instead (owner ruling
  // 2026-10-15) — but the drawer itself renders there, so the top-bar
  // entry opens the same ONE conversation in those shells too.
  const tabHidden = TAB_HIDDEN_PREFIXES.some((p) => pathname.startsWith(p));

  // The page makes room for the drawer — but not on surfaces where the
  // drawer itself is hidden (the PDP runs its own drawer shell).
  usePawzslyDrawerPush(open && !hidden, "left");
  usePawzslyDrawerEscape(open && !hidden, () => setDrawerOpen(false));

  if (hidden) return null;

  return (
    <>
      {/* Collapsed: slim drawer handle on the LEFT edge — the drawer slides
          in from the left (the owner's design), so the handle lives on that
          edge. Brand orange, no gold/tan. id="pawzsly-tab" lets the aapawz
          landing + market surfaces hide the handle (their hamburger drawer
          replaces the tab there — owner ruling 2026-10-20); every other
          page keeps it. Portal shells never show it (tabHidden above). */}
      {!open && !tabHidden && (
        <button
          type="button"
          id="pawzsly-tab"
          onClick={() => setDrawerOpen(true)}
          className="fixed left-0 top-1/2 z-50 flex -translate-y-1/2 cursor-pointer items-center gap-1.5 rounded-r-xl py-3.5 pl-2.5 pr-2 text-white shadow-lg transition-transform hover:translate-x-[4px]"
          style={{ backgroundColor: ORANGE }}
          aria-label="Open Pawzsly chat"
        >
          <Sparkle size={18} weight="fill" aria-hidden />
          <span className="text-[12px] font-bold tracking-[0.08em] [writing-mode:vertical-lr]">Ask Pawzsly</span>
        </button>
      )}

      {/* Open: the drawer. Slides in from the LEFT — the owner's design
          (.drawer{inset:0 auto 0 0; width:min(470px,100%);
          box-shadow:20px 0 60px #0002}) — while the page content shifts
          right to make room (push class above). Non-modal, no backdrop: the
          page stays visible and usable beside it. On phones it is
          full-width and overlays; there is nothing to shift. */}
      <div
        role="dialog"
        aria-modal="false"
        aria-label="Pawzsly AI chat"
        aria-hidden={!open}
        inert={!open}
        style={drawerSlideStyle(open, "left")}
        className="fixed inset-y-0 left-0 z-50 flex w-full flex-col border-r border-neutral-200 bg-white shadow-2xl md:w-[470px]"
      >
        {/* Header */}
        <div className="flex items-start gap-2 border-b border-neutral-200 p-5">
          <PawzslyContextMenu context={context} onSelect={switchPawzslyContext} />
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[13px] font-bold" style={{ color: RED }}>
              <Sparkle size={15} weight="fill" aria-hidden /> Pawzsly AI
            </p>
            <p className="mt-1 text-[12.5px] text-neutral-500">
              Pet care help, powered by AI
            </p>
            <ContextPill context={context} />
          </div>
          <span className="ml-auto -mr-2 flex items-start gap-1">
            <PawzslyMemoryLink onNavigate={() => setDrawerOpen(false)} />
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close Pawzsly chat"
              className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-neutral-100"
            >
              <X size={18} />
            </button>
          </span>
        </div>

        {context === "triage" && <TriageDisclosure />}

        {/* The design's drawer tab row (repo: .tabs/.tab — mono uppercase,
            hairline bottom, active = teal + orange underline), now carrying
            the owner's four entries: Ask Pawzsly (this chat), Book care (the
            REAL booking route), Start triage (the real triage context), and
            Shop — the working marketplace entry the owner requested
            (2026-10-20: "Add a working Shop entry to the existing Pawzsly AI
            drawer, linking to the marketplace"). */}
        <div
          role="tablist"
          aria-label="Pawzsly drawer entries"
          className="grid grid-cols-4 border-b border-neutral-200 bg-white"
          style={{ padding: "0 18px" }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={context === "shop"}
            onClick={() => switchPawzslyContext("shop")}
            className="cursor-pointer border-0 border-b-2 border-transparent bg-transparent px-1 py-3.5 font-mono text-[9px] uppercase tracking-[0.05em] transition-colors"
            style={{
              color: context === "shop" ? "#126e68" : "#6c726b",
              borderBottomColor: context === "shop" ? "#f05a24" : "transparent",
            }}
          >
            Ask Pawzsly
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={context === "book"}
            onClick={() => switchPawzslyContext("book")}
            className="cursor-pointer border-0 border-b-2 border-transparent bg-transparent px-1 py-3.5 font-mono text-[9px] uppercase tracking-[0.05em] transition-colors"
            style={{
              color: context === "book" ? "#126e68" : "#6c726b",
              borderBottomColor: context === "book" ? "#f05a24" : "transparent",
            }}
          >
            Book care
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={context === "triage"}
            onClick={() => switchPawzslyContext("triage")}
            className="cursor-pointer border-0 border-b-2 border-transparent bg-transparent px-1 py-3.5 font-mono text-[9px] uppercase tracking-[0.05em] transition-colors"
            style={{
              color: context === "triage" ? "#126e68" : "#6c726b",
              borderBottomColor: context === "triage" ? "#f05a24" : "transparent",
            }}
          >
            Start triage
          </button>
          <Link
            role="tab"
            aria-selected={false}
            href="/shop"
            onClick={() => setDrawerOpen(false)}
            className="flex items-center justify-center border-b-2 border-transparent px-1 py-3.5 font-mono text-[9px] uppercase tracking-[0.05em] text-[#6c726b] transition-colors hover:text-[#126e68]"
          >
            Shop ↗
          </Link>
        </div>

        <PawzslyThread
          messages={messages}
          loading={loading}
          active={open}
          freshExtras={
            <SuggestionChips
              suggestions={PAWZSLY_CONTEXT_META[context].suggestions}
              onPick={(q) => sendPawzslyMessage(q, { activePet })}
            />
          }
        />

        <PawzslyComposer
          loading={loading}
          placeholder="Ask Pawzsly…"
          onSend={(text) => sendPawzslyMessage(text, { activePet })}
        />
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Shell 2 — the product-page drawer. Same store, same thread, same
// composer; only the slot furniture is PDP-specific (its own triggers, the
// product header, the pet/general mode switch, and — while the
// conversation is fresh — product suggestion chips and "Goes well with"
// recommendations). Same drawer mechanics as Shell 1: on desktop the page
// shifts left to make room; on phones the drawer overlays full-width.
// ---------------------------------------------------------------------------

const PDP_SUGGESTIONS = [
  "Is this good for senior dogs?",
  "How does this compare to similar products?",
  "What size should I get?",
];

export function PawzslyPanel({
  product,
  recommendations,
}: {
  product: PawzslyProductCtx;
  recommendations: MiniRec[];
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"pet" | "general">("pet");
  const pawzsly = usePawzsly();
  const { activePet } = usePetProfile();
  const { hydrated, messages, loading, context } = pawzsly;

  const sendOpts: PawzslySendOptions = { activePet, product, mode };

  useEffect(() => {
    if (!open || !hydrated) return;
    // Same server sync as the site-wide shell — one store, one record.
    void syncPawzslyFromServer().then(() => ensureOpenPicks(activePet, { mode }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, hydrated]);

  // No body scroll lock anymore: the drawer is non-modal and the page
  // stays live beside it — it makes room via the push class instead.
  // Shell 2 keeps the RIGHT edge (its handle lives on the right edge of
  // the PDP); only the site-wide shell follows the owner's left design.
  usePawzslyDrawerPush(open, "right");
  usePawzslyDrawerEscape(open, () => setOpen(false));

  const freshExtras = (
    <div className="space-y-4">
      <SuggestionChips suggestions={PDP_SUGGESTIONS} onPick={(q) => sendPawzslyMessage(q, sendOpts)} />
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
  );

  return (
    <>
      {/* Drawer handle — desktop: slim edge tab on the right edge */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Ask Pawzsly about this product"
        className="fixed right-0 top-1/2 z-40 hidden -translate-y-1/2 cursor-pointer items-center gap-1.5 rounded-l-xl py-3.5 pl-2 pr-2.5 text-white shadow-lg transition-transform hover:translate-x-[-4px] md:flex"
        style={{ backgroundColor: ORANGE }}
      >
        <Sparkle size={18} weight="fill" aria-hidden />
        <span className="text-[12px] font-bold tracking-[0.08em] [writing-mode:vertical-lr]">Ask Pawzsly</span>
      </button>

      {/* Drawer handle — mobile: floating circular button */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Ask Pawzsly about this product"
        className="fixed bottom-6 right-6 z-40 flex h-14 w-14 cursor-pointer items-center justify-center rounded-full text-white shadow-xl md:hidden"
        style={{ backgroundColor: ORANGE }}
      >
        <Sparkle size={24} weight="fill" aria-hidden />
      </button>

      {/* The drawer — same slide + push mechanics as the site-wide shell,
          but on the RIGHT edge (this shell's handles are right-edge /
          floating on the PDP). No backdrop, no scroll lock: on desktop the
          page shifts left to make room; on phones the drawer is full-width. */}
      <div
        role="dialog"
        aria-modal="false"
        aria-label="Ask Pawzsly about this product"
        aria-hidden={!open}
        inert={!open}
        style={drawerSlideStyle(open, "right")}
        className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-neutral-200 bg-white shadow-2xl md:w-[400px]"
      >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 border-b border-neutral-200 p-5">
              <div className="flex min-w-0 items-start gap-2">
                <PawzslyContextMenu context={context} onSelect={switchPawzslyContext} />
                <div className="min-w-0">
                <p className="flex items-center gap-1.5 text-[13px] font-bold" style={{ color: RED }}>
                  <Sparkle size={15} weight="fill" aria-hidden /> Pawzsly AI
                </p>
                <p className="mt-1 line-clamp-2 text-[12.5px] text-neutral-500">
                  Asking about <span className="font-semibold text-neutral-900">{product.name}</span>
                </p>
                <ContextPill context={context} />
                {/* Mode switcher */}
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-[11px] text-neutral-500">Shopping for:</span>
                  <div className="flex rounded-full bg-neutral-100 p-0.5">
                    <button
                      type="button"
                      onClick={() => setMode("pet")}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        mode === "pet" ? "bg-brand-teal/10 text-brand-teal" : "text-neutral-600"
                      }`}
                    >
                      My pet
                    </button>
                    <button
                      type="button"
                      onClick={() => setMode("general")}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        mode === "general" ? "bg-brand-teal/10 text-brand-teal" : "text-neutral-600"
                      }`}
                    >
                      Someone else
                    </button>
                  </div>
                </div>
                </div>
              </div>
              <div className="flex shrink-0 items-start gap-1">
                <PawzslyMemoryLink onNavigate={() => setOpen(false)} />
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close Pawzsly drawer"
                  className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full hover:bg-neutral-100"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {context === "triage" && <TriageDisclosure />}

            <PawzslyThread messages={messages} loading={loading} active={open} freshExtras={freshExtras} />

            <PawzslyComposer
              loading={loading}
              placeholder="Ask about this product…"
              ariaLabel="Ask Pawzsly about this product"
              maxLength={500}
              onSend={(text) => sendPawzslyMessage(text, sendOpts)}
            />
      </div>
    </>
  );
}
