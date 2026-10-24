// ---------------------------------------------------------------------------
// sellers/live.ts — LIVE SELLING: the live promotion layer over the
// static marketplace (Sunny, 2026-10-14 ~19:35 CDT: "live selling from
// the seller page. its hybrid — static marketplace that can promote
// live like tiktok shop").
//
// THE MODEL: the marketplace stays exactly as built — catalog,
// storefronts, PDP, checkout. A seller goes live FROM THEIR SELLER
// PAGE (the console here + the public block on /seller/[slug]),
// promotes their own approved listings during the stream, and viewers
// buy those products through the static machinery underneath. The
// live is a promotion layer, never a separate store or checkout.
//
// THE RECORDS (migration 20261071, live in Supabase; the .sql is the
// branch record only):
//   seller_live_streams    — the live + its Mux seats + lifecycle.
//   seller_live_promotions — the promoted listings, in order.
//
// LIFECYCLE: createLive() provisions with Mux FIRST (after the
// eligibility checks, before any insert): the create call
// (createMuxLiveStreamLive) returns the stream key + playback id,
// the record is inserted 'provisioning', and recordProvisioning()
// immediately moves it to 'idle' with those seats persisted. If
// Mux is unconfigured or the call fails, createLive refuses and NO
// record is created — a live is never born stuck in 'provisioning'
// and never claims 'idle' without a real Mux stream behind it.
// Provisioned → 'idle' (ready; the seller can connect an encoder).
// Mux's webhooks then drive it: live_stream.active → 'active'
// (started_at stamped once; a re-connect after an idle re-opens the
// same record, clearing ended_at), live_stream.idle from active →
// 'ended' (ended_at), recording's video.asset.ready attaches the
// replay (recording asset + playback ids). The console's own reads
// NEVER invent a state Mux hasn't reported.
//
// ⚠️ THE STREAM KEY IS A CREDENTIAL. It is stored on the stream row
// and read by EXACTLY ONE function — getLiveIngest(), behind seller
// ownership — for the owning seller's ingest reveal. Every other
// read in this module selects an explicit column list that excludes
// stream_key, and no audit payload ever carries it.
//
// PROMOTION ELIGIBILITY (enforced at the write, on the storefront
// loader's OWN predicates — lib/sellers/storefront.ts leg A): the
// listing must be the seller's OWN, status 'approved', carry no
// suppression_reason, and its brand must not be opt-out-blocked
// (the brand gate's opt-out layer: an applied 'ever' opt-out
// refuses; an applied 'by_approval' opt-out refuses unless the
// seller holds the brand's approved authorization). A refusal names
// its reason. The PUBLIC read re-applies the same predicates, so a
// product suppressed after promotion stops rendering publicly.
// ---------------------------------------------------------------------------

import { brandGate } from "./brand-gate"
import { CARD_SQL, toProduct, type StorefrontProduct } from "./storefront"
import { writeSellerAudit } from "./audit"
import {
  MUX_INGEST_URL,
  createMuxLiveStreamLive,
  disableMuxLiveStreamLive,
  type MuxEvent,
  type ProvisionedStream,
} from "@/lib/streaming/mux"
import { resolveMuxApiCredentials } from "@/lib/streaming/mux-settings"
import { revalidatePath } from "next/cache"

/** Bust the public shop page's ISR entry when a seller's live state
 *  flips. /seller/[slug] carries a daily revalidate (long-lived edge
 *  cache, DB out of the per-view path); without this hook a go-live
 *  would wait on that TTL before the shop's LIVE billboard noticed.
 *  Best-effort: any failure leaves the daily TTL as the backstop —
 *  the same freshness floor every other shop surface lives with. */
async function bustSellerShopPage(c: any, sellerId: string) {
  try {
    const { rows } = await c.query(
      `SELECT slug FROM public.sellers WHERE id = $1::uuid LIMIT 1`,
      [sellerId],
    )
    const slug = rows[0]?.slug
    if (slug) {
      // Both public faces of the shop: the storefront (which carries
      // the live strip) and the dedicated live page.
      revalidatePath(`/seller/${slug}`, "page")
      revalidatePath(`/seller/${slug}/live`, "page")
    }
  } catch {
    /* non-fatal */
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */

export class LiveRefusal extends Error {
  status: number
  /** Stable, secret-free machine code (e.g. "mux_http_401") — the
   *  route serializes it alongside the message so a failure is
   *  diagnosable without ever exposing a credential or a response
   *  body (which carries the stream key). */
  code?: string
  constructor(message: string, status = 400, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

/**
 * Translate a Mux provisioning throw into an honest refusal. The
 * executor (lib/streaming/mux.ts) already throws stable, secret-free
 * codes — mux_create_failed:<http-status>, mux_create_network_error,
 * mux_create_invalid_response, mux_response_missing_id_or_stream_key
 * — and the previous code DISCARDED all of them behind one generic
 * 502, which made a credentials failure indistinguishable from a
 * Mux outage. The Mux HTTP status is not a secret and the response
 * body is never read into the message (it carries the stream key).
 */
function muxProvisioningRefusal(e: unknown): LiveRefusal {
  const msg = e instanceof Error ? e.message : ""
  const failed = /^mux_create_failed:(\d+)(?::\s*(.*))?$/.exec(msg)
  if (failed) {
    const status = failed[1]
    const detail = (failed[2] ?? "").trim()
    const suffix = detail ? ` Mux says: ${detail}` : ""
    if (status === "401") {
      return new LiveRefusal(
        `The streaming service rejected the platform's streaming credentials (Mux HTTP 401). The Mux token pair needs re-plugging — nothing was created.${suffix}`,
        502,
        "mux_http_401",
      )
    }
    if (status === "403") {
      return new LiveRefusal(
        `The streaming service refused the live creation (Mux HTTP 403) — the token pair lacks permission for live streams. Nothing was created.${suffix}`,
        502,
        "mux_http_403",
      )
    }
    return new LiveRefusal(
      `The streaming service refused the live creation (Mux HTTP ${status}). Nothing was created — please try again.${suffix}`,
      502,
      `mux_http_${status}`,
    )
  }
  if (msg === "mux_create_network_error") {
    return new LiveRefusal(
      "The streaming service couldn't be reached (network error). Nothing was created — please try again.",
      502,
      "mux_network_error",
    )
  }
  if (
    msg === "mux_create_invalid_response" ||
    msg === "mux_response_missing_id_or_stream_key"
  ) {
    return new LiveRefusal(
      "The streaming service answered, but its response was missing the stream details. Nothing was created — please try again.",
      502,
      "mux_invalid_response",
    )
  }
  return new LiveRefusal(
    "Your live couldn't be set up on the streaming service. Nothing was created — please try again.",
    502,
    "mux_provision_failed",
  )
}

/** Every column a non-ingest read may see — stream_key is NOT here. */
const STREAM_COLS = `
  id::text AS id, tenant_id::text AS tenant_id, seller_id::text AS seller_id,
  title, status, mux_live_stream_id, mux_playback_id,
  featured_listing_id::text AS featured_listing_id,
  recording_asset_id, recording_playback_id,
  created_at::text AS created_at, provisioned_at::text AS provisioned_at,
  started_at::text AS started_at, ended_at::text AS ended_at,
  replay_ready_at::text AS replay_ready_at, last_event_at::text AS last_event_at`

export interface LiveStreamRow {
  id: string
  tenant_id: string
  seller_id: string
  title: string
  status: "provisioning" | "idle" | "active" | "ended"
  mux_live_stream_id: string | null
  mux_playback_id: string | null
  /** The promoted listing currently featured on this live (20261176). */
  featured_listing_id: string | null
  recording_asset_id: string | null
  recording_playback_id: string | null
  created_at: string
  provisioned_at: string | null
  started_at: string | null
  ended_at: string | null
  replay_ready_at: string | null
  last_event_at: string | null
}

// ---------------------------------------------------------------------------
// Promotion eligibility — the storefront's predicates + the opt-out layer.
// ---------------------------------------------------------------------------

export type Eligibility =
  | { eligible: true }
  | { eligible: false; reason: string }

export async function checkPromotionEligibility(
  c: any,
  tenant: string,
  sellerId: string,
  listingId: string,
): Promise<Eligibility> {
  const res = await c.query(
    `SELECT sl.seller_id::text AS seller_id, sl.status, sl.suppression_reason,
            sl.product_id::text AS product_id, sl.brand AS listing_brand,
            ci.brand AS item_brand, ci.metadata->>'slug' AS item_slug
       FROM public.seller_listings sl
       LEFT JOIN public.commerce_catalog_items ci ON ci.id = sl.product_id
      WHERE sl.tenant_id = $1 AND sl.id = $2::uuid
      LIMIT 1`,
    [tenant, listingId],
  )
  const row = res.rows[0] as any
  if (!row) return { eligible: false, reason: "Listing not found." }
  if (String(row.seller_id) !== sellerId) {
    return { eligible: false, reason: "That listing belongs to another seller." }
  }
  if (String(row.status ?? "") !== "approved") {
    return {
      eligible: false,
      reason: `Listing is not approved (status: ${String(row.status ?? "unknown")}). Only approved listings can be promoted.`,
    }
  }
  if (String(row.suppression_reason ?? "").trim() !== "") {
    return {
      eligible: false,
      reason: `Listing is suppressed (${String(row.suppression_reason)}). Suppressed products cannot be promoted.`,
    }
  }
  // Renderability: the buyer watch page joins promotions to the catalog
  // item and drops anything unlinked or slug-less, so a listing with no
  // shop product would promote into an empty shelf — the seller would
  // think buyers see it and they never would. Refuse it here, with the
  // reason surfaced in the console picker, instead of silently showing
  // nothing on the watch page.
  if (!row.product_id || !String(row.item_slug ?? "").trim()) {
    return {
      eligible: false,
      reason: "That listing isn't linked to a shop product yet, so it can't be shown on a live.",
    }
  }
  const brandName = String(row.listing_brand ?? row.item_brand ?? "").trim()
  if (brandName) {
    const gate = await brandGate(c, tenant, sellerId, brandName)
    if (gate.optOut && !gate.allowed) {
      return {
        eligible: false,
        reason:
          gate.optOut.strength === "ever"
            ? `The brand “${brandName}” has opted out of the marketplace (applied opt-out: ever). Its products cannot be promoted.`
            : `The brand “${brandName}” allows sales by approval only (applied opt-out), and no approved authorization is on file. Its products cannot be promoted.`,
      }
    }
  }
  return { eligible: true }
}

/** The seller's listings with their live-promotion eligibility — the
 * console's picker reads exactly this (never a bare listing list). */
export async function listPromotableListings(
  c: any,
  tenant: string,
  sellerId: string,
): Promise<
  Array<{
    listingId: string
    title: string
    sku: string
    brand: string | null
    eligible: boolean
    reason: string | null
  }>
> {
  const res = await c.query(
    `SELECT sl.id::text AS id, sl.title, sl.sku, sl.brand
       FROM public.seller_listings sl
      WHERE sl.tenant_id = $1 AND sl.seller_id = $2::uuid
      ORDER BY sl.title ASC
      LIMIT 200`,
    [tenant, sellerId],
  )
  const out: Array<{
    listingId: string
    title: string
    sku: string
    brand: string | null
    eligible: boolean
    reason: string | null
  }> = []
  for (const r of res.rows as any[]) {
    const check = await checkPromotionEligibility(c, tenant, sellerId, String(r.id))
    out.push({
      listingId: String(r.id),
      title: String(r.title ?? r.sku ?? "Listing"),
      sku: String(r.sku ?? ""),
      brand: r.brand ? String(r.brand) : null,
      eligible: check.eligible,
      reason: check.eligible ? null : check.reason,
    })
  }
  return out
}

// ---------------------------------------------------------------------------
// The console acts.
// ---------------------------------------------------------------------------

export async function createLive(
  c: any,
  tenant: string,
  sellerId: string,
  input: { title: string; listingIds: string[] },
): Promise<LiveStreamRow> {
  const title = String(input.title ?? "").trim()
  if (!title) throw new LiveRefusal("A title is required for the live.")
  const listingIds = [...new Set((input.listingIds ?? []).map((x) => String(x)))]
  if (listingIds.length === 0) {
    throw new LiveRefusal("Pick at least one product to promote — a live promotes your listings.")
  }
  for (const listingId of listingIds) {
    const check = await checkPromotionEligibility(c, tenant, sellerId, listingId)
    if (!check.eligible) throw new LiveRefusal(check.reason)
  }
  // Provision with Mux BEFORE inserting: credentials resolve from
  // app_settings (mux.*) with the MUX_* env as fallback. Unconfigured
  // or a failed Mux call refuses the creation outright — no record is
  // written, so nothing can sit in 'provisioning' forever or claim
  // 'idle' without a real Mux stream behind it. The provisioned
  // stream key travels only into recordProvisioning()'s UPDATE —
  // never into the audit payload, a log, or any read in this module.
  const creds = await resolveMuxApiCredentials()
  if (!creds) {
    throw new LiveRefusal(
      "Streaming isn't connected yet — the platform's streaming account hasn't been plugged in, so a live can't be created.",
      503,
    )
  }
  let provisioned: ProvisionedStream
  try {
    provisioned = await createMuxLiveStreamLive(creds)
  } catch (e) {
    // Never a generic 502: the executor's status/code reaches the
    // seller, so a 401 (bad token pair) is distinguishable from a
    // Mux outage or a malformed response.
    throw muxProvisioningRefusal(e)
  }
  // The Mux stream now EXISTS. Every write below either completes
  // the record or the stream is disabled best-effort before the
  // failure propagates — a provisioned Mux stream is never left
  // orphaned, untied to any record a seller could reach.
  let stream: LiveStreamRow
  let bornId: string | null = null
  try {
    const ins = await c.query(
      `INSERT INTO public.seller_live_streams (tenant_id, seller_id, title)
       VALUES ($1, $2::uuid, $3)
       RETURNING ${STREAM_COLS}`,
      [tenant, sellerId, title],
    )
    const born = ins.rows[0] as LiveStreamRow
    bornId = born.id
    for (let i = 0; i < listingIds.length; i++) {
      await c.query(
        `INSERT INTO public.seller_live_promotions (tenant_id, live_stream_id, listing_id, sort_order)
         VALUES ($1, $2::uuid, $3::uuid, $4)`,
        [tenant, born.id, listingIds[i], i],
      )
    }
    const provisionedRow = await recordProvisioning(c, tenant, born.id, provisioned)
    if (!provisionedRow) {
      // The fresh row didn't take provisioning (its status moved
      // under us) — refuse; the catch below disables the stream.
      throw new LiveRefusal(
        "Streaming set up this live but its record couldn't be completed. Nothing is live — please try again.",
        502,
      )
    }
    stream = provisionedRow
  } catch (e) {
    // Remove the half-written record too (promotions cascade): a
    // failed creation must leave neither an orphaned stream on the
    // streaming service nor a row stuck in 'provisioning' forever.
    if (bornId) {
      await c
        .query(`DELETE FROM public.seller_live_streams WHERE tenant_id = $1 AND id = $2::uuid`, [
          tenant,
          bornId,
        ])
        .catch(() => {})
    }
    await disableMuxLiveStreamLive(creds, provisioned.muxLiveStreamId).catch(() => {})
    throw e
  }
  // Past the catch the record is complete and truthful ('idle', tied
  // to the live Mux stream); the audit write is bookkeeping over it —
  // its failure propagates but never disables a stream the record
  // legitimately owns.
  await writeSellerAudit(c, {
    tenantId: tenant,
    sellerId,
    actorType: "seller",
    action: "live.created",
    entityType: "seller_live_stream",
    entityId: stream.id,
    afterState: { title, promotedListings: listingIds.length, status: stream.status },
  })
  return stream
}

/**
 * Record Mux's provisioning response on the stream — the write
 * createLive() performs with createMuxLiveStreamLive()'s parsed
 * response, immediately after the insert. Guarded: only a
 * 'provisioning' row takes it (a second provisioning matches 0
 * rows and the caller hears 'already_provisioned').
 */
export async function recordProvisioning(
  c: any,
  tenant: string,
  liveId: string,
  parsed: ProvisionedStream,
): Promise<LiveStreamRow | null> {
  const res = await c.query(
    `UPDATE public.seller_live_streams
        SET mux_live_stream_id = $3, stream_key = $4, mux_playback_id = $5,
            status = 'idle', provisioned_at = now(), updated_at = now()
      WHERE tenant_id = $1 AND id = $2::uuid AND status = 'provisioning'
      RETURNING ${STREAM_COLS}`,
    [tenant, liveId, parsed.muxLiveStreamId, parsed.streamKey, parsed.playbackId],
  )
  return (res.rows[0] as LiveStreamRow) ?? null
}

/** Console list — the seller's own lives, newest first. NO key. */
export async function listLives(
  c: any,
  tenant: string,
  sellerId: string,
): Promise<Array<LiveStreamRow & { promotedCount: number }>> {
  const res = await c.query(
    `SELECT ${STREAM_COLS},
            (SELECT count(*)::int FROM public.seller_live_promotions p
              WHERE p.live_stream_id = s.id) AS promoted_count
       FROM public.seller_live_streams s
      WHERE s.tenant_id = $1 AND s.seller_id = $2::uuid
      ORDER BY s.created_at DESC
      LIMIT 50`,
    [tenant, sellerId],
  )
  return (res.rows as any[]).map((r) => ({
    ...(r as LiveStreamRow),
    promotedCount: Number(r.promoted_count ?? 0),
  }))
}

/** One live + its promoted listings (with each listing's CURRENT
 * eligibility, so a mid-flight suppression shows honestly). NO key. */
export async function getLive(
  c: any,
  tenant: string,
  sellerId: string,
  liveId: string,
): Promise<
  | (LiveStreamRow & {
      promotions: Array<{
        listingId: string
        title: string
        sortOrder: number
        eligibleNow: boolean
        reason: string | null
      }>
    })
  | null
> {
  const res = await c.query(
    `SELECT ${STREAM_COLS} FROM public.seller_live_streams s
      WHERE s.tenant_id = $1 AND s.seller_id = $2::uuid AND s.id = $3::uuid
      LIMIT 1`,
    [tenant, sellerId, liveId],
  )
  const stream = res.rows[0] as LiveStreamRow | undefined
  if (!stream) return null
  const promos = await c.query(
    `SELECT p.listing_id::text AS listing_id, p.sort_order, sl.title
       FROM public.seller_live_promotions p
       JOIN public.seller_listings sl ON sl.id = p.listing_id
      WHERE p.live_stream_id = $1::uuid
      ORDER BY p.sort_order ASC`,
    [liveId],
  )
  const promotions: Array<{
    listingId: string
    title: string
    sortOrder: number
    eligibleNow: boolean
    reason: string | null
  }> = []
  for (const p of promos.rows as any[]) {
    const check = await checkPromotionEligibility(c, tenant, sellerId, String(p.listing_id))
    promotions.push({
      listingId: String(p.listing_id),
      title: String(p.title ?? "Listing"),
      sortOrder: Number(p.sort_order ?? 0),
      eligibleNow: check.eligible,
      reason: check.eligible ? null : check.reason,
    })
  }
  return { ...stream, promotions }
}

/**
 * ⚠️ THE ONLY STREAM-KEY READ IN THE PLATFORM. Owner-only by SQL
 * (tenant + seller + id predicates in the statement); every other
 * read in this module never selects the column. Returns null when
 * the live isn't the seller's (the route answers 404, the same as a
 * nonexistent live).
 */
export async function getLiveIngest(
  c: any,
  tenant: string,
  sellerId: string,
  liveId: string,
): Promise<{ rtmpUrl: string; streamKey: string; status: string } | null> {
  const res = await c.query(
    `SELECT stream_key, status FROM public.seller_live_streams
      WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = $3::uuid
      LIMIT 1`,
    [tenant, sellerId, liveId],
  )
  const row = res.rows[0] as any
  if (!row || !row.stream_key) return null
  return { rtmpUrl: MUX_INGEST_URL, streamKey: String(row.stream_key), status: String(row.status) }
}

/** The seller's own end act: the record closes now. (The route
 * pairs this with the Mux disable call — the recorded state is the
 * platform's truth either way, so a failed disable never un-ends
 * the record.) */
export async function endLive(
  c: any,
  tenant: string,
  sellerId: string,
  liveId: string,
): Promise<LiveStreamRow | null> {
  const res = await c.query(
    `UPDATE public.seller_live_streams
        SET status = 'ended', ended_at = now(), updated_at = now()
      WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = $3::uuid
        AND status IN ('provisioning', 'idle', 'active')
      RETURNING ${STREAM_COLS}`,
    [tenant, sellerId, liveId],
  )
  const stream = (res.rows[0] as LiveStreamRow) ?? null
  if (stream) {
    await writeSellerAudit(c, {
      tenantId: tenant,
      sellerId,
      actorType: "seller",
      action: "live.ended",
      entityType: "seller_live_stream",
      entityId: stream.id,
      afterState: { status: "ended", endedBy: "seller" },
    })
    await bustSellerShopPage(c, sellerId)
  }
  return stream
}

// ---------------------------------------------------------------------------
// The webhook record acts — the states Mux reports, applied verbatim.
// ---------------------------------------------------------------------------

export type ApplyEventResult =
  | { matched: true; streamId: string; status: string }
  | { matched: false }

export async function applyMuxEvent(c: any, event: MuxEvent): Promise<ApplyEventResult> {
  if (event.type === "other") return { matched: false }
  const muxId = event.muxLiveStreamId
  if (!muxId) return { matched: false }
  const found = await c.query(
    `SELECT id::text AS id, status, seller_id::text AS seller_id FROM public.seller_live_streams
      WHERE mux_live_stream_id = $1 LIMIT 1`,
    [muxId],
  )
  const stream = found.rows[0] as any
  if (!stream) return { matched: false }
  const id = String(stream.id)
  const current = String(stream.status)

  const stamp = async (sets: string, params: unknown[]) => {
    const res = await c.query(
      `UPDATE public.seller_live_streams
          SET ${sets}, last_event_at = now(), updated_at = now()
        WHERE id = $1::uuid
        RETURNING status`,
      [id, ...params],
    )
    return String(res.rows[0]?.status ?? current)
  }

  switch (event.type) {
    case "live_stream.active": {
      const status = await stamp(
        `status = 'active', started_at = COALESCE(started_at, now()), ended_at = NULL`,
        [],
      )
      await bustSellerShopPage(c, String(stream.seller_id))
      return { matched: true, streamId: id, status }
    }
    case "live_stream.idle":
      if (current === "active") {
        const status = await stamp(`status = 'ended', ended_at = now()`, [])
        await bustSellerShopPage(c, String(stream.seller_id))
        return { matched: true, streamId: id, status }
      }
      return { matched: true, streamId: id, status: await stamp(`status = status`, []) }
    case "live_stream.disconnected":
    case "live_stream.recording_completed":
      return { matched: true, streamId: id, status: await stamp(`status = status`, []) }
    case "live_stream.deleted":
      if (current !== "ended") {
        const status = await stamp(`status = 'ended', ended_at = now()`, [])
        await bustSellerShopPage(c, String(stream.seller_id))
        return { matched: true, streamId: id, status }
      }
      return { matched: true, streamId: id, status: current }
    case "asset.ready": {
      const res = await c.query(
        `UPDATE public.seller_live_streams
            SET recording_asset_id = $2, recording_playback_id = $3,
                replay_ready_at = now(), last_event_at = now(), updated_at = now()
          WHERE id = $1::uuid
          RETURNING status`,
        [id, event.assetId || null, event.playbackId],
      )
      return { matched: true, streamId: id, status: String(res.rows[0]?.status ?? current) }
    }
  }
}

// ---------------------------------------------------------------------------
// The public face reads — for /seller/[slug]. Predicates are leg A's,
// re-applied at read: a promoted product renders publicly only while
// its listing is still approved and non-suppressed.
// ---------------------------------------------------------------------------

export interface PublicLive {
  id: string
  title: string
  playbackId: string
  startedAt: string | null
  endedAt: string | null
  products: StorefrontProduct[]
}

async function promotedProducts(
  c: any,
  tenant: string,
  liveId: string,
): Promise<StorefrontProduct[]> {
  const res = await c.query(
    `${CARD_SQL}
       JOIN public.seller_listings sl ON sl.product_id = ci.id
       JOIN public.seller_live_promotions lp ON lp.listing_id = sl.id
      WHERE lp.live_stream_id = $2::uuid
        AND sl.tenant_id = $1
        AND sl.status = 'approved'
        AND COALESCE(sl.suppression_reason, '') = ''
        AND ci.tenant_id = $1
        AND ci.metadata->>'slug' IS NOT NULL AND ci.metadata->>'slug' <> ''
      ORDER BY CASE WHEN lp.listing_id = (SELECT featured_listing_id FROM public.seller_live_streams WHERE id = $2::uuid)
                      THEN 0 ELSE 1 END,
               lp.sort_order ASC`,
    [tenant, liveId],
  )
  return (res.rows as any[]).map(toProduct)
}

/**
 * Feature a promoted product mid-live (TikTok Shop style switcher):
 * the listing must be one of this live's promotions, and the live
 * must be the seller's own. Passing null clears the feature. The
 * watch page orders the featured product first, so buyers see the
 * switch the moment it lands.
 */
export async function setFeaturedLiveProduct(
  c: any,
  tenant: string,
  sellerId: string,
  liveId: string,
  listingId: string | null,
): Promise<LiveStreamRow | null> {
  const own = await c.query(
    `SELECT id FROM public.seller_live_streams
      WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = $3::uuid LIMIT 1`,
    [tenant, sellerId, liveId],
  )
  if (!own.rows[0]) return null
  if (listingId) {
    const promo = await c.query(
      `SELECT 1 FROM public.seller_live_promotions
        WHERE live_stream_id = $1::uuid AND listing_id = $2::uuid LIMIT 1`,
      [liveId, listingId],
    )
    if (!promo.rows[0]) throw new LiveRefusal("That product isn't promoted on this live.", 422)
  }
  const res = await c.query(
    `UPDATE public.seller_live_streams
        SET featured_listing_id = $4::uuid
      WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = $3::uuid
      RETURNING ${STREAM_COLS}`,
    [tenant, sellerId, liveId, listingId],
  )
  return (res.rows[0] as LiveStreamRow) ?? null
}

/** How long a finished live's replay stays visible on the seller's
 *  shop page after the stream ends (owner directive 2026-10-21: the
 *  videos and sessions stay visible for days after the live — a
 *  production rule, not a design choice). One constant, one place:
 *  change the number here and every shop page follows. */
export const REPLAY_VISIBILITY_DAYS = 30

export interface SellerLiveFace {
  active: PublicLive | null
  /** The seller's next prepared stream (status 'idle' — created and
   *  provisioned, not yet live). The streams table carries no
   *  scheduled-start column, so this is title-only. */
  next: { id: string; title: string } | null
  /** Ended streams with a ready recording, newest first, INSIDE the
   *  visibility window — older replays roll off the page on their
   *  own. Capped at 2 for the shop layout (feature + side cards). */
  replays: PublicLive[]
  /** Back-compat: the newest in-window replay (replays[0]). */
  replay: PublicLive | null
}

export async function loadSellerLiveFace(
  c: any,
  tenant: string,
  sellerId: string,
): Promise<SellerLiveFace> {
  const activeRes = await c.query(
    `SELECT id::text AS id, title, mux_playback_id, started_at::text AS started_at
       FROM public.seller_live_streams
      WHERE tenant_id = $1 AND seller_id = $2::uuid
        AND status = 'active' AND mux_playback_id IS NOT NULL
      ORDER BY started_at DESC NULLS LAST, created_at DESC
      LIMIT 1`,
    [tenant, sellerId],
  )
  let active: PublicLive | null = null
  const a = activeRes.rows[0] as any
  if (a) {
    active = {
      id: String(a.id),
      title: String(a.title),
      playbackId: String(a.mux_playback_id),
      startedAt: a.started_at ? String(a.started_at) : null,
      endedAt: null,
      products: await promotedProducts(c, tenant, String(a.id)),
    }
  }

  const nextRes = await c.query(
    `SELECT id::text AS id, title
       FROM public.seller_live_streams
      WHERE tenant_id = $1 AND seller_id = $2::uuid
        AND status = 'idle'
      ORDER BY created_at DESC
      LIMIT 1`,
    [tenant, sellerId],
  )
  const nx = nextRes.rows[0] as any
  const next = nx ? { id: String(nx.id), title: String(nx.title) } : null

  const replayRes = await c.query(
    `SELECT id::text AS id, title, recording_playback_id,
            started_at::text AS started_at, ended_at::text AS ended_at
       FROM public.seller_live_streams
      WHERE tenant_id = $1 AND seller_id = $2::uuid
        AND status = 'ended' AND recording_playback_id IS NOT NULL
        AND ($3::uuid IS NULL OR id <> $3::uuid)
        AND COALESCE(ended_at, created_at) >= now() - make_interval(days => $4::int)
      ORDER BY ended_at DESC NULLS LAST, created_at DESC
      LIMIT 2`,
    [tenant, sellerId, active?.id ?? null, REPLAY_VISIBILITY_DAYS],
  )
  const replays: PublicLive[] = []
  for (const r of replayRes.rows as any[]) {
    replays.push({
      id: String(r.id),
      title: String(r.title),
      playbackId: String(r.recording_playback_id),
      startedAt: r.started_at ? String(r.started_at) : null,
      endedAt: r.ended_at ? String(r.ended_at) : null,
      products: await promotedProducts(c, tenant, String(r.id)),
    })
  }
  return { active, next, replays, replay: replays[0] ?? null }
}
