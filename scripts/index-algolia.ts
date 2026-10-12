// ============================================================================
// Algolia product indexer — Supabase → Algolia
//
// Pulls products from commerce_catalog_items via Supabase REST API,
// indexes them into Algolia for fast PDP/PLP/search.
//
// Usage:
//   ALGOLIA_APP_ID=xxx ALGOLIA_WRITE_KEY=xxx SUPABASE_URL=xxx SUPABASE_SERVICE_KEY=xxx bun run scripts/index-algolia.ts
//
// For 18k products, runs in batches of 1000.
// ============================================================================

import { algoliasearch } from 'algoliasearch';

const ALGOLIA_APP_ID = process.env.ALGOLIA_APP_ID!;
const ALGOLIA_WRITE_KEY = process.env.ALGOLIA_WRITE_KEY!;
const ALGOLIA_INDEX = process.env.ALGOLIA_INDEX || 'aapawz_products';
const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY!;

if (!ALGOLIA_APP_ID || !ALGOLIA_WRITE_KEY || !SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('Missing env: ALGOLIA_APP_ID, ALGOLIA_WRITE_KEY, SUPABASE_URL, SUPABASE_SERVICE_KEY');
  process.exit(1);
}

const client = algoliasearch(ALGOLIA_APP_ID, ALGOLIA_WRITE_KEY);

interface CatalogItem {
  id: string;
  name: string;
  metadata: Record<string, any>;
}

interface PriceRow {
  catalog_item_id: string;
  price: number;
  compare_at_price?: number;
}

interface MediaRow {
  catalog_item_id: string;
  url: string;
  alt_text?: string;
  sort_order: number;
  is_primary: boolean;
}

async function supabaseGet(table: string, params: string): Promise<any[]> {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/${table}?${params}`,
    {
      headers: {
        apikey: SUPABASE_SERVICE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
      },
    }
  );
  if (!res.ok) {
    throw new Error(`Supabase ${table}: ${res.status} ${await res.text()}`);
  }
  return res.json();
}

async function main() {
  console.log('Fetching catalog items from Supabase...');

  // Get total count first
  const countRes = await fetch(
    `${SUPABASE_URL}/rest/v1/commerce_catalog_items?select=id`,
    {
      headers: {
        apikey: SUPABASE_SERVICE_KEY,
        Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
        Prefer: 'count=exact',
      },
    }
  );
  const contentRange = countRes.headers.get('content-range');
  const total = contentRange ? parseInt(contentRange.split('/')[1]) : 0;
  console.log(`Total items: ${total}`);

  const BATCH = 1000;
  let indexed = 0;

  for (let offset = 0; offset < total; offset += BATCH) {
    console.log(`Batch ${offset}-${offset + BATCH}...`);

    const items: CatalogItem[] = await supabaseGet(
      'commerce_catalog_items',
      `select=id,name,metadata&order=id&limit=${BATCH}&offset=${offset}`
    );

    const ids = items.map((i) => i.id);
    if (ids.length === 0) break;

    // Fetch prices and media for this batch
    const [prices, media] = await Promise.all([
      supabaseGet('commerce_prices', `select=catalog_item_id,price,compare_at_price&catalog_item_id=in.(${ids.join(',')})`),
      supabaseGet('commerce_product_media', `select=catalog_item_id,url,alt_text,sort_order,is_primary&catalog_item_id=in.(${ids.join(',')})&order=sort_order`),
    ]);

    const priceMap = new Map<string, PriceRow>();
    for (const p of prices) {
      if (!priceMap.has(p.catalog_item_id)) {
        priceMap.set(p.catalog_item_id, p);
      }
    }

    const mediaMap = new Map<string, MediaRow[]>();
    for (const m of media) {
      if (!mediaMap.has(m.catalog_item_id)) {
        mediaMap.set(m.catalog_item_id, []);
      }
      mediaMap.get(m.catalog_item_id)!.push(m);
    }

    // Build Algolia objects
    // NOTE: supplier (dropshipper) is INTERNAL ONLY — never indexed publicly.
    // Customers see brand (manufacturer). Exposing the dropshipper gives
    // competitors your supply chain.
    const objects = items.map((item) => {
      const price = priceMap.get(item.id);
      const itemMedia = mediaMap.get(item.id) || [];
      const primary = itemMedia.find((m) => m.is_primary) || itemMedia[0];

      return {
        objectID: item.id,
        name: item.name,
        slug: item.metadata?.slug || '',
        brand: item.metadata?.brand || '',
        // supplier deliberately omitted — internal fulfillment source
        price_cents: price ? Math.round(Number(price.price) * 100) : 0,
        compare_at_cents: price?.compare_at_price ? Math.round(Number(price.compare_at_price) * 100) : null,
        image: primary?.url || null,
        images: itemMedia.map((m) => m.url),
        taxonomy_node_ids: item.metadata?.taxonomy_node_ids || [],
        is_active: true,
      };
    });

    await client.saveObjects({ indexName: ALGOLIA_INDEX, objects });
    indexed += objects.length;
    console.log(`Indexed ${indexed}/${total}`);
  }

  // Configure index settings for faceting and ranking
  // Note: supplier is NOT a facet — internal only
  await client.setSettings({
    indexName: ALGOLIA_INDEX,
    indexSettings: {
      searchableAttributes: ['name', 'brand'],
      attributesForFaceting: ['brand', 'taxonomy_node_ids'],
      customRanking: ['desc(price_cents)'],
    },
  });

  console.log(`Done! Indexed ${indexed} products to ${ALGOLIA_INDEX}`);
}

main().catch((e) => {
  console.error('Failed:', e);
  process.exit(1);
});
