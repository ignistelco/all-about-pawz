import { NextResponse } from 'next/server';
import { searchBreeds, type BreedSpecies } from '@/lib/pets/breeds';
import { getBreedEnrichment } from '@/lib/pets/breed-enrichment';

// ============================================================================
// /api/customer/breeds?q=&species= — breed lookup over the public.breeds
// catalogue (738 breeds: 631 canine + 107 feline), returning the full
// breed RECORD — temperament, life span, weight range, breed group,
// energy/shedding — not just a name (lib/pets/breeds.ts is the reader).
//
// Consumers: the customer pet forms (BreedAutocomplete), the booking
// wizard's pet modal, and the shop's "Add my pet" capture — so the
// lookup is readable signed-in AND as a guest. The catalogue is public
// reference data (the same facts TheDogApi/TheCatApi publish); it holds
// no personal or tenant business data, and its rows all sit under the
// master tenant because it is a shared reference catalogue — the search
// is deliberately not tenant-filtered (filtering would empty it for
// every other tenant). Free text stays allowed everywhere it's used —
// a rescue mix that isn't catalogued is still a valid answer; picking a
// suggestion additionally stores the breed id on the pet record.
// ============================================================================

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 60);
    const sp = (url.searchParams.get('species') ?? '').toLowerCase();
    const species: BreedSpecies | null = sp === 'dog' || sp === 'canine'
      ? 'dog'
      : sp === 'cat' || sp === 'feline'
        ? 'cat'
        : null;
    // A bare browse (no query) only makes sense scoped — the wizard and
    // the pet popup open the catalogue for their species.
    if (q.length < 2 && !species) {
      return NextResponse.json({ breeds: [] });
    }
    const breeds = await searchBreeds({ q, species, limit: 20 });
    // Owned catalogue facts first; attributed enrichment from The Dog
    // API / The Cat API (lib/pets/breed-enrichment, cache-backed) merges
    // UNDER each record when available — null when there is none (no
    // key configured, no exact API match), never invented.
    const enriched = await Promise.all(
      breeds.map(async (b) => ({
        ...b,
        enrichment: await getBreedEnrichment(b.species, b.name).catch(() => null),
      })),
    );
    return NextResponse.json({ breeds: enriched });
  } catch {
    // Plain-language failure only — store errors never reach the client.
    return NextResponse.json(
      { error: 'Breed lookup is unavailable right now.', breeds: [] },
      { status: 500 },
    );
  }
}
