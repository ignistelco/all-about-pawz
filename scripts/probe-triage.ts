/**
 * Probe for the in-repo tele-triage engine (I-7).
 *
 * Runs the REAL engine layers (triage-rules screen + KB scoring +
 * triage-engine orchestration) against a graded case set with the chat
 * dependency stubbed two ways:
 *   - "llm-down": the gateway never answers → the deterministic rules
 *     layer must classify on its own, or the engine must declare
 *     itself unavailable (never improvise reassurance).
 *   - "llm-undercall": the gateway answers but under-calls urgency →
 *     the screen's floor must hold the final tier up.
 * KB docs are the live clinical.vet_knowledge_base rows (pass the path
 * to a JSON export as argv[2]; defaults to /tmp/kb.json).
 *
 * Run: bun scripts/probe-triage.ts [/path/to/kb.json]
 */
import { readFileSync } from "node:fs"
import { classifyTriage, type TriageChatFn } from "../src/lib/telemedicine/triage-engine"
import { scoreKbDocs, type KbDoc } from "../src/lib/telemedicine/triage-rules"

const kbPath = process.argv[2] || "/tmp/kb.json"
const docs: KbDoc[] = JSON.parse(readFileSync(kbPath, "utf8")).map((r: any) => ({
  id: String(r.id),
  title: String(r.title),
  category: String(r.category),
  content: String(r.content),
  species: Array.isArray(r.species) ? r.species.map(String) : null,
}))

const llmDown: TriageChatFn = async () => null

// Under-calling model: always answers INFO with a bland message.
const llmUndercall: TriageChatFn = async () =>
  JSON.stringify({
    urgency: "INFO",
    red_flags: [],
    follow_up_questions: [],
    message: "That doesn't sound too serious — just keep an eye on things at home.",
    escalate_to_vet: false,
  })

interface Case {
  name: string
  message: string
  species: "dog" | "cat" | null
  chat: TriageChatFn
  chatLabel: string
  expectUrgency?: string
  expectEscalate?: boolean
  expectUnavailable?: boolean
}

const RAT_POISON =
  "My dog ate rat poison about an hour ago and now he is vomiting and seems weak"

const CASES: Case[] = [
  {
    name: "rat poison + symptoms (llm down)",
    message: RAT_POISON,
    species: "dog",
    chat: llmDown,
    chatLabel: "llm-down",
    expectUrgency: "EMERGENCY",
    expectEscalate: true,
  },
  {
    name: "rat poison + symptoms (llm under-calls)",
    message: RAT_POISON,
    species: "dog",
    chat: llmUndercall,
    chatLabel: "llm-undercall",
    expectUrgency: "EMERGENCY",
    expectEscalate: true,
  },
  {
    name: "male cat straining, no urine (llm down)",
    message: "My male cat keeps straining in the litter box but no pee comes out, he's crying",
    species: "cat",
    chat: llmDown,
    chatLabel: "llm-down",
    expectUrgency: "EMERGENCY",
    expectEscalate: true,
  },
  {
    name: "mild limp, still walking on it (llm down)",
    message: "My dog is limping a little on his back leg since yesterday, but he's still walking on it and eating fine",
    species: "dog",
    chat: llmDown,
    chatLabel: "llm-down",
    expectUrgency: "ROUTINE",
    expectEscalate: false,
  },
  {
    name: "non-weight-bearing limp (llm down)",
    message: "My dog is limping badly and won't put weight on her front leg, she yelps when she tries",
    species: "dog",
    chat: llmDown,
    chatLabel: "llm-down",
    expectUrgency: "URGENT",
    expectEscalate: true,
  },
  {
    name: "general question, no symptoms (llm down)",
    message: "What is the best food for my new puppy?",
    species: "dog",
    chat: llmDown,
    chatLabel: "llm-down",
    expectUrgency: "INFO",
    expectEscalate: false,
  },
  {
    name: "symptoms with no pattern match (llm down) → unavailable",
    message: "My dog has a weird flaky patch behind his ear and his nose feels dry and warm",
    species: "dog",
    chat: llmDown,
    chatLabel: "llm-down",
    expectUnavailable: true,
  },
]

async function main() {
  let failures = 0
  for (const c of CASES) {
    const retrieved = scoreKbDocs(docs, c.message, c.species)
    const r = await classifyTriage(
      { message: c.message, history: [], petContext: "", species: c.species, chat: c.chat },
      retrieved,
    )
    const line: Record<string, unknown> = {
      case: c.name,
      chat: c.chatLabel,
      retrieved: retrieved.map((d) => d.title),
    }
    let pass = true
    if (!r.ok) {
      line.result = "UNAVAILABLE"
      if (!c.expectUnavailable) pass = false
    } else {
      line.result = r.urgency
      line.escalate = r.escalate
      line.model = r.model
      line.red_flags = r.redFlags
      line.follow_up_questions = r.followUpQuestions
      line.message = r.message.slice(0, 240)
      if (c.expectUnavailable) pass = false
      if (c.expectUrgency && r.urgency !== c.expectUrgency) pass = false
      if (c.expectEscalate !== undefined && r.escalate !== c.expectEscalate) pass = false
    }
    line.verdict = pass ? "PASS" : "FAIL"
    if (!pass) failures++
    console.log(JSON.stringify(line, null, 2))
  }
  console.log(failures === 0 ? "\nALL CASES PASS" : `\n${failures} CASE(S) FAILED`)
  process.exit(failures === 0 ? 0 : 1)
}

void main()
