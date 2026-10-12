import "server-only"

// ---------------------------------------------------------------------------
// Algolia type-ahead for the header search — sub-50ms, ZERO Supabase load.
//
// The aapawz_products index is populated by scripts/index-algolia.ts
// (Supabase → Algolia, ~9.6k sellable items with name/slug/brand/image/
// price_cents/taxonomy_node_ids). REST call (mirrors the indexer's direct-
// HTTP approach) so no client SDK is needed server-side. Results cached
// in-process 60s — one Algolia query per unique phrase per minute, and the
// search-only key is safe by design (no write rights, server-side only so
// it never reaches the client bundle).
// ---------------------------------------------------------------------------

const APP_ID = process.env.ALGOLIA_APP_ID || process.env.NEXT_PUBLIC_ALGOLIA_APP_ID || ""
const SEARCH_KEY =
  process.env.ALGOLIA_SEARCH_KEY || process.env.ALGOLIA_SEARCH_API_KEY || ""
const INDEX = process.env.ALGOLIA_INDEX || "aapawz_products"

export type AlgoliaSuggestion = {
  id: string
  slug: string
  name: string
  brand: string | null
  image: string | null
  priceCents: number
}

const TTL_MS = 60_000
const cache = new Map<string, { at: number; items: AlgoliaSuggestion[] }>()

export function algoliaConfigured(): boolean {
  return !!(APP_ID && SEARCH_KEY)
}

export async function searchAlgoliaSuggestions(
  q: string,
  limit = 6,
): Promise<AlgoliaSuggestion[]> {
  const key = `${q.toLowerCase()}|${limit}`
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.items

  const res = await fetch(
    `https://${APP_ID}-dsn.algolia.net/1/indexes/${INDEX}/query`,
    {
      method: "POST",
      headers: {
        "X-Algolia-Application-Id": APP_ID,
        "X-Algolia-API-Key": SEARCH_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        params: new URLSearchParams({
          query: q,
          hitsPerPage: String(limit),
          attributesToRetrieve: "name,slug,brand,image,price_cents,objectID",
        }).toString(),
      }),
      cache: "no-store",
    },
  )
  if (!res.ok) {
    throw new Error(`[algolia-search] ${res.status} ${await res.text().catch(() => "")}`)
  }

  const data = (await res.json()) as { hits?: Record<string, unknown>[] }
  const items: AlgoliaSuggestion[] = []
  for (const h of data.hits ?? []) {
    const slug = typeof h.slug === "string" ? h.slug : ""
    const name = typeof h.name === "string" ? h.name : ""
    if (!slug || !name) continue
    items.push({
      id: typeof h.objectID === "string" ? h.objectID : slug,
      slug,
      name,
      brand: typeof h.brand === "string" && h.brand ? h.brand : null,
      image: typeof h.image === "string" && h.image ? h.image : null,
      priceCents: Number(h.price_cents) > 0 ? Math.round(Number(h.price_cents)) : 0,
    })
  }

  if (cache.size > 200) cache.clear()
  cache.set(key, { at: Date.now(), items })
  return items
}
