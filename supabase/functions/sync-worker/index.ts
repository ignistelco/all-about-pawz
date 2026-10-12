// Sync Worker - Processes sync_jobs queue
// 
// This edge function runs on a schedule (every 5 minutes via pg_cron or Supabase scheduled functions)
// It processes pending sync jobs and syncs products to Stripe and/or Algolia.
//
// Flow:
// 1. Fetch pending jobs from sync_jobs (FOR UPDATE SKIP LOCKED)
// 2. For each job:
//    - If target=stripe: sync product to Stripe
//    - If target=algolia: sync product to Algolia
//    - If target=both: sync to both
// 3. Mark job as completed or failed (with retry logic)
// 4. Failed jobs after 3 attempts go to dead-letter

import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2"

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!
const SUPABASE_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
const STRIPE_SECRET_KEY = Deno.env.get("STRIPE_SECRET_KEY")!
const ALGOLIA_APP_ID = Deno.env.get("ALGOLIA_APP_ID")!
const ALGOLIA_WRITE_KEY = Deno.env.get("ALGOLIA_WRITE_KEY")!

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY)

interface SyncJob {
  id: string
  tenant_id: string
  catalog_item_id: string
  target: 'stripe' | 'algolia' | 'both'
  operation: 'upsert' | 'delete'
  status: string
  attempts: number
  last_error: string | null
}

serve(async (req) => {
  try {
    // Fetch pending jobs (up to 50 at a time)
    const { data: jobs, error: fetchError } = await supabase
      .rpc('get_pending_sync_jobs', { p_limit: 50 })

    if (fetchError) throw fetchError
    if (!jobs || jobs.length === 0) {
      return new Response(JSON.stringify({ processed: 0, message: "No pending jobs" }), {
        headers: { "Content-Type": "application/json" },
      })
    }

    console.log(`Processing ${jobs.length} sync jobs...`)

    const results = {
      processed: 0,
      succeeded: 0,
      failed: 0,
      errors: [] as string[],
    }

    for (const job of jobs as SyncJob[]) {
      try {
        // Mark as processing
        await supabase
          .from('sync_jobs')
          .update({ status: 'processing', updated_at: new Date().toISOString() })
          .eq('id', job.id)

        // Process based on target
        if (job.target === 'stripe' || job.target === 'both') {
          await syncToStripe(job)
        }
        if (job.target === 'algolia' || job.target === 'both') {
          await syncToAlgolia(job)
        }

        // Mark as completed
        await supabase
          .from('sync_jobs')
          .update({ 
            status: 'completed', 
            updated_at: new Date().toISOString() 
          })
          .eq('id', job.id)

        results.succeeded++
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : String(err)
        console.error(`Job ${job.id} failed:`, errorMsg)
        
        const newAttempts = job.attempts + 1
        const status = newAttempts >= 3 ? 'failed' : 'pending' // Retry up to 3 times
        
        await supabase
          .from('sync_jobs')
          .update({ 
            status,
            attempts: newAttempts,
            last_error: errorMsg,
            updated_at: new Date().toISOString()
          })
          .eq('id', job.id)

        results.failed++
        results.errors.push(`${job.id}: ${errorMsg}`)
      }
      results.processed++
    }

    return new Response(JSON.stringify(results), {
      headers: { "Content-Type": "application/json" },
    })

  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err)
    console.error("Sync worker error:", errorMsg)
    return new Response(JSON.stringify({ error: errorMsg }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    })
  }
})

async function syncToStripe(job: SyncJob): Promise<void> {
  // Fetch the catalog item
  const { data: item, error } = await supabase
    .from('commerce_catalog_items')
    .select('id, name, brand, metadata')
    .eq('id', job.catalog_item_id)
    .single()

  if (error || !item) throw new Error(`Product not found: ${job.catalog_item_id}`)

  if (job.operation === 'delete') {
    // Archive the Stripe product (don't delete, preserve history)
    const stripeProductId = (item.metadata as any)?.stripe_product_id
    if (stripeProductId) {
      const resp = await fetch(`https://api.stripe.com/v1/products/${stripeProductId}`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${STRIPE_SECRET_KEY}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'active=false',
      })
      if (!resp.ok) throw new Error(`Stripe archive failed: ${await resp.text()}`)
    }
    return
  }

  // Get price
  const { data: priceData } = await supabase
    .from('commerce_prices')
    .select('price')
    .eq('catalog_item_id', job.catalog_item_id)
    .eq('price_list_id', 'retail')
    .single()

  const priceCents = priceData ? Math.round(Number(priceData.price) * 100) : 0
  if (priceCents <= 0) throw new Error(`Invalid price for ${job.catalog_item_id}`)

  // Get primary image
  const { data: media } = await supabase
    .from('commerce_product_media')
    .select('url')
    .eq('catalog_item_id', job.catalog_item_id)
    .order('sort_order', { ascending: true })
    .limit(1)
    .single()

  const stripe = { productId: (item.metadata as any)?.stripe_product_id }

  // Create or update Stripe product
  let stripeProductId = stripe.productId
  if (!stripeProductId) {
    // Create new
    const body = new URLSearchParams({
      name: item.name.slice(0, 255),
      active: 'true',
      'metadata[catalog_item_id]': job.catalog_item_id,
      'metadata[tenant_id]': job.tenant_id,
    })
    if (item.brand) body.append('metadata[brand]', item.brand)
    if (media?.url && media.url.startsWith('http')) body.append('images[0]', media.url)

    const resp = await fetch('https://api.stripe.com/v1/products', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${STRIPE_SECRET_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
    })
    if (!resp.ok) throw new Error(`Stripe product create failed: ${await resp.text()}`)
    const product = await resp.json()
    stripeProductId = product.id
  }

  // Create Stripe price
  const priceBody = new URLSearchParams({
    unit_amount: String(priceCents),
    currency: 'usd',
    product: stripeProductId,
  })
  const priceResp = await fetch('https://api.stripe.com/v1/prices', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: priceBody.toString(),
  })
  if (!priceResp.ok) throw new Error(`Stripe price create failed: ${await priceResp.text()}`)
  const price = await priceResp.json()

  // Write back to Supabase
  const { data: currentItem } = await supabase
    .from('commerce_catalog_items')
    .select('metadata')
    .eq('id', job.catalog_item_id)
    .single()
  
  const metadata = (currentItem?.metadata as any) || {}
  metadata.stripe_product_id = stripeProductId
  metadata.stripe_price_id = price.id

  await supabase
    .from('commerce_catalog_items')
    .update({ metadata })
    .eq('id', job.catalog_item_id)

  console.log(`Synced ${job.catalog_item_id} to Stripe: ${stripeProductId}`)
}

async function syncToAlgolia(job: SyncJob): Promise<void> {
  if (job.operation === 'delete') {
    // Delete from Algolia
    const resp = await fetch(
      `https://${ALGOLIA_APP_ID}-dsn.algolia.net/1/indexes/aapawz_products/${job.catalog_item_id}`,
      {
        method: 'DELETE',
        headers: {
          'X-Algolia-API-Key': ALGOLIA_WRITE_KEY,
          'X-Algolia-Application-Id': ALGOLIA_APP_ID,
        },
      }
    )
    if (!resp.ok && resp.status !== 404) {
      throw new Error(`Algolia delete failed: ${await resp.text()}`)
    }
    return
  }

  // Fetch the full product data
  const { data: item, error } = await supabase
    .from('commerce_catalog_items')
    .select('id, name, brand, metadata, active')
    .eq('id', job.catalog_item_id)
    .single()

  if (error || !item) throw new Error(`Product not found: ${job.catalog_item_id}`)
  if (!item.active) {
    // Don't index inactive products, delete if exists
    await syncToAlgolia({ ...job, operation: 'delete' })
    return
  }

  // Get price
  const { data: priceData } = await supabase
    .from('commerce_prices')
    .select('price')
    .eq('catalog_item_id', job.catalog_item_id)
    .eq('price_list_id', 'retail')
    .single()

  const priceCents = priceData ? Math.round(Number(priceData.price) * 100) : 0

  // Get primary image
  const { data: media } = await supabase
    .from('commerce_product_media')
    .select('url')
    .eq('catalog_item_id', job.catalog_item_id)
    .order('sort_order', { ascending: true })
    .limit(1)
    .single()

  const meta = (item.metadata as any) || {}

  // Build Algolia record (matching the fixed indexer format)
  const record = {
    objectID: item.id,
    name: item.name,
    slug: meta.slug || '',
    brand: item.brand || '', // From column, NOT metadata.brand
    price_cents: priceCents,
    image: media?.url || null,
    taxonomy_node_ids: meta.taxonomy_node_ids || [],
    active: item.active,
  }

  // Upsert to Algolia
  const resp = await fetch(
    `https://${ALGOLIA_APP_ID}-dsn.algolia.net/1/indexes/aapawz_products/${job.catalog_item_id}`,
    {
      method: 'PUT',
      headers: {
        'X-Algolia-API-Key': ALGOLIA_WRITE_KEY,
        'X-Algolia-Application-Id': ALGOLIA_APP_ID,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(record),
    }
  )
  if (!resp.ok) throw new Error(`Algolia upsert failed: ${await resp.text()}`)

  console.log(`Synced ${job.catalog_item_id} to Algolia`)
}
