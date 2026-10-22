// ---------------------------------------------------------------------------
// /api/shop/search — type-ahead product suggestions for the header search.
//
// GET /api/shop/search?q=sportmix&limit=8
//   → { q, items: SearchProductResult[], source: "algolia" | "db" }
//
// PRIMARY: Algolia (aapawz_products index, ~9.6k items) — sub-50ms, zero
// Supabase load, owner directive "header search wired to Algolia".
// FALLBACK: the enterprise search RPC (trigram + ILIKE over the normalized
// catalog) when Algolia is unconfigured or errors — the dropdown always has
// an answer. Results cached in-process for 60s at both layers.
// Never 5xxs — an empty dropdown beats a broken one.
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server"
import { searchAlgoliaProducts } from "@/lib/algolia"
import { searchEnterpriseSuggestions } from "@/lib/enterprise/catalog"
import { algoliaConfigured, searchAlgoliaSuggestions } from "@/lib/shop/algolia-search"
import { pgQuery } from "@/lib/pg"

// Category enrichment (owner directive 2026-10-21: every search result
// renders name, price AND category). One indexed join per response:
// catalog item → its SKU → the ERP product → its PRIMARY taxonomy link →
// the node's display name. Fail-soft by construction (pgQuery returns []
// on error): a missing category degrades the row to brand-only, it never
// breaks the dropdown.
type SearchItem = { id: string; slug: string; name: string; brand: string | null; image: string | null; priceCents: number }
async function withCategories<T extends SearchItem>(items: T[]): Promise<(T & { category: string | null })[]> {
  if (!items.length) return items as (T & { category: string | null })[]
  try {
    const rows = await pgQuery<{ item_id: string; category: string }>(
      `SELECT ci.id::text AS item_id, COALESCE(n.display_name, n.name) AS category
         FROM commerce_catalog_items ci
         JOIN erp_product_skus es ON es.id = ci.sku_id
         JOIN product_taxonomy_nodes ptn ON ptn.product_id = es.product_id AND ptn.is_primary
         JOIN taxonomy_nodes n ON n.id = ptn.taxonomy_node_id
        WHERE ci.id = ANY($1::uuid[])`,
      [items.map((i) => i.id)],
    )
    const byId = new Map(rows.map((r) => [r.item_id, r.category]))
    return items.map((i) => ({ ...i, category: byId.get(i.id) ?? null }))
  } catch {
    return items.map((i) => ({ ...i, category: null }))
  }
}

// The category line is decoration on the product row (line 2, under the
// name) — it must NEVER gate the products. Algolia answers in ~100ms, but
// the enrichment join rides the shared Supabase pooler (15s statement
// timeout): under load the join queues for seconds and the whole response
// waits on it, so the dropdown shows only its instant taxonomy sections
// and looks product-less for the entire wait (owner report 2026-10-22:
// "the products don't render in the search"). Enrichment gets a short
// budget; past it, rows ship without a category instead of not shipping.
const CATEGORY_BUDGET_MS = 600
async function enrichFast<T extends SearchItem>(items: T[]): Promise<(T & { category: string | null })[]> {
  if (!items.length) return items as (T & { category: string | null })[]
  let timer: ReturnType<typeof setTimeout> | undefined
  const budget = new Promise<(T & { category: string | null })[]>((resolve) => {
    timer = setTimeout(
      () => resolve(items.map((i) => ({ ...i, category: null }))),
      CATEGORY_BUDGET_MS,
    )
  })
  try {
    return await Promise.race([withCategories(items), budget])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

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
    const items = await enrichFast(await searchAlgoliaProducts(q, limit))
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
    if (algoliaConfigured()) {
      try {
        const algoliaItems = await searchAlgoliaSuggestions(q, limit)
        if (algoliaItems.length > 0) {
          return NextResponse.json(
            { q, items: await enrichFast(algoliaItems) },
            { headers: { "Cache-Control": "no-store" } },
          )
        }
        // Index reachable but zero hits — fall through to the RPC so rare
        // long-tail queries (Algolia typo tolerance gaps) still answer.
      } catch (e) {
        console.error("[api/shop/search] algolia failed, falling back:", e instanceof Error ? e.message : String(e))
      }
    }
    const items = await enrichFast(await searchEnterpriseSuggestions(q, limit))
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
