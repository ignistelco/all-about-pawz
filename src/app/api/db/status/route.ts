import { NextResponse } from 'next/server';
import { Redis } from '@upstash/redis';

const redis = Redis.fromEnv();
export const runtime = 'edge';

export async function GET() {
  const status = (await redis.get('db_status')) || 'PRIMARY';
  const since = await redis.get('db_status_since');
  return NextResponse.json({ status, since });
}

export async function POST(req: Request) {
  const { action } = await req.json();

  if (action === 'COOLDOWN') {
    await redis.set('db_status', 'FALLBACK');
    await redis.set('db_status_since', new Date().toISOString());
    await redis.expire('db_status', 3600); // Auto-recover after 1 hour
    return NextResponse.json({ message: 'Switched to Neon fallback.' });
  }

  if (action === 'RECOVER') {
    await redis.set('db_status', 'PRIMARY');
    await redis.set('db_status_since', new Date().toISOString());
    await redis.persist('db_status'); // Remove TTL
    return NextResponse.json({ message: 'Switched back to Supabase.' });
  }

  return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
}
