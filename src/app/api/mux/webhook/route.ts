import { NextRequest, NextResponse } from "next/server"
import { withPg } from "@/lib/crm/enterprise"
import { verifyMuxWebhook } from "@/lib/mux"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// POST /api/mux/webhook — Mux event deliveries (configure this URL in
// the Mux dashboard; the webhook secret lives in MUX_WEBHOOK_SECRET).
//
// Signature-verified before anything is read. Two stores complete here:
//   · lms.mux_video_assets — lesson uploads: upload.asset_created
//     links the asset; asset.ready stamps playback id + duration.
//   · clinical.consult_recordings — consult recordings ingested at
//     Zoom's recording.completed: asset.ready stamps playback id +
//     duration, resolved by the asset's passthrough (consult:<id>).
// asset.errored marks whichever store holds the asset.
//
// Unmatched events answer 200 (they are not errors and must not drive
// Mux retries); a database failure answers 500 so Mux retries.

interface MuxEventData {
  id?: string
  status?: string
  duration?: number
  passthrough?: string
  playback_ids?: { id: string; policy: string }[]
  asset_id?: string
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text()
  if (!verifyMuxWebhook(rawBody, req.headers.get("mux-signature"))) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 })
  }
  let event: { type?: string; data?: MuxEventData }
  try {
    event = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ error: "Invalid payload." }, { status: 400 })
  }
  const type = event.type || ""
  const data = event.data || {}

  try {
    const matched = await withPg(async (client) => {
      if (type === "video.upload.asset_created" && data.id && data.asset_id) {
        const r = await client.query(
          `UPDATE lms.mux_video_assets
              SET mux_asset_id = $2, status = 'preparing', updated_at = now()
            WHERE mux_upload_id = $1`,
          [data.id, data.asset_id],
        )
        const s = await client.query(
          `UPDATE public.seller_shop_videos
              SET mux_asset_id = $2, status = 'preparing'
            WHERE mux_upload_id = $1`,
          [data.id, data.asset_id],
        )
        return (r.rowCount ?? 0) + (s.rowCount ?? 0) > 0
      }
      if (type === "video.asset.ready" && data.id) {
        const playbackId = data.playback_ids?.[0]?.id ?? null
        const duration = typeof data.duration === "number" ? data.duration : null
        const passthrough = data.passthrough || ""
        if (passthrough.startsWith("consult:")) {
          const r = await client.query(
            `UPDATE clinical.consult_recordings
                SET mux_playback_id = $2, duration_seconds = $3,
                    status = 'ready', updated_at = now()
              WHERE mux_asset_id = $1`,
            [data.id, playbackId, duration],
          )
          return (r.rowCount ?? 0) > 0
        }
        if (passthrough.startsWith("shopvideo:")) {
          const r = await client.query(
            `UPDATE public.seller_shop_videos
                SET playback_id = $2, status = 'ready'
              WHERE mux_asset_id = $1`,
            [data.id, playbackId],
          )
          return (r.rowCount ?? 0) > 0
        }
        const r = await client.query(
          `UPDATE lms.mux_video_assets
              SET mux_playback_id = $2, duration_seconds = $3,
                  status = 'ready', updated_at = now()
            WHERE mux_asset_id = $1`,
          [data.id, playbackId, duration],
        )
        return (r.rowCount ?? 0) > 0
      }
      if (type === "video.asset.errored" && data.id) {
        const a = await client.query(
          `UPDATE lms.mux_video_assets SET status = 'errored', updated_at = now()
            WHERE mux_asset_id = $1`,
          [data.id],
        )
        const b = await client.query(
          `UPDATE clinical.consult_recordings SET status = 'errored', updated_at = now()
            WHERE mux_asset_id = $1`,
          [data.id],
        )
        const s = await client.query(
          `UPDATE public.seller_shop_videos SET status = 'errored'
            WHERE mux_asset_id = $1`,
          [data.id],
        )
        return (a.rowCount ?? 0) + (b.rowCount ?? 0) + (s.rowCount ?? 0) > 0
      }
      return false
    })
    return NextResponse.json({ ok: true, matched: matched ?? false })
  } catch (e) {
    console.error("[mux/webhook]", e)
    return NextResponse.json({ error: "Webhook processing failed." }, { status: 500 })
  }
}
