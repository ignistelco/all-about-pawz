import { NextRequest, NextResponse } from "next/server"
import {
  syncLibrary,
  syncProducts,
  syncVet,
  embedPendingChunks,
  ragStoreCounts,
} from "@/lib/rag/ingest"
import { EMBEDDING_MODEL } from "@/lib/rag/embed"

// ---------------------------------------------------------------------------
// POST /api/internal/rag/ingest — the pgvector ingestion runner (owner
// direction, 2026-10-22). Syncs the real corpora (products / library / vet)
// into lms.ai_rag_documents + ai_rag_chunks and embeds pending chunks
// through the AI Gateway. Incremental + resumable: unchanged documents are
// sha-skipped and only NULL-embedding chunks are embedded, so callers page
// through a big first run with repeated calls.
//
// Body: { source?: "products" | "library" | "vet" | "all" | "embed",
//         embedLimit?: number }
//   source "embed" skips syncing and only runs the embed pass.
// Gate: CRON_SECRET — the same service-secret rule as the other internal
// routes (Authorization: Bearer <secret> or ?secret=<secret>); when
// CRON_SECRET is unset the route follows the platform pattern and stays
// open for local/dev.
// ---------------------------------------------------------------------------

export const maxDuration = 300

function authorized(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET
  if (!cronSecret) return true
  const auth = req.headers.get("authorization") || ""
  const querySecret = new URL(req.url).searchParams.get("secret") || ""
  return auth === `Bearer ${cronSecret}` || querySecret === cronSecret
}

async function runIngest(source: string, embedLimit: number) {
  const result: Record<string, unknown> = { embeddingModel: EMBEDDING_MODEL }
  try {
    if (source === "library" || source === "all") result.library = await syncLibrary()
    if (source === "products" || source === "all") result.products = await syncProducts()
    if (source === "vet" || source === "all") result.vet = await syncVet()
    if (embedLimit > 0) result.embedded = await embedPendingChunks(embedLimit)
    result.store = await ragStoreCounts()
    return NextResponse.json(result)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : String(e), partial: result },
      { status: 500 },
    )
  }
}

export async function POST(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const body = await req.json().catch(() => null)
  const source = typeof body?.source === "string" ? body.source : "all"
  const embedLimit = Math.min(4800, Math.max(0, Number(body?.embedLimit) || 480))
  return runIngest(source, embedLimit)
}

// GET — the Vercel Cron entry. Vercel Cron invokes GET and sends the
// platform's own Authorization: Bearer <CRON_SECRET> header when the
// CRON_SECRET env var is set (it is, in production) — the same gate as
// POST. Until this handler existed the route was POST-only and no
// cron could ever drive it: that was the cron-auth blocker on the
// ingestion. Registering the schedule in vercel.json is the separate,
// deliberate step that starts the recurring run (and its first-pass
// embedding cost) — it is intentionally NOT part of this change.
export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  const sp = new URL(req.url).searchParams
  const source = sp.get("source") || "all"
  const embedLimit = Math.min(4800, Math.max(0, Number(sp.get("embedLimit")) || 480))
  return runIngest(source, embedLimit)
}

export async function GET(req: NextRequest) {
  if (!authorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  return NextResponse.json({ store: await ragStoreCounts(), embeddingModel: EMBEDDING_MODEL })
}
