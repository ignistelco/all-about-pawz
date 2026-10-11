// ---------------------------------------------------------------------------
// /api/shop/search — type-ahead product suggestions for the header search.
//
// GET /api/shop/search?q=sportmix&limit=8
//   → { q, items: EntSuggestion[] }
//
// Backed by the same enterprise search RPC the /shop results page uses
// (search_enterprise_products → trigram + ILIKE ranking over the normalized
// catalog), but limited + hydrated lean so the dropdown answers fast.
// Results are cached in-process for 60s. Empty q (<2 chars) → empty items.
// Never 5xxs on DB trouble — an empty dropdown beats a broken one.
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server"
import { searchEnterpriseSuggestions } from "@/lib/enterprise/catalog"

export const dynamic = "force-dynamic"

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 120)
  const limitRaw = Number(req.nextUrl.searchParams.get("limit")) || 8
  const limit = Math.max(1, Math.min(12, limitRaw))

  if (q.length < 2) {
    return NextResponse.json({ q, items: [] })
  }

  try {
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
