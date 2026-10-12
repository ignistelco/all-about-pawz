// ---------------------------------------------------------------------------
// /api/shop/search — type-ahead product suggestions for the header search.
//
// GET /api/shop/search?q=sportmix&limit=8
//   → { q, items: EntSuggestion[] }
//
// PRIMARY: Algolia (aapawz_products index, ~9.6k items) — sub-50ms, zero
// Supabase load, owner directive "header search wired to Algolia".
// FALLBACK: the enterprise search RPC (trigram + ILIKE over the normalized
// catalog) when Algolia is unconfigured or errors — the dropdown always has
// an answer. Results cached in-process for 60s at both layers.
// Never 5xxs — an empty dropdown beats a broken one.
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server"
import { searchEnterpriseSuggestions } from "@/lib/enterprise/catalog"
import { algoliaConfigured, searchAlgoliaSuggestions } from "@/lib/shop/algolia-search"

export const dynamic = "force-dynamic"

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 120)
  const limitRaw = Number(req.nextUrl.searchParams.get("limit")) || 8
  const limit = Math.max(1, Math.min(12, limitRaw))

  if (q.length < 2) {
    return NextResponse.json({ q, items: [] })
  }

  try {
    if (algoliaConfigured()) {
      try {
        const algoliaItems = await searchAlgoliaSuggestions(q, limit)
        if (algoliaItems.length > 0) {
          return NextResponse.json(
            { q, items: algoliaItems },
            { headers: { "Cache-Control": "no-store" } },
          )
        }
        // Index reachable but zero hits — fall through to the RPC so rare
        // long-tail queries (Algolia typo tolerance gaps) still answer.
      } catch (e) {
        console.error("[api/shop/search] algolia failed, falling back:", e instanceof Error ? e.message : String(e))
      }
    }
    const items = await searchEnterpriseSuggestions(q, limit)
    return NextResponse.json(
      { q, items },
      { headers: { "Cache-Control": "no-store" } },
    )
  } catch (e) {
    console.error("[api/shop/search] failed:", e instanceof Error ? e.message : String(e))
    return NextResponse.json({ q, items: [] })
  }
}
