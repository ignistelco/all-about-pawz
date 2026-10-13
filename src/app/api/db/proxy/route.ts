import { NextResponse } from 'next/server';
import { Redis } from '@upstash/redis';

const redis = Redis.fromEnv();
export const runtime = 'edge';

const SUPABASE_REST = process.env.SUPABASE_URL + '/rest/v1';
const NEON_REST = process.env.NEON_POSTGREST_URL; // e.g. https://aapawz-postgrest.fly.dev

export async function GET(req: Request) {
  return handleProxy(req, 'GET');
}

export async function POST(req: Request) {
  return handleProxy(req, 'POST');
}

export async function PATCH(req: Request) {
  return handleProxy(req, 'PATCH');
}

export async function DELETE(req: Request) {
  return handleProxy(req, 'DELETE');
}

async function handleProxy(req: Request, method: string): Promise<Response> {
  const url = new URL(req.url);
  // Extract the PostgREST path: /api/db/proxy/commerce_catalog_items?select=*
  // → commerce_catalog_items?select=*
  const path = url.pathname.replace('/api/db/proxy/', '') + url.search;

  const dbStatus = (await redis.get('db_status')) || 'PRIMARY';
  const isPrimary = dbStatus === 'PRIMARY';

  const targetBase = isPrimary ? SUPABASE_REST : NEON_REST;
  const apiKey = isPrimary
    ? process.env.SUPABASE_ANON_KEY!
    : process.env.NEON_ANON_KEY!;

  const headers: Record<string, string> = {
    'apikey': apiKey,
    'Content-Type': 'application/json',
  };

  // Forward auth header for RLS (Supabase) or custom auth (Neon)
  const auth = req.headers.get('Authorization');
  if (auth) headers['Authorization'] = auth;

  // Forward PostgREST-specific headers
  for (const h of ['Prefer', 'Range', 'Accept']) {
    const v = req.headers.get(h);
    if (v) headers[h] = v;
  }

  try {
    const body = method !== 'GET' ? await req.text() : undefined;

    const resp = await fetch(`${targetBase}/${path}`, {
      method,
      headers,
      body,
      signal: AbortSignal.timeout(8000), // 8s timeout
    });

    // If Supabase returns 5xx, flip to fallback and retry on Neon
    if (isPrimary && resp.status >= 500) {
      console.warn(`Supabase ${resp.status}, failing over to Neon`);
      await redis.set('db_status', 'FALLBACK');
      await redis.expire('db_status', 3600);
      return handleProxy(req, method); // Retry on Neon
    }

    const data = await resp.text();
    return new NextResponse(data, {
      status: resp.status,
      headers: {
        'Content-Type': resp.headers.get('Content-Type') || 'application/json',
      },
    });

  } catch (err) {
    // Network error or timeout on primary → failover
    if (isPrimary) {
      console.warn('Supabase unreachable, failing over to Neon:', err);
      await redis.set('db_status', 'FALLBACK');
      await redis.expire('db_status', 3600);
      return handleProxy(req, method);
    }
    // Both failed
    return NextResponse.json(
      { error: 'Database temporarily unavailable' },
      { status: 503 }
    );
  }
}
