// ============================================================================
// Algolia admin indexer — Supabase → Algolia (direct HTTP, no JS client)
//
// Indexes admin-searchable entities for the admin portal global search:
//   aapawz_customers     <- crm_customers
//   aapawz_pets          <- crm_pets
//   aapawz_appointments  <- crm_appointments
//
// Run: npx tsx scripts/index-algolia-admin.ts
// Env: ALGOLIA_APP_ID, ALGOLIA_WRITE_KEY, SUPABASE_URL, SUPABASE_SERVICE_KEY
// ============================================================================

export {}; // module scope — avoids clashing with scripts/index-algolia.ts globals

const ALGOLIA_APP_ID = process.env.ALGOLIA_APP_ID!;
const ALGOLIA_WRITE_KEY = process.env.ALGOLIA_WRITE_KEY!;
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

async function indexTable(
  algoliaIndex: string,
  table: string,
  select: string,
  mapFn: (row: any) => any,
  settings: Record<string, any>,
) {
  console.log(`\n--- ${table} → ${algoliaIndex} ---`);

  const countRes = await fetch(
    `${SUPABASE_URL}/rest/v1/${table}?select=id`,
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
  console.log(`Total rows: ${total}`);

  const BATCH = 200;
  let indexed = 0;

  for (let offset = 0; offset < total; offset += BATCH) {
    const rows = await supabaseGet(table, `${select}&order=id&limit=${BATCH}&offset=${offset}`);
    if (rows.length === 0) break;

    const objects = rows.map(mapFn);
    const batchBody = {
      requests: objects.map((obj: any) => ({ action: 'addObject', body: obj })),
    };
    await algoliaReq('POST', `/indexes/${algoliaIndex}/batch`, batchBody);
    indexed += objects.length;
    console.log(`Indexed ${indexed}/${total}`);
  }

  await algoliaReq('PUT', `/indexes/${algoliaIndex}/settings`, settings);
  console.log(`Done! Indexed ${indexed} to ${algoliaIndex}`);
}

async function main() {
  // Customers
  await indexTable(
    'aapawz_customers',
    'crm_customers',
    'select=id,first_name,last_name,email,phone,created_at',
    (r: any) => ({
      objectID: r.id,
      name: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
      first_name: r.first_name || '',
      last_name: r.last_name || '',
      email: r.email || '',
      phone: r.phone || '',
      created_at: r.created_at || null,
    }),
    {
      searchableAttributes: ['name', 'email', 'phone', 'first_name', 'last_name'],
      attributesForFaceting: ['created_at'],
    },
  );

  // Pets
  await indexTable(
    'aapawz_pets',
    'crm_pets',
    'select=id,name,breed,customer_id,species,created_at',
    (r: any) => ({
      objectID: r.id,
      name: r.name || '',
      breed: r.breed || '',
      species: r.species || '',
      customer_id: r.customer_id || null,
      created_at: r.created_at || null,
    }),
    {
      searchableAttributes: ['name', 'breed', 'species'],
      attributesForFaceting: ['customer_id', 'species'],
    },
  );

  // Appointments
  await indexTable(
    'aapawz_appointments',
    'crm_appointments',
    'select=id,customer_name,pet_name,service_name,status,start_at,created_at',
    (r: any) => ({
      objectID: r.id,
      customer_name: r.customer_name || '',
      pet_name: r.pet_name || '',
      service: r.service_name || '',
      status: r.status || '',
      start_at: r.start_at || null,
      created_at: r.created_at || null,
    }),
    {
      searchableAttributes: ['customer_name', 'pet_name', 'service'],
      attributesForFaceting: ['status'],
    },
  );

  console.log('\nAll admin indexes built.');
}

main().catch((e) => {
  console.error('Failed:', e.message);
  process.exit(1);
});
