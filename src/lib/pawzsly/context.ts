// ---------------------------------------------------------------------------
// Pawzsly operating contexts — set by the hamburger menu in the Pawzsly chat
// header (Sunny, 2026-10-14: "1. Shop. 2. Book. 3. Tele-triage.
// 4. Telemedicine. 5. Learn. 6. Manage — that way, Pawzsly knows its
// context."). The client sends the active context with every chat request
// and /api/pawzly/chat scopes its behavior per context. Default = Shop,
// which is the chat's original behavior, unchanged.
// ---------------------------------------------------------------------------

export const PAWZSLY_CONTEXTS = ["shop", "book", "triage", "telemedicine", "learn", "manage"] as const;

export type PawzslyContext = (typeof PAWZSLY_CONTEXTS)[number];

export function isPawzslyContext(v: unknown): v is PawzslyContext {
  return typeof v === "string" && (PAWZSLY_CONTEXTS as readonly string[]).includes(v);
}

export interface PawzslyContextMeta {
  id: PawzslyContext;
  label: string;
  /** One short in-character line Pawzsly drops in-thread when this context is picked. */
  ack: string;
  /** Greeting the API returns when the chat opens directly in this context. */
  greeting: string;
  /** Starter chips for this context. */
  suggestions: string[];
}

export const PAWZSLY_CONTEXT_META: Record<PawzslyContext, PawzslyContextMeta> = {
  shop: {
    id: "shop",
    label: "Shop",
    ack: "Shop mode — tell me what you're looking for and I'll pull real picks from the shelves.",
    greeting: "Hey! I'm Pawzsly. How can I help your pet today? Describe any symptoms or ask me about products.",
    suggestions: [
      "What should my dog eat?",
      "Best treats for training?",
      "My cat keeps scratching the couch",
    ],
  },
  book: {
    id: "book",
    label: "Book",
    ack: "Book mode — I can walk you through our services and get you to the right appointment.",
    greeting:
      "Book mode — want the rundown on a service, or are you ready to grab a slot? I can point you to the right appointment.",
    suggestions: [
      "What services do you offer?",
      "How much is a full groom?",
      "How do I book an appointment?",
    ],
  },
  triage: {
    id: "triage",
    label: "Tele-triage",
    ack: "Tele-triage mode — describe what's going on with your pet and I'll help you judge how urgent it is.",
    greeting:
      "Tele-triage mode — tell me what you're seeing: what's happening, when it started, and anything that's changed.",
    suggestions: [
      "My dog is limping",
      "My cat stopped eating",
      "My dog ate something he shouldn't",
    ],
  },
  telemedicine: {
    id: "telemedicine",
    label: "Telemedicine",
    ack: "Telemedicine mode — one honest note up front: live video consults with a vet aren't available yet. I can run tele-triage instead, or point you to booking a visit.",
    greeting:
      "Telemedicine mode — live video consults with a vet aren't available yet. I can run tele-triage to help you judge urgency, or point you to booking a visit.",
    suggestions: ["Start tele-triage instead", "How do I book a visit?"],
  },
  learn: {
    id: "learn",
    label: "Learn",
    ack: "Learn mode — ask me a pet-care question and I'll answer from the Pawzsly U library.",
    greeting: "Learn mode — what would you like to learn about? I'll pull from the Pawzsly U library.",
    suggestions: [
      "How often should I bathe my dog?",
      "What's the best way to trim cat nails?",
      "What should I feed a new puppy?",
    ],
  },
  manage: {
    id: "manage",
    label: "Manage",
    ack: "Manage mode — I can look up your orders, bookings, and pets on file.",
    greeting: "Manage mode — ask about your latest order, your next appointment, or your pets on file.",
    suggestions: [
      "Where's my latest order?",
      "When is my next appointment?",
      "What pets do I have on file?",
    ],
  },
};

/** The honest telemedicine answer — the B.13 consult product is not built,
 *  so this context never invents a consult capability. */
export const TELEMEDICINE_NOT_AVAILABLE =
  "Telemedicine consults aren't available yet — we haven't opened live video visits with a vet. What I can do right now: run tele-triage to help you judge how urgent things are, or point you to booking a visit with us. If this is an emergency, call an emergency vet right away.";

/** AI tele-triage disclosure. The original feature tree tags this disclosure
 *  "pawzsly-ai-tele-triage" (ai_disclosures); no ai_disclosures table exists
 *  in the live database, so this is interface copy, shown whenever the
 *  Tele-triage context is active. */
export const TELE_TRIAGE_DISCLOSURE =
  "AI tele-triage: Pawzsly's AI helps gather symptoms and judge urgency. It is not a veterinarian and does not diagnose. If your pet is struggling to breathe, has collapsed, is seizing, or may have eaten something poisonous, call an emergency vet now.";
