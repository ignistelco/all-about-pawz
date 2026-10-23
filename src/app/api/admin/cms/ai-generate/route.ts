import { NextRequest, NextResponse } from "next/server";
import { requireModuleApi } from "@/lib/admin/modules";
import { gatewayChat } from "@/lib/ai/gateway";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ============================================================================
// POST /api/admin/cms/ai-generate — AI page-content drafting for the
// page builder.
//
// §4.1 Builder gap: the Settings tab is labeled "CMS Management / AI
// Web Builder" but no AI generation existed anywhere in the builder —
// its fetches went only to CMS/template APIs. This route generates a
// page draft through the platform's real AI gateway (lib/ai/gateway
// gatewayChat — the same transport as the LMS ai-draft and the seller
// catalog generator; every attempt is recorded in ai_invocations by
// the gateway itself, keyed by feature "cms_page_draft").
//
// DRAFT-ONLY: nothing is written here. The builder reviews the draft
// and applies it through the existing cms_update_page action, which
// revisions and audits the change like any other page edit. When the
// gateway is not configured (no AI_GATEWAY_API_KEY) or every model
// fails, gatewayChat returns null and this route says so — it never
// fabricates a draft.
// ============================================================================

const SYSTEM = `You are the page-content writer for All About Pawz, a pet grooming salon and pet-care marketplace in Memphis, Tennessee. Write warm, plain, confident marketing copy for a small-business website page. Never invent prices, statistics, awards, or services that were not in the brief. Respond with a single JSON object and nothing else:
{
  "headline": string,
  "subheadline": string,
  "sections": [{ "heading": string, "body": string }],
  "cta": { "label": string, "url": string }
}
Write 3-5 sections. Body copy: 2-4 sentences each, plain human words, no jargon, no em dashes. The CTA url must be a site path the brief suggests (default "/book").`;

export async function POST(req: NextRequest) {
  const gate = await requireModuleApi("administration", "write");
  if (gate) return gate;

  const body = await req.json().catch(() => ({}));
  const brief = String(body.brief || "").trim();
  const pageTitle = String(body.pageTitle || "").trim();
  if (!brief) {
    return NextResponse.json({ error: "Describe the page you want (brief is required)" }, { status: 400 });
  }

  const text = await gatewayChat(
    [
      { role: "system", content: SYSTEM },
      { role: "user", content: `Page title: ${pageTitle || "(untitled)"}\nBrief: ${brief.slice(0, 2000)}` },
    ],
    { feature: "cms_page_draft", json: true, maxTokens: 1400 },
  );
  if (!text) {
    return NextResponse.json(
      { error: "The AI gateway is unavailable (not configured, or every model failed) — no draft was generated. Your page content was not changed." },
      { status: 503 },
    );
  }

  let draft: Record<string, unknown> | null = null;
  try {
    draft = JSON.parse(text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, ""));
  } catch { /* fall through to the raw-text draft below */ }
  if (!draft || typeof draft !== "object") {
    // The model answered but not in the JSON shape — hand the builder
    // its actual words as a single section rather than discarding them.
    draft = {
      headline: pageTitle || "New Page",
      subheadline: "",
      sections: [{ heading: pageTitle || "Overview", body: text.slice(0, 4000) }],
      cta: { label: "Book Now", url: "/book" },
      parseNote: "The model returned prose instead of the JSON shape; it is presented as one section for the builder to shape.",
    };
  }

  return NextResponse.json({ ok: true, draft });
}
