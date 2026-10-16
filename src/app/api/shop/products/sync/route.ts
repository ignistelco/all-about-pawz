import { NextRequest, NextResponse } from "next/server"
import { TENANT_ID } from "@/lib/crm/enterprise"
import { runManualStripeSync, stripeSyncConfigured } from "@/lib/sync"

// POST /api/shop/products/sync
// Body: { productId: string } | { productIds: string[] } | {} (sync ALL visible)
//
// The manual door into the product → Stripe sync. The work itself lives in
// src/lib/sync (stripe-sync.ts) — the SAME code the sync_jobs runner
// executes — and every manual run now records a sync_jobs row (migration
// 20261080) so the triangle leaves a trace. While that migration is
// unapplied, the endpoint degrades honestly: the sync still runs and the
// response carries jobRecorded: false. Per-product failures never abort
// the batch — they land in failed[].

export async function POST(req: NextRequest) {
  if (!stripeSyncConfigured()) {
    return NextResponse.json(
      { error: "Stripe is not configured. Set STRIPE_SECRET_KEY in .env to enable product sync." },
      { status: 503 },
    )
  }

  const body = await req.json().catch(() => ({}))

  // Explicit ids sync regardless of visibility; empty body syncs ALL visible.
  let ids: string[] | null = null
  if (typeof body.productId === "string" && body.productId) {
    ids = [body.productId]
  } else if (Array.isArray(body.productIds)) {
    ids = body.productIds.filter((x: unknown) => typeof x === "string" && x)
  }

  try {
    const { synced, failed, jobId, jobRecorded } = await runManualStripeSync(TENANT_ID(), ids)
    return NextResponse.json({ ok: true, synced, failed, jobId, jobRecorded })
  } catch (e: any) {
    console.error("[shop/products/sync]", e)
    return NextResponse.json({ error: e?.message || "Sync failed" }, { status: 500 })
  }
}
