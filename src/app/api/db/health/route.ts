import { NextResponse } from 'next/server';
import { Redis } from '@upstash/redis';

const redis = Redis.fromEnv();
export const runtime = 'edge';

export async function GET() {
  // Check Supabase health
  let supabaseHealthy = false;
  try {
    const resp = await fetch(
      `${process.env.SUPABASE_URL}/rest/v1/commerce_catalog_items?select=id&limit=1`,
      {
        headers: { 'apikey': process.env.SUPABASE_ANON_KEY! },
        signal: AbortSignal.timeout(5000),
      }
    );
    supabaseHealthy = resp.ok;
  } catch {
    supabaseHealthy = false;
  }

  const currentStatus = (await redis.get('db_status')) || 'PRIMARY';

  if (!supabaseHealthy && currentStatus === 'PRIMARY') {
    // Supabase is down, flip to fallback
    await redis.set('db_status', 'FALLBACK');
    await redis.expire('db_status', 3600);
    console.log('Health check: Supabase down, switched to Neon');
  } else if (supabaseHealthy && currentStatus === 'FALLBACK') {
    // Check if fallback TTL expired (auto-recovery)
    const ttl = await redis.ttl('db_status');
    if (ttl < 0) {
      // TTL expired, switch back
      await redis.set('db_status', 'PRIMARY');
      await redis.persist('db_status');
      console.log('Health check: Supabase recovered, switched back');
    }
  }

  return NextResponse.json({
    supabaseHealthy,
    dbStatus: await redis.get('db_status'),
  });
}
