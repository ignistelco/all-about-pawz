import { NextRequest, NextResponse } from 'next/server';
import { adminList, adminCreate } from '@/lib/admin-api';

const SCHEMA = 'lms';

// SEARCH_COLS are columns that exist on this table in the LIVE lms schema
// (information_schema, verified 2026-10-23) — adminList only searches
// columns named here, so the list stays exact instead of probing.
const SEARCH_COLS = [];

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const limit = Math.min(500, Math.max(1, Number(searchParams.get('limit') ?? 100)));
  const offset = Math.max(0, Number(searchParams.get('offset') ?? 0));
  return adminList('ai_remediation_recommendations', {
    search: searchParams.get('search') ?? undefined,
    searchCols: SEARCH_COLS,
    filters: {},
    limit,
    offset,
    schema: SCHEMA,
  });
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  return adminCreate('ai_remediation_recommendations', body, { schema: SCHEMA });
}
