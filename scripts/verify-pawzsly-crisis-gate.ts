// verify-pawzsly-crisis-gate.ts — proof for the §10.1 emergency protocol
// gate (Sunny, 2026-10-14): the urgency score decides the post-triage
// button. High urgency (the triage pipeline's top tier, EMERGENCY) offers
// ONLY "Find emergency vet near you" — the in-person route — and "Book a
// Dr" is ABSENT; every lower tier offers "Book a Dr".
//
// The tiers exercised are the pipeline's real vocabulary: the values the
// triage-chat pipeline returns to /api/pawzly/chat and writes to
// triage_sessions.ai_urgency (verified live: INFO · ROUTINE · URGENT ·
// EMERGENCY — those four values cover all 32 rows on file).
//
// Run: bun run scripts/verify-pawzsly-crisis-gate.ts
// Exits non-zero if any expectation fails.

import {
  TELE_TRIAGE_DISCLOSURE,
  triageActionFor,
} from "../src/lib/pawzsly/context";

let failures = 0;
function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name} — ${detail}`);
  if (!ok) failures++;
}

// --- The gate, tier by tier ---------------------------------------------
const tiers = ["INFO", "ROUTINE", "URGENT", "EMERGENCY"] as const;
for (const tier of tiers) {
  const a = triageActionFor(tier);
  console.log(`  urgency=${tier} → kind=${a.kind} label="${a.label}" href=${a.href}`);
  if (tier === "EMERGENCY") {
    check(
      "EMERGENCY routes in person",
      a.kind === "emergency" &&
        a.label === "Find emergency vet near you" &&
        a.href === "/customer/health/telemedicine/directory?intent=emergency",
      `kind=${a.kind}, href=${a.href}`,
    );
    check(
      "EMERGENCY never offers Book a Dr",
      a.label !== "Book a Dr" && !a.href.startsWith("/customer/health/telemedicine/book"),
      `label="${a.label}", href=${a.href}`,
    );
  } else {
    check(
      `${tier} offers Book a Dr`,
      a.kind === "book" &&
        a.label === "Book a Dr" &&
        a.href === "/customer/health/telemedicine/book",
      `kind=${a.kind}, href=${a.href}`,
    );
    check(
      `${tier} does not route to emergency`,
      a.kind !== "emergency",
      `kind=${a.kind}`,
    );
  }
}

// --- Normalization + unknowns: only the pipeline's top tier diverts -----
check(
  "lowercase 'emergency' still diverts",
  triageActionFor("emergency").kind === "emergency",
  `kind=${triageActionFor("emergency").kind}`,
);
check(
  "padded ' Emergency ' still diverts",
  triageActionFor(" Emergency ").kind === "emergency",
  `kind=${triageActionFor(" Emergency ").kind}`,
);
for (const u of [null, undefined, "", "UNKNOWN", "info"] as const) {
  const a = triageActionFor(u as string | null | undefined);
  check(
    `urgency=${JSON.stringify(u)} falls to Book a Dr`,
    a.kind === "book" && a.label === "Book a Dr",
    `kind=${a.kind}`,
  );
}

// --- The §9.5 disclosure carries Sunny's handoff framing -----------------
check(
  "disclosure: symptoms pass to the veterinarian at intake",
  TELE_TRIAGE_DISCLOSURE.includes("passes them to the veterinarian at intake"),
  "phrase present",
);
check(
  "disclosure: triage hands off, doesn't diagnose",
  TELE_TRIAGE_DISCLOSURE.includes("triage hands off, it doesn't diagnose"),
  "phrase present",
);
check(
  "disclosure: the veterinarian makes the clinical call",
  TELE_TRIAGE_DISCLOSURE.includes("makes the clinical call"),
  "phrase present",
);
check(
  "disclosure: keeps the emergency redirect",
  TELE_TRIAGE_DISCLOSURE.includes("get to an emergency vet now"),
  "phrase present",
);

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
