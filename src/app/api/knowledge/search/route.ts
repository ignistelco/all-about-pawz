import { NextRequest, NextResponse } from "next/server"
import { corpusSummary, searchCorpus } from "@/lib/knowledge/corpus"

// ---------------------------------------------------------------------------
// GET /api/knowledge/search — the parse API over the in-app knowledge
// corpus (src/content/corpus/, generated from the platform's published
// Supabase content stores by scripts/corpus/generate-corpus.ts).
//
//   ?q=<terms>                 keyword query (required for results)
//   &domain=<slug>             restrict to one subject domain
//                              (api | legal | help | operations |
//                               veterinary | learning | a seller-doc domain)
//   &animal=<canine|feline|equine|general>
//   &limit=<1..20>             passages to return (default 6)
//
// Without ?q it returns the corpus index summary (totals, per-domain and
// per-animal counts). With ?q it returns the matching passages, scored by
// the deterministic title/section/passage term-overlap in
// src/lib/knowledge/corpus.ts — no embeddings, no external call. A query
// that matches nothing returns an empty results array, never filler.
// ---------------------------------------------------------------------------

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams
  const q = (params.get("q") || "").trim()
  const domain = params.get("domain")
  const animal = params.get("animal")
  const limitRaw = Number(params.get("limit") || 6)
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(limitRaw, 20)) : 6

  if (!q) {
    const summary = corpusSummary()
    if (!summary) {
      return NextResponse.json(
        { error: "Knowledge corpus is not generated yet." },
        { status: 503 },
      )
    }
    return NextResponse.json({ corpus: summary })
  }

  const results = searchCorpus(q, { domain, animal, limit })
  return NextResponse.json({
    query: q,
    filters: { domain: domain || null, animal: animal || null },
    total: results.length,
    results,
  })
}
