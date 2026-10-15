// ---------------------------------------------------------------------------
// GET|POST /api/automations/product-page-queue
//
// PRODUCT-PAGE QUEUE PROCESSOR — the automation behind product_page_queue.
// feed-sync enqueues every NEW product it places (status='pending'); this
// route drains the queue:
//
//   1. claim a batch atomically (FOR UPDATE SKIP LOCKED — safe when cron
//      overlaps or an admin runs it manually)
//   2. per entry: verify the product is still published, revalidate the PDP,
//      WARM it by fetching the page (the fresh render lands in the ISR cache
//      before the first visitor; a degraded generic shell fails the row back
//      into the queue), and — when INDEXNOW_KEY is configured — submit the
//      URL to IndexNow so search engines crawl it immediately
//   3. mark processed / re-queue failures (attempts cap 5 → 'failed')
//
// TRIGGERS:
//   - Vercel Cron (vercel.json) — hourly, Authorization: Bearer $CRON_SECRET
//   - Manual: /api/automations/product-page-queue?secret=$CRON_SECRET
//
// ONE-TIME BACKFILL (catalog predating the queue):
//   /api/automations/product-page-queue?secret=…&enqueue-missing=500
//   inserts queue rows for published products that have none (cap per run).
// ---------------------------------------------------------------------------

import { NextRequest, NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { pgQuery } from "@/lib/pg"
import { SITE_URL } from "@/lib/site-url"

// Warming renders PDPs in parallel chunks; give the cron room to finish.
export const maxDuration = 300

const BATCH_LIMIT = 50
const MAX_ATTEMPTS = 5
const WARM_CONCURRENCY = 5

type QueueRow = { id: string; product_id: string; slug: string | null; attempts: number }

async function indexNowSubmit(urls: string[]): Promise<number> {
  const key = process.env.INDEXNOW_KEY
  if (!key || urls.length === 0) return 0
  try {
    const res = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host: new URL(SITE_URL).host,
        key,
        keyLocation: `${SITE_URL}/${key}.txt`,
        urlList: urls,
      }),
      // Never let a slow search-engine endpoint hold the cron run hostage.
      signal: AbortSignal.timeout(8000),
    })
    return res.ok ? urls.length : 0
  } catch {
    return 0
  }
}

export async function GET(req: NextRequest) {
  return handle(req)
}
export async function POST(req: NextRequest) {
  return handle(req)
}

async function handle(req: NextRequest) {
  // ---- Auth: Vercel Cron bearer or ?secret= (when CRON_SECRET is set) ----
  const cronSecret = process.env.CRON_SECRET
  if (cronSecret) {
    const auth = req.headers.get("authorization") || ""
    const querySecret = new URL(req.url).searchParams.get("secret") || ""
    if (auth !== `Bearer ${cronSecret}` && querySecret !== cronSecret) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
  }

  const sp = new URL(req.url).searchParams
  const enqueueMissing = Math.min(1000, Math.max(0, Number(sp.get("enqueue-missing")) || 0))

  try {
    // ---- Optional backfill: queue published products that have no row ----
    let enqueued = 0
    if (enqueueMissing > 0) {
      const ins = await pgQuery<{ product_id: string }>(
        `INSERT INTO product_page_queue (product_id, slug, status)
         SELECT ep.id, ci.metadata->>'slug', 'pending'
           FROM commerce_catalog_items ci
           JOIN erp_product_skus es ON es.id = ci.sku_id
           JOIN erp_products ep ON ep.id = es.product_id
          WHERE ci.tenant_id = $2::uuid
            AND ci.active = true AND ci.ecommerce_enabled = true
            AND COALESCE(ci.metadata->>'slug','') <> ''
            AND NOT EXISTS (SELECT 1 FROM product_page_queue q WHERE q.product_id = ep.id)
          LIMIT $1`,
        [enqueueMissing, process.env.SUPABASE_TENANT_ID || "b2a3b20c-9816-5518-92db-f9395c063acd"],
      )
      enqueued = ins.length
    }

    // ---- Claim a batch atomically ----
    const claimed = await pgQuery<QueueRow>(
      `UPDATE product_page_queue
          SET status = 'processing', attempts = attempts + 1
        WHERE id IN (
          SELECT id FROM product_page_queue
           WHERE status = 'pending' AND attempts < $1
           ORDER BY created_at
           LIMIT $2
           FOR UPDATE SKIP LOCKED
        )
        RETURNING id, product_id, slug, attempts`,
      [MAX_ATTEMPTS, BATCH_LIMIT],
    )

    let processed = 0
    let skipped = 0
    let failed = 0
    let warmed = 0
    const submittedUrls: string[] = []

    // Per-row: verify still published → revalidate → WARM by fetching the
    // PDP the way a visitor would, so the fresh render is already in the
    // ISR cache when the first human arrives (revalidatePath alone leaves
    // that first visitor paying the cold render). A degraded render — the
    // generic "<title>Product</title>" shell a bad-moment render once
    // cached for a full day — fails the row back into the queue instead
    // of being marked processed.
    const processRow = async (row: QueueRow): Promise<void> => {
      const slug = row.slug || ""
      try {
        // The product must still exist and be active in the enterprise catalog.
        const prod = await pgQuery<{ slug: string }>(
          `SELECT ci.metadata->>'slug' AS slug
             FROM erp_products ep
             JOIN erp_product_skus es ON es.product_id = ep.id AND es.is_active = true
             JOIN commerce_catalog_items ci ON ci.sku_id = es.id
              AND ci.active = true AND ci.ecommerce_enabled = true
            WHERE ep.id = $1::uuid AND ep.is_active = true
              AND COALESCE(ci.metadata->>'slug','') <> ''
            LIMIT 1`,
          [row.product_id],
        )
        if (!prod.length) {
          await pgQuery(`UPDATE product_page_queue SET status = 'skipped', processed_at = now() WHERE id = $1::uuid`, [row.id])
          skipped++
          return
        }

        const productSlug = prod[0].slug || slug
        const url = `${SITE_URL}/products/${productSlug}`
        // Revalidate the PDP — Next refreshes its cached render + data.
        revalidatePath(`/products/${productSlug}`)

        const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15000) })
        if (!res.ok) throw new Error(`warm fetch HTTP ${res.status}`)
        const html = await res.text()
        if (html.includes("<title>Product</title>") || !html.includes(productSlug)) {
          throw new Error("warm fetch returned a degraded PDP shell")
        }
        warmed++
        submittedUrls.push(url)

        await pgQuery(`UPDATE product_page_queue SET status = 'processed', processed_at = now() WHERE id = $1::uuid`, [row.id])
        processed++
      } catch {
        // Failure → back to pending until the attempts cap, then failed.
        await pgQuery(
          `UPDATE product_page_queue SET status = $2, processed_at = NULL WHERE id = $1::uuid`,
          [row.id, row.attempts >= MAX_ATTEMPTS ? "failed" : "pending"],
        )
        failed++
      }
    }

    for (let i = 0; i < claimed.length; i += WARM_CONCURRENCY) {
      await Promise.all(claimed.slice(i, i + WARM_CONCURRENCY).map(processRow))
    }

    const indexed = await indexNowSubmit(submittedUrls)

    const remaining = await pgQuery<{ n: number }>(
      `SELECT count(*)::int AS n FROM product_page_queue WHERE status = 'pending'`,
    )

    return NextResponse.json({
      ok: true,
      claimed: claimed.length,
      processed,
      warmed,
      skipped,
      failed,
      enqueuedMissing: enqueued,
      indexNowSubmitted: indexed,
      pendingRemaining: remaining[0]?.n ?? 0,
    })
  } catch (e) {
    return NextResponse.json({ error: String((e as Error).message || e) }, { status: 500 })
  }
}
