import { NextRequest, NextResponse } from "next/server";
import { sessionForPortal } from "@/lib/portal-session-scope";
import { gatewayChat } from "@/lib/ai/gateway";
import { pgQuery } from "@/lib/pg";
import { resolveTenantId } from "@/lib/admin-api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// POST /api/admin/lms/authoring/ai-draft — AI-assisted lesson drafting for
// the LMS authoring tool (Learning Center §6.16 authoring chain).
//
// Body: { topic, outline?, category?, moduleTitle?, level? }
// Returns: {
//   draft: { title, summary, body, workedExample, checks, objectives,
//            authorNotes },
//   invocation: "recorded"
// }
//
// DRAFT-ONLY BY CONSTRUCTION: this route creates no lesson and publishes
// nothing — the draft comes back in the response and a human author
// applies it to the lesson form and saves it themselves through the
// authoring tool. The one write it makes is the draft itself:
// lms.ai_content_drafts gains the generated draft (status 'draft',
// 2026-10-23 — before that the store had no writer at all and drafts
// died with the request). The output
// discipline mirrors /api/admin/course-architect (draft-only, never invent
// source locators, human review checklist in authorNotes, never publish),
// but the auth does NOT: that island route authenticates via a visitor
// cookie for the demo model. This route is portal-session gated like the
// rest of the /api/admin/lms/* family — sessionForPortal("admin") is the
// server-side door, and there is no data access here for resolveTenantId
// to scope (the family's tenant resolution exists to scope its table
// reads/writes; this route has none).
//
// INVOCATION RECORDING: the call goes through the shared AI gateway
// (lib/ai/gateway gatewayChat — the same transport as the Learning Center
// tutor). gatewayChat itself reports EVERY attempt (success, HTTP error,
// empty content, timeout) to public.ai_invocations via logAiInvocation,
// keyed by the feature string passed in — here "lms_lesson_draft" — with
// the real provider ("vercel-ai-gateway"), the real model ref that
// answered, and the provider's own token counts (NULL when the provider
// did not expose them — never invented). Because the gateway returns null
// without logging when AI_GATEWAY_API_KEY is unset, "recorded" is only
// claimed on the success path, where the gateway's success log has
// already run before it returns the text.
// ============================================================================

const FEATURE = "lms_lesson_draft";

interface LmsLessonDraft {
  title: string;
  summary: string;
  body: string;
  workedExample: string;
  checks: string[];
  objectives: string[];
  authorNotes: string;
}

const str = (v: unknown, max: number): string =>
  typeof v === "string" ? v.trim().slice(0, max) : "";

const strArray = (v: unknown, maxItems: number, maxLen: number): string[] =>
  Array.isArray(v)
    ? v
        .filter((x): x is string => typeof x === "string")
        .map((x) => x.trim().slice(0, maxLen))
        .filter(Boolean)
        .slice(0, maxItems)
    : [];

// The gateway is asked for a JSON object; be liberal about what comes back
// (fenced blocks, prose around the object) but never invent missing fields —
// a draft that cannot be parsed is an honest error, not a fabricated lesson.
function parseDraft(raw: string): LmsLessonDraft | null {
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\sS]*?)```/);
  if (fence) text = fence[1].trim();
  if (!text.startsWith("{")) {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    text = text.slice(start, end + 1);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const p = parsed as Record<string, unknown>;
  const draft: LmsLessonDraft = {
    title: str(p.title, 200),
    summary: str(p.summary, 1200),
    body: str(p.body, 12000),
    workedExample: str(p.workedExample, 4000),
    checks: strArray(p.checks, 6, 500),
    objectives: strArray(p.objectives, 6, 300),
    authorNotes: str(p.authorNotes, 3000),
  };
  if (!draft.title || !draft.body) return null;
  return draft;
}

const SYSTEM = `You are the AI lesson-drafting assistant for the All About Pawz Academy authoring tool.
You write DRAFT lesson content for a human author to review, edit, and save themselves. Nothing you produce is published or saved automatically.
Rules:
- Never invent source locators, citations, URLs, statutes, standard codes, statistics, or quotes. Write only what general pet-care and grooming knowledge supports.
- Never include answer keys or correct answers in the quick-check questions — questions only.
- Anything you are unsure about, any prerequisite you assumed, and any safety consideration (live-animal work, sanitation, restraint, chemicals) MUST be flagged in authorNotes instead of stated as fact in the lesson.
- Write for pet-care learners in plain, practical language. The body teaches the topic step by step; the worked example walks through one concrete, realistic scenario end to end.
Return ONLY a JSON object with exactly these keys:
{
  "title": "lesson title (max ~12 words)",
  "summary": "1-3 sentence summary of what the lesson covers",
  "body": "the full lesson text, 250-600 words, short paragraphs separated by blank lines",
  "workedExample": "one worked example: a realistic scenario walked through step by step, 120-300 words",
  "checks": ["3-5 quick-check questions, no answers"],
  "objectives": ["3-5 measurable learning objectives"],
  "authorNotes": "review notes for the human author: uncertain claims, assumed prerequisites, safety gates, anything that must be verified before publishing"
}`;

export async function POST(req: NextRequest) {
  const { user } = await sessionForPortal("admin");
  if (!user) {
    return NextResponse.json(
      { error: "Sign in to the admin portal to use AI lesson drafting." },
      { status: 401 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    topic?: unknown;
    outline?: unknown;
    category?: unknown;
    moduleTitle?: unknown;
    level?: unknown;
  } | null;
  if (!body) {
    return NextResponse.json({ error: "Send a JSON body." }, { status: 400 });
  }

  const topic = str(body.topic, 300);
  const outline = str(body.outline, 3000);
  const category = str(body.category, 120);
  const moduleTitle = str(body.moduleTitle, 200);
  const level = str(body.level, 60);

  if (topic.length < 3) {
    return NextResponse.json(
      { error: "Give the lesson a topic (at least a few words) so there is something to draft from." },
      { status: 400 },
    );
  }

  const prompt = [
    `LESSON TOPIC: ${topic}`,
    moduleTitle ? `MODULE IT BELONGS TO: ${moduleTitle}` : null,
    category ? `CATEGORY: ${category}` : null,
    level ? `LEARNER LEVEL: ${level}` : null,
    outline ? `AUTHOR OUTLINE (follow this structure):\n${outline}` : null,
    "",
    "Draft the lesson now, following the JSON contract in your instructions. The title fills the lesson's title field, the summary its description, the body its lesson text, the worked example becomes a worked-example content block, and the checks become its quick-check questions.",
  ]
    .filter((x): x is string => x !== null)
    .join("\n");

  const raw = await gatewayChat(
    [
      { role: "system", content: SYSTEM },
      { role: "user", content: prompt },
    ],
    { maxTokens: 2200, json: true, feature: FEATURE },
  );

  if (!raw) {
    return NextResponse.json(
      {
        error:
          "The AI drafting service is unavailable right now. Nothing was drafted — check the topic and try again in a moment.",
      },
      { status: 503 },
    );
  }

  const draft = parseDraft(raw);
  if (!draft) {
    return NextResponse.json(
      {
        error:
          "The AI drafting service answered, but its draft could not be read. Nothing was saved — please try generating again.",
      },
      { status: 502 },
    );
  }

  // The human-review checklist always rides with the draft, ahead of
  // whatever the model flagged — the course-architect discipline.
  draft.authorNotes = [
    "DRAFT ONLY — review every line before this goes into a lesson. Nothing has been saved or published.",
    "Verify any factual claim, breed-specific note, or safety step against your own sources before publishing; the drafter was told not to invent citations, so anything unsourced here needs your check.",
    draft.authorNotes,
  ]
    .filter(Boolean)
    .join("\n");

  // Persist the draft (see header). A persistence failure never loses
  // the draft the author is looking at: it returns with
  // persisted:false and the error is logged, not hidden.
  let draftId: string | null = null;
  try {
    const rows = await pgQuery<{ id: string }>(
      `INSERT INTO lms.ai_content_drafts
         (tenant_id, draft_type, requested_by, generation_prompt,
          generated_content, generation_metadata, status)
       VALUES ($1, 'lesson', $2, $3, $4, $5::jsonb, 'draft')
       RETURNING id`,
      [
        resolveTenantId(req),
        user.authUserId,
        prompt,
        JSON.stringify(draft),
        JSON.stringify({ feature: FEATURE, provider: "vercel-ai-gateway" }),
      ],
    );
    draftId = rows[0]?.id ?? null;
  } catch (e) {
    console.error("[ai-draft] draft persistence failed", e);
  }

  return NextResponse.json({ draft, draftId, persisted: draftId != null, invocation: "recorded" });
}
