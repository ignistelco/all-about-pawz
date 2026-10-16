import { NextRequest, NextResponse } from "next/server";
import { withPg } from "@/lib/crm/enterprise";
import { sellerSectionGuard, sellerContext, sellerContextError } from "@/lib/sellers/api-context";
import { gatewayChat } from "@/lib/ai/gateway";
import { prohibitedCopyHits } from "@/lib/sellers/listing-quality";

export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// POST /api/seller/catalog/gen-ai — Gen-AI Listing Edit (§2.11).
//
// The suggestion engine is the app's own AI Ops gateway
// (src/lib/ai/gateway.ts — gatewayChat, the one transport every AI
// surface in this app calls through). No third-party AI API is called
// from here, and nothing is fabricated: when the gateway answers
// nothing (no key configured, every model down), this route answers
// an honest 503 and the editor keeps the seller's own copy.
//
// The route is a SUGGESTION surface only: it returns a proposed title
// and description for the seller to review in the listing editor. It
// never writes the listing — applying a suggestion is the seller's
// explicit save through PATCH /api/seller/products/[id], which runs
// the brand gate. The model's output is still screened here against
// the prohibited ad-copy list (listing-quality.ts): a suggestion
// carrying prohibited copy is refused, never passed through.
// ---------------------------------------------------------------------------

const FEATURE = "seller_genai_listing_edit";

const SYSTEM = [
  "You improve marketplace listing copy for a pet-products seller.",
  "You are given a product's current title, description, and brand.",
  "Return ONLY a JSON object: {\"title\": string, \"description\": string}.",
  "Title: at most 120 characters, plain product language, no clickbait, no ALL CAPS, no absolute or medical claims (never 'cures', 'guaranteed', '100% effective', '#1 best'), no contact details, no off-platform solicitation.",
  "Description: 2-4 short paragraphs of honest, specific product copy based only on what the seller provided — never invent ingredients, certifications, sizes, or endorsements that were not in the source copy.",
].join("\n");

function parseSuggestion(raw: string): { title: string; description: string } | null {
  try {
    const j = JSON.parse(raw) as Record<string, unknown>;
    const title = typeof j.title === "string" ? j.title.trim() : "";
    const description = typeof j.description === "string" ? j.description.trim() : "";
    if (!title || !description) return null;
    return { title: title.slice(0, 300), description: description.slice(0, 5000) };
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  const denied = await sellerSectionGuard("catalog");
  if (denied) return denied;
  try {
    const sc = await sellerContext();
    if (!sc.ok) {
      const err = sellerContextError(sc.reason);
      return NextResponse.json({ error: err.error }, { status: err.status });
    }
    const { tenant, sellerId } = sc.ctx;
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const productId = typeof body.product_id === "string" ? body.product_id : "";
    let title = typeof body.title === "string" ? body.title.trim() : "";
    let description = typeof body.description === "string" ? body.description.trim() : "";
    let brand = typeof body.brand === "string" ? body.brand.trim() : "";

    // When the request names a listing, the copy is read from the
    // seller's OWN record (never trusted from the client) — and a
    // listing that isn't theirs is a 404.
    if (productId) {
      const found = await withPg(async (c) => {
        const r = await c.query(
          `SELECT name, metadata FROM public.commerce_catalog_items
            WHERE id = $1::uuid AND tenant_id = $2 AND metadata->>'seller_id' = $3
            LIMIT 1`,
          [productId, tenant, sellerId],
        );
        return r.rows[0] as { name: string; metadata: Record<string, unknown> } | undefined;
      });
      if (!found) return NextResponse.json({ error: "Listing not found" }, { status: 404 });
      title = found.name || title;
      description = String(found.metadata?.description || description || "");
      brand = String(found.metadata?.brand || brand || "");
    }
    if (!title) {
      return NextResponse.json(
        { error: "A listing title is required before AI can improve the copy." },
        { status: 400 },
      );
    }

    const prompt = [
      `CURRENT TITLE: ${title}`,
      brand ? `BRAND: ${brand}` : null,
      `CURRENT DESCRIPTION: ${description || "(none — write one from the title and brand alone, without inventing specifics)"}`,
      "",
      "Write the improved title and description now, following the JSON contract.",
    ]
      .filter((x): x is string => x !== null)
      .join("\n");

    const raw = await gatewayChat(
      [
        { role: "system", content: SYSTEM },
        { role: "user", content: prompt },
      ],
      { maxTokens: 900, json: true, feature: FEATURE },
    );

    if (!raw) {
      return NextResponse.json(
        {
          error:
            "The AI listing editor is unavailable right now — the app's AI gateway did not answer. Nothing was changed; your copy is untouched. Try again in a moment.",
        },
        { status: 503 },
      );
    }
    const suggestion = parseSuggestion(raw);
    if (!suggestion) {
      return NextResponse.json(
        {
          error:
            "The AI listing editor answered, but its suggestion could not be read. Nothing was changed — please try again.",
        },
        { status: 502 },
      );
    }
    const hits = [
      ...prohibitedCopyHits(suggestion.title),
      ...prohibitedCopyHits(suggestion.description),
    ];
    if (hits.length > 0) {
      return NextResponse.json(
        {
          error: `The AI suggestion contained prohibited ad copy (${[...new Set(hits)].join(", ")}) and was discarded. Nothing was changed — try again.`,
        },
        { status: 422 },
      );
    }
    return NextResponse.json({ ok: true, suggestion });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to generate a suggestion" },
      { status: 500 },
    );
  }
}
