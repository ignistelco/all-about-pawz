import "server-only"
import type pg from "pg"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import {
  buildClassifierMessages,
  maxTier,
  parseClassifierJson,
  rulesReply,
  scoreKbDocs,
  screenSymptoms,
  tierRank,
  type KbDoc,
  type TriageTier,
} from "@/lib/telemedicine/triage-rules"

// ============================================================================
// telemedicine/triage-engine.ts — the in-repo tele-triage engine
// (Telemedicine §9.1.1; framework installation I-7).
//
// This replaces the deployed-only `triage-chat` edge function, whose
// source was never in the repository and which stopped answering in
// production (sessions written with ai_model NULL; a live rat-poison
// probe scored INFO with no escalation). The engine's source lives here,
// versioned with the app.
//
// Pipeline, in order:
//   1. Deterministic red-flag screen (triage-rules.ts) — runs first,
//      needs no model, and sets a tier FLOOR.
//   2. Retrieval over clinical.vet_knowledge_base — scored keyword
//      match; the matched docs ground the classifier and their ids are
//      recorded on the session (retrieved_doc_ids).
//   3. LLM classification via the caller's chat function (the Pawzsly
//      gateway), floored by the screen: the model may raise the tier,
//      never lower it. Red flags are the union of both layers.
//   4. If the LLM is unavailable or unparseable but the screen matched
//      confidently, the rules reply classifies on its own (model label
//      "in-repo-triage:rules").
//   5. If neither layer can classify AND the report carries symptoms,
//      the engine returns UNAVAILABLE. The surface then says triage is
//      unavailable and routes to the emergency directory — an
//      unclassifying fallback never improvises reassurance (I-7).
//      (A report with no symptom language at all is a general question:
//      INFO via the screen, no clinical claim made.)
//
// Stances unchanged by design (§9.5 / framework §1.6): no diagnosis,
// EMERGENCY routes to the emergency-vet directory only (the caller's
// triageActionFor), no product picks in triage.
// ============================================================================

export type TriageChatFn = (
  messages: { role: string; content: string }[],
  maxTokens: number,
  json: boolean,
  feature: string,
) => Promise<string | null>

export interface TriageEngineInput {
  message: string
  history: { role: string; content: string }[]
  petContext: string
  species: "dog" | "cat" | null
  chat: TriageChatFn
}

export type TriageEngineResult =
  | {
      ok: true
      urgency: TriageTier
      redFlags: string[]
      followUpQuestions: string[]
      message: string
      escalate: boolean
      /** ai_model value for the session row — names the answering layer. */
      model: string
      retrievedDocIds: string[]
    }
  | { ok: false; reason: "unavailable"; retrievedDocIds: string[] }

/** The screen sees the whole report: prior user turns + the new message. */
function reportText(input: TriageEngineInput): string {
  return [
    ...input.history.filter((h) => h.role === "user").map((h) => h.content),
    input.message,
  ].join("\n")
}

/** KB retrieval over the tenant's active clinical knowledge base. */
export async function retrieveTriageDocs(
  client: pg.Client,
  text: string,
  species: "dog" | "cat" | null,
): Promise<KbDoc[]> {
  const res = await client.query(
    `SELECT id, title, category, content, species
       FROM clinical.vet_knowledge_base
      WHERE tenant_id = $1 AND is_active = true`,
    [MASTER_TENANT()],
  )
  const docs: KbDoc[] = res.rows.map((r: any) => ({
    id: String(r.id),
    title: String(r.title),
    category: String(r.category),
    content: String(r.content),
    species: Array.isArray(r.species) ? r.species.map(String) : null,
  }))
  return scoreKbDocs(docs, text, species)
}

const EMERGENCY_GUARD_LINE =
  "This needs an emergency vet now — please don't wait on a video visit or watch it at home."

export async function classifyTriage(
  input: TriageEngineInput,
  docs: KbDoc[],
): Promise<TriageEngineResult> {
  const retrievedDocIds = docs.map((d) => d.id)
  const screen = screenSymptoms(reportText(input), input.species)

  // Layer 3 — LLM classification, floored by the screen.
  const raw = await input
    .chat(buildClassifierMessages({
      message: input.message,
      history: input.history,
      petContext: input.petContext,
      screen,
      docs,
    }), 500, true, "pawzsly_triage")
    .catch(() => null)
  const llm = parseClassifierJson(raw)
  if (llm) {
    const urgency = maxTier(llm.urgency, screen.floor)
    const redFlags = [
      ...new Set([...screen.flags, ...llm.redFlags]),
    ].slice(0, 6)
    let message = llm.message
    if (tierRank(urgency) > tierRank(llm.urgency)) {
      // The screen raised the tier above the model's call: the model's
      // wording was written for the lower tier and may contradict the
      // verdict ("doesn't sound serious" under an EMERGENCY). The
      // rules reply — written for exactly this pattern — speaks
      // instead. (The floor only rises on a pattern match, so a rules
      // reply always exists here.)
      message = rulesReply(screen)?.message ?? llm.message
    } else if (urgency === "EMERGENCY" && !/emergency/i.test(message)) {
      message = `${EMERGENCY_GUARD_LINE}\n\n${message}`
    }
    return {
      ok: true,
      urgency,
      redFlags,
      followUpQuestions: llm.followUpQuestions.length
        ? llm.followUpQuestions
        : (rulesReply(screen)?.followUpQuestions ?? []),
      message,
      escalate: urgency === "EMERGENCY" || urgency === "URGENT",
      model: "in-repo-triage",
      retrievedDocIds,
    }
  }

  // Layer 4 — confident screen match classifies on its own.
  const ruled = rulesReply(screen)
  if (ruled) {
    return {
      ok: true,
      urgency: screen.floor,
      redFlags: screen.flags,
      followUpQuestions: ruled.followUpQuestions,
      message: ruled.message,
      escalate: screen.floor === "EMERGENCY" || screen.floor === "URGENT",
      model: "in-repo-triage:rules",
      retrievedDocIds,
    }
  }

  // No symptom language at all: a general question, not a health report.
  // Classifying it INFO makes no clinical claim.
  if (!screen.hasSymptoms) {
    return {
      ok: true,
      urgency: "INFO",
      redFlags: [],
      followUpQuestions: [],
      message: "",
      escalate: false,
      model: "in-repo-triage:rules",
      retrievedDocIds,
    }
  }

  // Layer 5 — symptoms reported, nothing could classify. Fail safe.
  return { ok: false, reason: "unavailable", retrievedDocIds }
}
