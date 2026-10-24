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
// LIFECYCLE (owner pivot 2026-10-24): LiveKit is the video path —
// one room per stream, room name = the stream id, so createLive()
// needs no external provisioning: the record is inserted
// 'provisioning' and immediately moved to 'idle' (ready; the seller
// publishes from the console over WebRTC). Mux survives only as a
// legacy best-effort: when its credentials resolve and provisioning
// succeeds, the Mux seats are recorded exactly as before; a Mux
// failure no longer refuses the creation. A live is never born stuck
// in 'provisioning'. The seller's publisher-token request flips the
// row to 'active' (started_at stamped once; a re-publish after an
// idle re-opens the same record, clearing ended_at); legacy Mux
// webhooks still drive Mux-seated rows (live_stream.active →
// 'active', live_stream.idle from active → 'ended', recording's
// video.asset.ready attaches the replay). The console's own reads
// NEVER invent a state the record doesn't carry.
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
// Video provider — owner ruling 2026-10-24: LiveKit is an OPTION, not
// the only path. The seller picks one provider for her own lives:
//   livekit — the platform's LiveKit rooms (the shipped path; also the
//     default for every seller who never picks, so nothing regresses).
//   webrtc  — standard browser WebRTC, NO SFU: the seller publishes
//     from her own browser via getUserMedia. This is NOT LiveKit
//     relabelled — LiveKit IS a WebRTC SFU, this path has no relay,
//     so viewers cannot be handed a relayed stream; the watch/feed
//     surfaces say so instead of faking one.
//   bitmovin — the Bitmovin player over a seller-supplied HLS/DASH
//     stream URL. The URL is the seller's own origin; when none is
//     configured the surfaces show a not-configured state, never a
//     fake stream and never a placeholder URL.
// The choice lives in seller_live_settings (migration 20261180), one
// row per seller, read at render time by the feed + watch page (LEFT
// JOIN — no row means 'livekit'). A seller's choice governs her
// lives; there is no per-live provider column to drift from it.
// ---------------------------------------------------------------------------

export const VIDEO_PROVIDERS = ["livekit", "webrtc", "bitmovin"] as const
export type VideoProvider = (typeof VIDEO_PROVIDERS)[number]

export const VIDEO_PROVIDER_LABELS: Record<VideoProvider, string> = {
  livekit: "LiveKit",
  webrtc: "Standard WebRTC (no relay server)",
  bitmovin: "Bitmovin player (your own stream URL)",
}

export function parseVideoProvider(v: unknown): VideoProvider | null {
  return typeof v === "string" && (VIDEO_PROVIDERS as readonly string[]).includes(v)
    ? (v as VideoProvider)
    : null
}

/** A seller-supplied stream URL, or null. Bitmovin only: must be an
 *  https URL the seller herself entered — the app never invents one,
 *  and a stored value that fails this check reads as "not configured"
 *  rather than rendering as a stream. */
export function parseStreamUrl(v: unknown): string | null {
  if (typeof v !== "string") return null
  const url = v.trim()
  if (!url || url.length > 2048 || /\s/.test(url)) return null
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (parsed.protocol !== "https:") return null
  return url
}

export interface LiveSettings {
  videoProvider: VideoProvider
  /** The seller's Bitmovin stream URL, or null when none is set. */
  streamUrl: string | null
}

export const DEFAULT_LIVE_SETTINGS: LiveSettings = {
  videoProvider: "livekit",
  streamUrl: null,
}

/** The seller's live settings, or the default when she never picked
 *  (no row = LiveKit — the shipped path, unchanged). */
export async function getLiveSettings(
  c: any,
  tenant: string,
  sellerId: string,
): Promise<LiveSettings> {
  const res = await c.query(
    `SELECT video_provider, stream_url FROM public.seller_live_settings
      WHERE tenant_id = $1 AND seller_id = $2::uuid LIMIT 1`,
    [tenant, sellerId],
  )
  const row = res.rows[0] as any
  if (!row) return { ...DEFAULT_LIVE_SETTINGS }
  return {
    videoProvider: parseVideoProvider(row.video_provider) ?? "livekit",
    streamUrl: parseStreamUrl(row.stream_url),
  }
}

/** Upsert the seller's choice. A stream URL is stored ONLY for the
 *  Bitmovin provider (a stale URL under another provider must never
 *  render); any other provider clears it. */
export async function setLiveSettings(
  c: any,
  tenant: string,
  sellerId: string,
  input: { videoProvider: VideoProvider; streamUrl: string | null },
): Promise<LiveSettings> {
  const streamUrl = input.videoProvider === "bitmovin" ? parseStreamUrl(input.streamUrl) : null
  const res = await c.query(
    `INSERT INTO public.seller_live_settings (tenant_id, seller_id, video_provider, stream_url, updated_at)
     VALUES ($1, $2::uuid, $3, $4, now())
     ON CONFLICT (seller_id) DO UPDATE
       SET tenant_id = EXCLUDED.tenant_id, video_provider = EXCLUDED.video_provider,
           stream_url = EXCLUDED.stream_url, updated_at = now()
     RETURNING video_provider, stream_url`,
    [tenant, sellerId, input.videoProvider, streamUrl],
  )
  const row = res.rows[0] as any
  return {
    videoProvider: parseVideoProvider(row?.video_provider) ?? "livekit",
    streamUrl: parseStreamUrl(row?.stream_url),
  }
}

/** The provider governing one live stream (its seller's settings),
 *  for the LiveKit token endpoint: a LiveKit token must never be
 *  minted for a live whose seller chose another provider. Returns
 *  null when the live does not exist. */
export async function getLiveVideoProvider(
  c: any,
  liveId: string,
): Promise<(LiveSettings & { sellerId: string }) | null> {
  const res = await c.query(
    `SELECT s.seller_id::text AS seller_id, ls.video_provider, ls.stream_url
       FROM public.seller_live_streams s
       LEFT JOIN public.seller_live_settings ls ON ls.seller_id = s.seller_id
      WHERE s.id = $1::uuid LIMIT 1`,
    [liveId],
  )
  const row = res.rows[0] as any
  if (!row) return null
  return {
    sellerId: String(row.seller_id),
    videoProvider: parseVideoProvider(row.video_provider) ?? "livekit",
    streamUrl: parseStreamUrl(row.stream_url),
  }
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
  // VIDEO PROVIDER, owner pivot 2026-10-24: LiveKit is the live
  // video path — one room per stream, room name = the stream id, so
  // creation needs NO external provisioning call at all and succeeds
  // with Mux absent. Mux stays as a LEGACY best-effort only: when
  // its credentials resolve AND provisioning succeeds, the record
  // carries the Mux seats exactly as before (replays + the old watch
  // path keep working); when Mux is unconfigured or its call fails,
  // creation still succeeds as a LiveKit-only live ('idle', mux
  // fields null) instead of refusing — the free-plan 401 that used
  // to block every creation is logged (status code only, never a
  // body or credential) and does not block the seller. The seller
  // goes live by publishing from the console over WebRTC
  // (POST /api/livekit/token, role publisher), which flips the row
  // to 'active' — the record is the truth, never a Mux webhook.
  // The Mux stream key, when one exists, travels only into
  // recordProvisioning()'s UPDATE — never into the audit payload,
  // a log, or any read in this module.
  let provisioned: ProvisionedStream | null = null
  const creds = await resolveMuxApiCredentials().catch(() => null)
  if (creds) {
    try {
      provisioned = await createMuxLiveStreamLive(creds)
    } catch (e) {
      console.warn(
        "[live] Mux provisioning failed, continuing LiveKit-only:",
        e instanceof Error ? e.message.replace(/:.*$/, "") : "mux_provision_failed",
      )
      provisioned = null
    }
  }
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
    if (provisioned) {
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
    } else {
      // LiveKit-only: the room is the stream id, so 'idle' is already
      // fully provisioned — nothing external to wait on.
      const idle = await c.query(
        `UPDATE public.seller_live_streams
            SET status = 'idle', provisioned_at = now(), updated_at = now()
          WHERE tenant_id = $1 AND id = $2::uuid AND status = 'provisioning'
          RETURNING ${STREAM_COLS}`,
        [tenant, born.id],
      )
      if (!idle.rows[0]) {
        throw new LiveRefusal(
          "This live's record couldn't be completed. Nothing is live — please try again.",
          502,
        )
      }
      stream = idle.rows[0] as LiveStreamRow
    }
  } catch (e) {
    // Remove the half-written record too (promotions cascade): a
    // failed creation leaves neither an orphaned stream on the
    // streaming service nor a row stuck in 'provisioning' forever.
    if (bornId) {
      await c
        .query(`DELETE FROM public.seller_live_streams WHERE tenant_id = $1 AND id = $2::uuid`, [
          tenant,
          bornId,
        ])
        .catch(() => {})
    }
    if (provisioned && creds) {
      await disableMuxLiveStreamLive(creds, provisioned.muxLiveStreamId).catch(() => {})
    }
    throw e
  }
  // Past the catch the record is complete and truthful ('idle'); the
  // audit write is bookkeeping over it — its failure propagates but
  // never disables a stream the record legitimately owns.
  await writeSellerAudit(c, {
    tenantId: tenant,
    sellerId,
    actorType: "seller",
    action: "live.created",
    entityType: "seller_live_stream",
    entityId: stream.id,
    afterState: {
      title,
      promotedListings: listingIds.length,
      status: stream.status,
      // The seller's chosen provider governs the live; a legacy Mux
      // seat, when one was provisioned, is a recording seat only.
      videoProvider: (await getLiveSettings(c, tenant, sellerId).catch(() => DEFAULT_LIVE_SETTINGS))
        .videoProvider,
    },
  })
  return stream
}

/**
 * The seller's own go-live act for a LiveKit live: 'idle' → 'active'
 * with started_at stamped once. Called by the publisher token
 * endpoint when the owning seller requests a publisher token, so the
 * moment the seller's browser joins the room the row is live — the
 * discovery feed and the watch page read this row, never a webhook.
 * A re-publish after an end does NOT resurrect an 'ended' row.
 */
export async function startLive(
  c: any,
  tenant: string,
  sellerId: string,
  liveId: string,
): Promise<LiveStreamRow | null> {
  const res = await c.query(
    `UPDATE public.seller_live_streams
        SET status = 'active', started_at = COALESCE(started_at, now()),
            ended_at = NULL, updated_at = now()
      WHERE tenant_id = $1 AND seller_id = $2::uuid AND id = $3::uuid
        AND status IN ('idle', 'active')
      RETURNING ${STREAM_COLS}`,
    [tenant, sellerId, liveId],
  )
  const stream = (res.rows[0] as LiveStreamRow) ?? null
  if (stream) {
    // The audit names the provider the seller actually chose, not a
    // hardcoded one — a WebRTC/Bitmovin go-live must not be logged
    // as a LiveKit start.
    const settings = await getLiveSettings(c, tenant, sellerId).catch(() => DEFAULT_LIVE_SETTINGS)
    await writeSellerAudit(c, {
      tenantId: tenant,
      sellerId,
      actorType: "seller",
      action: "live.started",
      entityType: "seller_live_stream",
      entityId: stream.id,
      afterState: { status: "active", videoProvider: settings.videoProvider },
    })
    await bustSellerShopPage(c, sellerId)
  }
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
  /** Mux playback id, or null for a LiveKit-only live (viewers join
   *  the LiveKit room named by the live id instead). */
  playbackId: string | null
  startedAt: string | null
  endedAt: string | null
  /** The seller's chosen video provider (livekit when she never
   *  picked) + her Bitmovin stream URL, if any. The watch page
   *  renders its stage from these, never from a guess. */
  videoProvider: VideoProvider
  streamUrl: string | null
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
    `SELECT s.id::text AS id, s.title, s.mux_playback_id, s.started_at::text AS started_at,
            ls.video_provider, ls.stream_url
       FROM public.seller_live_streams s
       LEFT JOIN public.seller_live_settings ls ON ls.seller_id = s.seller_id
      WHERE s.tenant_id = $1 AND s.seller_id = $2::uuid
        AND s.status = 'active'
      ORDER BY s.started_at DESC NULLS LAST, s.created_at DESC
      LIMIT 1`,
    [tenant, sellerId],
  )
  let active: PublicLive | null = null
  const a = activeRes.rows[0] as any
  if (a) {
    active = {
      id: String(a.id),
      title: String(a.title),
      playbackId: a.mux_playback_id ? String(a.mux_playback_id) : null,
      startedAt: a.started_at ? String(a.started_at) : null,
      endedAt: null,
      videoProvider: parseVideoProvider(a.video_provider) ?? "livekit",
      streamUrl: parseStreamUrl(a.stream_url),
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
    `SELECT s.id::text AS id, s.title, s.recording_playback_id,
            s.started_at::text AS started_at, s.ended_at::text AS ended_at,
            ls.video_provider, ls.stream_url
       FROM public.seller_live_streams s
       LEFT JOIN public.seller_live_settings ls ON ls.seller_id = s.seller_id
      WHERE s.tenant_id = $1 AND s.seller_id = $2::uuid
        AND s.status = 'ended' AND s.recording_playback_id IS NOT NULL
        AND ($3::uuid IS NULL OR s.id <> $3::uuid)
        AND COALESCE(s.ended_at, s.created_at) >= now() - make_interval(days => $4::int)
      ORDER BY s.ended_at DESC NULLS LAST, s.created_at DESC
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
      // Replays play their recording, not the live provider — but the
      // fields ride along so the watch page never has to guess.
      videoProvider: parseVideoProvider(r.video_provider) ?? "livekit",
      streamUrl: parseStreamUrl(r.stream_url),
      products: await promotedProducts(c, tenant, String(r.id)),
    })
  }
  return { active, next, replays, replay: replays[0] ?? null }
}

// ---------------------------------------------------------------------------
// The discovery feed — GET /api/live + /live. EXACTLY the sellers
// currently live: status = 'active', seller approved (the same public
// gate as the shop page), nothing else — no 'idle' prepared streams,
// no 'ended' rows, no unapproved sellers. Each card carries the
// seller, the featured product FIRST (featured_listing_id wins over
// sort order, via promotedProducts' own ordering), and the rest of
// the promoted shelf. Viewer counts are NOT in this payload: they
// come from Supabase Realtime presence on the watch path, never
// from polling this feed.
// ---------------------------------------------------------------------------

export interface LiveFeedItem {
  liveId: string
  title: string
  /** Mux playback id, or null for a LiveKit-only live. */
  playbackId: string | null
  startedAt: string | null
  /** The seller's chosen video provider (livekit when she never
   *  picked) + her Bitmovin stream URL, if any — the feed card
   *  renders its video from these. */
  videoProvider: VideoProvider
  streamUrl: string | null
  seller: { id: string; slug: string; displayName: string }
  featuredProduct: StorefrontProduct | null
  products: StorefrontProduct[]
}

export async function listLiveFeed(c: any, tenant: string): Promise<LiveFeedItem[]> {
  const res = await c.query(
    `SELECT s.id::text AS live_id, s.title, s.mux_playback_id,
            s.started_at::text AS started_at,
            s.seller_id::text AS seller_id, sel.slug AS seller_slug,
            sel.display_name AS seller_display_name,
            ls.video_provider, ls.stream_url
       FROM public.seller_live_streams s
       JOIN public.sellers sel ON sel.id = s.seller_id
       LEFT JOIN public.seller_live_settings ls ON ls.seller_id = s.seller_id
      WHERE s.tenant_id = $1 AND sel.tenant_id = $1
        AND s.status = 'active' AND sel.status = 'approved'
      ORDER BY s.started_at DESC NULLS LAST, s.created_at DESC
      LIMIT 100`,
    [tenant],
  )
  const items: LiveFeedItem[] = []
  for (const r of res.rows as any[]) {
    const products = await promotedProducts(c, tenant, String(r.live_id))
    items.push({
      liveId: String(r.live_id),
      title: String(r.title),
      playbackId: r.mux_playback_id ? String(r.mux_playback_id) : null,
      startedAt: r.started_at ? String(r.started_at) : null,
      videoProvider: parseVideoProvider(r.video_provider) ?? "livekit",
      streamUrl: parseStreamUrl(r.stream_url),
      seller: {
        id: String(r.seller_id),
        slug: String(r.seller_slug),
        displayName: String(r.seller_display_name ?? r.seller_slug),
      },
      featuredProduct: products[0] ?? null,
      products,
    })
  }
  return items
}
