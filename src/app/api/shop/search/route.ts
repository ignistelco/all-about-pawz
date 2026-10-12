// ---------------------------------------------------------------------------
// /api/shop/search — type-ahead product suggestions for the header search.
//
// GET /api/shop/search?q=sportmix&limit=8
//   → { q, items: SearchProductResult[], source: "algolia" | "db" }
//
// Primary: Algolia index `aapawz_products` (typo-tolerant, fast, ranked).
// Fallback: the enterprise DB RPC (search_enterprise_products) when Algolia
// is unreachable — an empty dropdown beats a broken one, and a DB-backed
// dropdown beats an empty one.
// Results are cached in-process for 60s. Empty q (<2 chars) → empty items.
// Never 5xxs — failures return { q, items: [] }.
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server"
import { searchAlgoliaProducts } from "@/lib/algolia"
import { searchEnterpriseSuggestions } from "@/lib/enterprise/catalog"

export const dynamic = "force-dynamic"

// Simple in-process cache: term → { items, source, at }
const CACHE = new Map<string, { items: unknown[]; source: string; at: number }>()
const CACHE_TTL_MS = 60_000

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 120)
  const limitRaw = Number(req.nextUrl.searchParams.get("limit")) || 8
  const limit = Math.max(1, Math.min(12, limitRaw))

  if (q.length < 2) {
    return NextResponse.json({ q, items: [], source: "none" })
  }

  const key = `${q.toLowerCase()}|${limit}`
  const cached = CACHE.get(key)
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return NextResponse.json(
      { q, items: cached.items, source: cached.source },
      { headers: { "Cache-Control": "no-store" } },
    )
  }

  // 1) Algolia first — the search-bar index of record.
  try {
    const items = await searchAlgoliaProducts(q, limit)
    if (items.length > 0) {
      if (CACHE.size > 200) CACHE.clear()
      CACHE.set(key, { items, source: "algolia", at: Date.now() })
      return NextResponse.json(
        { q, items, source: "algolia" },
        { headers: { "Cache-Control": "no-store" } },
      )
    }
    // Algolia answered but found nothing — still try the DB before giving up,
    // the DB catalog may have items the index hasn't picked up yet.
  } catch (e) {
    console.error("[api/shop/search] algolia failed, falling back to db:", e instanceof Error ? e.message : String(e))
  }

  // 2) DB fallback — enterprise trigram RPC.
  try {
    const items = await searchEnterpriseSuggestions(q, limit)
    if (CACHE.size > 200) CACHE.clear()
    CACHE.set(key, { items, source: "db", at: Date.now() })
    return NextResponse.json(
      { q, items, source: "db" },
      { headers: { "Cache-Control": "no-store" } },
    )
  } catch (e) {
    console.error("[api/shop/search] db fallback failed:", e instanceof Error ? e.message : String(e))
    return NextResponse.json({ q, items: [], source: "error" })
  }
}
