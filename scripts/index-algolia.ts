// ============================================================================
// Algolia product indexer — Supabase → Algolia (direct HTTP, no JS client)
//
// Uses raw HTTP to avoid DSN provisioning issues on new Algolia apps.
// ============================================================================

const ALGOLIA_APP_ID = process.env.ALGOLIA_APP_ID!;
const ALGOLIA_WRITE_KEY = process.env.ALGOLIA_WRITE_KEY!;
const ALGOLIA_INDEX = process.env.ALGOLIA_INDEX || 'aapawz_products';
const SUPABASE_URL = process.env.SUPABASE_URL!;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY!;

const ALGOLIA_BASE = `https://${ALGOLIA_APP_ID}.algolia.net/1`;

async function algoliaReq(method: string, path: string, body?: any) {
  const res = await fetch(`${ALGOLIA_BASE}${path}`, {
    method,
    headers: {
      'X-Algolia-Application-Id': ALGOLIA_APP_ID,
      'X-Algolia-API-Key': ALGOLIA_WRITE_KEY,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    throw new Error(`Algolia ${path}: ${res.status} ${await res.text()}`);
  }
  return res.json();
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
    throw new Error(`Supabase ${table}: ${res.status}`);
  }
  return res.json();
}

async function main() {
  console.log('Fetching catalog items from Supabase...');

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

  const BATCH = 200;
  let indexed = 0;

  for (let offset = 0; offset < total; offset += BATCH) {
    console.log(`Batch ${offset}-${offset + BATCH}...`);

    const items = await supabaseGet(
      'commerce_catalog_items',
      `select=id,name,brand,metadata,active&active=eq.true&order=id&limit=${BATCH}&offset=${offset}`
    );

    const ids = items.map((i: any) => i.id);
    if (ids.length === 0) break;

    const [prices, media] = await Promise.all([
      supabaseGet('commerce_prices', `select=catalog_item_id,price,compare_at_price&catalog_item_id=in.(${ids.join(',')})`),
      supabaseGet('commerce_product_media', `select=catalog_item_id,url,alt_text,sort_order,is_primary&catalog_item_id=in.(${ids.join(',')})&order=sort_order`),
    ]);

    const priceMap = new Map();
    for (const p of prices) {
      if (!priceMap.has(p.catalog_item_id)) priceMap.set(p.catalog_item_id, p);
    }

    const mediaMap = new Map<string, any[]>();
    for (const m of media) {
      if (!mediaMap.has(m.catalog_item_id)) mediaMap.set(m.catalog_item_id, []);
      mediaMap.get(m.catalog_item_id)!.push(m);
    }

    const objects = items.map((item: any) => {
      const price = priceMap.get(item.id);
      const itemMedia = mediaMap.get(item.id) || [];
      const primary = itemMedia.find((m: any) => m.is_primary) || itemMedia[0];

      return {
        objectID: item.id,
        name: (item.name || '').substring(0, 200),
        slug: item.metadata?.slug || '',
        // Brand comes from the column, NOT metadata.brand (which is never set)
        brand: (item.brand || '').substring(0, 100),
        price_cents: price ? Math.round(Number(price.price) * 100) : 0,
        compare_at_cents: price?.compare_at_price ? Math.round(Number(price.compare_at_price) * 100) : null,
        image: primary?.url || null,
        // Limit to 5 images to stay under 10KB record limit
        images: itemMedia.slice(0, 5).map((m: any) => m.url),
        taxonomy_node_ids: (item.metadata?.taxonomy_node_ids || []).slice(0, 20),
      };
    });

    // Batch save via /batch endpoint
    const batchBody = {
      requests: objects.map((obj: any) => ({
        action: 'addObject',
        body: obj,
      })),
    };

    await algoliaReq('POST', `/indexes/${ALGOLIA_INDEX}/batch`, batchBody);
    indexed += objects.length;
    console.log(`Indexed ${indexed}/${total}`);
  }

  // Set index settings
  await algoliaReq('PUT', `/indexes/${ALGOLIA_INDEX}/settings`, {
    searchableAttributes: ['name', 'brand'],
    attributesForFaceting: ['brand', 'taxonomy_node_ids'],
  });

  console.log(`Done! Indexed ${indexed} products to ${ALGOLIA_INDEX}`);
}

main().catch((e) => {
  console.error('Failed:', e.message);
  process.exit(1);
});
