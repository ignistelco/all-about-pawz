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
    ack: "Telemedicine mode — consults can be requested from your pet's health portal; our first veterinarians are still joining, so requests are scheduled as a vet becomes available. I can also run tele-triage, or point you to booking a visit.",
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

/** The honest telemedicine answer — consults CAN be requested today
 *  (the §19 hub, intake, and booking are live), but the veterinarian
 *  roster is still empty, so this context never promises a staffed,
 *  live visit yet. */
export const TELEMEDICINE_STATUS =
  "Telemedicine is open in your pet's health portal — you can run tele-triage and request a video consult with a vet there. One honest caveat: our first veterinarians are still joining, so consult requests are taken now and scheduled as soon as a vet is available — I can't promise a live visit today. If this is an emergency, call an emergency vet right away.";

/** AI tele-triage disclosure (§9.5). The original feature tree tags this
 *  disclosure "pawzsly-ai-tele-triage" (ai_disclosures); no ai_disclosures
 *  table exists in the live database, so this is interface copy, shown
 *  whenever the Tele-triage context is active. The wording is Sunny's
 *  handoff framing (2026-10-14): triage hands off, it doesn't diagnose —
 *  Pawzsly collects the symptoms and passes them to the veterinarian at
 *  intake (§2.1), and the veterinarian makes the clinical call. */
export const TELE_TRIAGE_DISCLOSURE =
  "AI tele-triage: Pawzsly collects your pet's symptoms and passes them to the veterinarian at intake — triage hands off, it doesn't diagnose. The veterinarian reviews what you shared and makes the clinical call. If your pet is struggling to breathe, has collapsed, is seizing, or may have eaten something poisonous, get to an emergency vet now.";

// ---------------------------------------------------------------------------
// §10.1 emergency protocol — crisis routing (Sunny, 2026-10-14): "Let the
// urgency score decide the button." The triage pipeline's urgency tiers —
// the values it returns to the chat and writes to triage_sessions
// .ai_urgency: INFO · ROUTINE · URGENT · EMERGENCY — decide the action a
// triage outcome offers. EMERGENCY is the pipeline's top tier, the one
// the chat route itself singles out (forced vet escalation, no product
// picks, the triage reply kept verbatim): at that tier the ONLY action
// is the in-person route — "Find emergency vet near you", the §19 vet
// directory in emergency mode, where distance matters — because a pet in
// crisis needs to be on a table at an ER clinic, not on a video visit.
// "Book a Dr" is never offered at EMERGENCY. Every lower tier offers
// "Book a Dr" (the §19 telemedicine book/request surface). The gate is a
// pure function of the urgency value — harness-provable tier by tier —
// and the one chat renderer uses it for every triage outcome, so no
// surface makes a second routing decision.
// ---------------------------------------------------------------------------

export type TriageAction =
  | { kind: "emergency"; label: string; href: string }
  | { kind: "book"; label: string; href: string }
  | { kind: "local"; label: string; href: string };

/** The §19 vet directory in emergency mode: emergency / 24hr practices
 *  first, nearest first when the visitor's location is available. */
export const EMERGENCY_VET_HREF =
  "/customer/health/telemedicine/directory?intent=emergency";

/** The §19 book/request surface — "Book a doctor. Or request a doc." */
export const BOOK_DOCTOR_HREF = "/customer/health/telemedicine/book";

export function triageActionFor(urgency: string | null | undefined): TriageAction {
  const tier = String(urgency ?? "").trim().toUpperCase();
  if (tier === "EMERGENCY") {
    return {
      kind: "emergency",
      label: "Find emergency vet near you",
      href: EMERGENCY_VET_HREF,
    };
  }
  return { kind: "book", label: "Book a Dr", href: BOOK_DOCTOR_HREF };
}

/** The §19 vet directory (all practices, not the emergency-mode view). */
export const DIRECTORY_HREF = "/customer/health/telemedicine/directory";

// ---------------------------------------------------------------------------
// Disposition actions — the routing decision the SERVER made under the
// architecture document's disposition model (§2; resolved in
// lib/telemedicine/triage-disposition.ts from the verdict + species +
// the caller's coverage in clinical.state_vcpr_rules). When a triage
// response carries a disposition, it — not the raw tier — picks the
// action:
//   3 → the in-person route only (as EMERGENCY above);
//   2 → "Book a Dr" (telemedicine is offered for this user);
//   1 with a local pathway (the concern needed a vet but telemedicine
//     cannot be offered — outside the covered states, or a species the
//     platform's vets don't treat) → the local route: the vet directory,
//     the document's "local clinic list". "Book a Dr" is NOT offered —
//     it would promise a visit the booking gate would refuse.
// A null disposition (resolution unavailable, or a thread saved before
// dispositions shipped) returns null and the caller keeps the tier
// action above — no surface invents a second decision.
// ---------------------------------------------------------------------------

export function actionForDisposition(
  disposition: number | null | undefined,
  pathway: string | null | undefined,
): TriageAction | null {
  if (disposition === 3) {
    return {
      kind: "emergency",
      label: "Find emergency vet near you",
      href: EMERGENCY_VET_HREF,
    };
  }
  if (disposition === 2) {
    return { kind: "book", label: "Book a Dr", href: BOOK_DOCTOR_HREF };
  }
  if (
    disposition === 1 &&
    (pathway === "local_clinic_list" ||
      pathway === "find_species_vet" ||
      pathway === "wildlife_rehabilitator" ||
      pathway === "local_emergency_handoff")
  ) {
    return { kind: "local", label: "Find a vet near you", href: DIRECTORY_HREF };
  }
  return null;
}
