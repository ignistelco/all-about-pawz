import { NextResponse } from 'next/server';
import { pgQuery } from '@/lib/pg';
import { sessionForSiteFlow } from '@/lib/portal-session-scope';

// ============================================================================
// /api/customer/breeds?q= — breed autocomplete for the customer's pet
// surfaces (Sunny's breeds intent). The data holder is public.breeds
// (738 catalogued breeds, by design): the pet-profile form's breed field
// and the pre-check-in prompt search it here. Free text stays allowed —
// a rescue mix that isn't catalogued is still a valid answer; picking a
// suggestion additionally stores the breed id on the pet record.
// Door-free like /api/customer/pets (same site-flow session).
// ============================================================================

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const { user } = await sessionForSiteFlow();
  if (!user) {
    return NextResponse.json({ error: 'not_signed_in', breeds: [] }, { status: 401 });
  }
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim().slice(0, 60);
  if (q.length < 2) {
    return NextResponse.json({ breeds: [] });
  }
  const rows = await pgQuery<{
    id: number;
    name: string;
    species: string | null;
    size_category: string | null;
  }>(
    `SELECT id, name, species, size_category
       FROM public.breeds
      WHERE is_active = true
        AND name ILIKE '%' || $1 || '%'
      ORDER BY (lower(name) LIKE lower($1) || '%') DESC, name ASC
      LIMIT 20`,
    [q],
  );
  return NextResponse.json({
    breeds: rows.map((r) => ({
      id: r.id,
      name: r.name,
      species: r.species,
      sizeCategory: r.size_category,
    })),
  });
}
