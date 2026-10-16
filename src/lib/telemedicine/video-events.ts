import "server-only"
import { createHmac, timingSafeEqual } from "node:crypto"
import type pg from "pg"
import {
  writeTelemedAudit,
  requestIp,
  requestUserAgent,
} from "@/lib/telemedicine/audit"
import { createMuxAssetFromUrl, muxConfig } from "@/lib/mux"

// ============================================================================
// telemedicine/video-events.ts — §2.4.2 THE VIDEO EVENTS LEG: Zoom
// event subscriptions (webhooks) for the §2.4.1 video provider plug.
//
// SUNNY'S SETUP (live, 2026-10-14 ~19:04 CDT): the tenant's Zoom
// Server-to-Server OAuth app carries an Event Subscriptions feature.
// Zoom validates the subscription's endpoint URL by challenge-
// response and signs every delivery with the subscription's Secret
// Token. §2.4.2 was census-closed by the plug build as "consultation
// events ride telemed_audit_log" — this leg is the real inbound
// source those events arrive through: POST /api/telemed/video/events
// (src/app/api/telemed/video/events/route.ts).
//
// THE FOURTH CREDENTIAL (migration 20261066, created live; .sql is
// the record): the subscription Secret Token is NOT part of the
// Server-to-Server OAuth minting set — Zoom issues it per
// subscription in the app console. It rides telemed_video_settings
// as zoom_webhook_secret_token under the plug's write-only
// discipline (the settings face/route in video.ts carry it: GET
// returns configured + last-4 mask only, blank-keeps on save,
// cleared with the row; audit payloads name the field, never the
// value). Google Meet has NO equivalent subscription in this leg —
// the token and this endpoint are Zoom-scoped, and the face says so.
//
// TENANT RESOLUTION: a delivery carries no tenant in its URL. The
// token IS the tenant's identity here: the candidates are every
// tenant whose settings row is provider zoom + enabled + carries a
// token, and a delivery belongs to the candidate whose token
// VERIFIES its signature. Events never cross tenants — a session is
// only ever matched inside the verified tenant. The CRC validation
// request carries no signature, so it can only be answered when
// exactly ONE candidate exists; with more, the endpoint refuses
// (503) rather than guessing which tenant is validating.
//
// VERIFICATION (Zoom's published scheme, implemented exactly):
//   · CRC — on event endpoint.url_validation, answer
//     { plainToken, encryptedToken } where encryptedToken is the
//     HMAC-SHA256 hex digest of plainToken keyed by the token.
//   · Events — header x-zm-signature must equal
//     'v0=' + HMAC-SHA256 hex of `v0:{x-zm-request-timestamp}:{raw
//     body}` keyed by the token, compared in constant time. A
//     delivery that verifies against NO candidate is refused 403
//     and NOTHING is recorded. No token configured anywhere → 503
//     (the B14 inbound precedent: unconfigured is an honest refusal,
//     never a silent drop).
//
// EVENT HANDLING — meeting.started / meeting.ended stamp the
// session they name (matched by the recorded video_meeting_id, in
// the verified tenant, provider zoom): video_started_at /
// video_ended_at (20261066), first-stamp-wins so a redelivery never
// rewrites history. recording.completed records the FACT on the
// audit trail only — the recording's download/play URLs are bearer
// credentials and stay OUT of details (the video.ts discipline).
// Every recorded event writes a telemed_audit_log row with actor
// zoom_webhook (admitted to the actor_type CHECK by 20261066).
// An event naming no recorded meeting records NOTHING — no session
// write, no audit row — and the route still answers 200 (Zoom
// retries non-200s; an unmatched delivery is not an error).
// Events outside the handled set are acknowledged the same way.
//
// NO live Zoom call is made by any code in this leg: deliveries are
// inbound only, and the CRC answer is computed locally.
// ============================================================================

export interface ZoomWebhookCandidate {
  tenantId: string
  secretToken: string
}

/** Tenants whose Zoom event subscription could have sent a delivery:
 *  provider zoom, the plug enabled, a token plugged in. */
export async function listZoomWebhookCandidates(
  client: pg.Client,
): Promise<ZoomWebhookCandidate[]> {
  const res = await client.query(
    `SELECT tenant_id::text AS tenant_id, zoom_webhook_secret_token
       FROM clinical.telemed_video_settings
      WHERE provider = 'zoom'
        AND is_enabled = true
        AND zoom_webhook_secret_token IS NOT NULL
        AND btrim(zoom_webhook_secret_token) <> ''
      ORDER BY updated_at DESC`,
  )
  return (res.rows as { tenant_id: string; zoom_webhook_secret_token: string }[]).map(
    (r) => ({ tenantId: r.tenant_id, secretToken: r.zoom_webhook_secret_token }),
  )
}

const hmacSha256Hex = (key: string, message: string): string =>
  createHmac("sha256", key).update(message).digest("hex")

/** Zoom's CRC answer for endpoint.url_validation. */
export function zoomWebhookCrcResponse(
  plainToken: string,
  secretToken: string,
): { plainToken: string; encryptedToken: string } {
  return { plainToken, encryptedToken: hmacSha256Hex(secretToken, plainToken) }
}

/** Zoom's delivery signature over `v0:{timestamp}:{rawBody}`. */
export function zoomWebhookSignature(
  secretToken: string,
  timestamp: string,
  rawBody: string,
): string {
  return `v0=${hmacSha256Hex(secretToken, `v0:${timestamp}:${rawBody}`)}`
}

/** Constant-time verification of one candidate token against a delivery. */
export function verifyZoomSignature(
  secretToken: string,
  timestamp: string,
  rawBody: string,
  signatureHeader: string,
): boolean {
  const expected = zoomWebhookSignature(secretToken, timestamp, rawBody)
  const a = Buffer.from(expected)
  const b = Buffer.from(signatureHeader)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

export type ZoomEventOutcome =
  | { matched: true; action: string; sessionId: string }
  | { matched: false; action: string }

const HANDLED_EVENTS = new Set([
  "meeting.started",
  "meeting.ended",
  "recording.completed",
])

function eventStamp(payload: Record<string, unknown>, key: string): string | null {
  const obj = payload.object
  if (typeof obj !== "object" || obj === null) return null
  const v = (obj as Record<string, unknown>)[key]
  if (typeof v !== "string" || !v) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

function eventMeetingId(payload: Record<string, unknown>): string | null {
  const obj = payload.object
  if (typeof obj !== "object" || obj === null) return null
  const id = (obj as Record<string, unknown>).id
  if (typeof id === "number" && Number.isFinite(id)) return String(id)
  if (typeof id === "string" && id) return id
  return null
}

/**
 * Apply one SIGNATURE-VERIFIED Zoom event inside its tenant. Writes
 * only on a recorded-meeting match; an unmatched or unhandled event
 * records nothing and still reports its outcome for the route's 200.
 */
export async function applyZoomEvent(
  client: pg.Client,
  input: {
    tenantId: string
    event: string
    payload: Record<string, unknown>
    req?: Request | null
  },
): Promise<ZoomEventOutcome> {
  if (!HANDLED_EVENTS.has(input.event)) {
    return { matched: false, action: "unhandled_event" }
  }
  const meetingId = eventMeetingId(input.payload)
  if (!meetingId) return { matched: false, action: "no_meeting_id" }

  const found = await client.query(
    `SELECT id::text AS id, pet_id::text AS pet_id
       FROM clinical.consultation_sessions
      WHERE tenant_id = $1 AND video_provider = 'zoom'
        AND video_meeting_id = $2
      LIMIT 1`,
    [input.tenantId, meetingId],
  )
  const session = found.rows[0] as { id: string; pet_id: string } | undefined
  if (!session) return { matched: false, action: "unmatched_meeting" }

  const auditDetails: Record<string, unknown> = {
    provider: "zoom",
    meetingId,
  }
  let action: string
  if (input.event === "meeting.started") {
    const stamp = eventStamp(input.payload, "start_time")
    await client.query(
      `UPDATE clinical.consultation_sessions
          SET video_started_at = COALESCE(video_started_at, $3::timestamptz, now()),
              updated_at = now()
        WHERE tenant_id = $1 AND id = $2`,
      [input.tenantId, session.id, stamp],
    )
    if (stamp) auditDetails.startTime = stamp
    action = "video.meeting_started"
  } else if (input.event === "meeting.ended") {
    const stamp = eventStamp(input.payload, "end_time")
    await client.query(
      `UPDATE clinical.consultation_sessions
          SET video_ended_at = COALESCE(video_ended_at, $3::timestamptz, now()),
              updated_at = now()
        WHERE tenant_id = $1 AND id = $2`,
      [input.tenantId, session.id, stamp],
    )
    if (stamp) auditDetails.endTime = stamp
    action = "video.meeting_ended"
  } else {
    // recording.completed — the FACT only. payload.object carries
    // recording_files with download/play URLs: bearer credentials,
    // deliberately never read into the trail. A count is not a URL.
    const obj = input.payload.object as Record<string, unknown>
    const files = obj.recording_files
    if (Array.isArray(files)) auditDetails.recordingFileCount = files.length
    action = "video.recording_completed"

    // MUX INGEST (2026-10-16): the recording's playback home is Mux.
    // The download URL transits memory into the Mux create call at
    // event time and is NEVER stored or audited — only the resulting
    // Mux asset id lands (clinical.consult_recordings, migration
    // 20261084). Fail-soft in full: any failure is a word in the audit
    // details, never a failed webhook.
    auditDetails.muxIngest = await ingestRecordingToMux(client, {
      tenantId: input.tenantId,
      sessionId: session.id,
      files: Array.isArray(files) ? files : [],
    })
  }

  await writeTelemedAudit(client, {
    tenantId: input.tenantId,
    actorId: null,
    actorType: "zoom_webhook",
    action,
    consultationSessionId: session.id,
    patientRef: session.pet_id,
    reason: `Zoom event ${input.event} recorded for this consult`,
    details: auditDetails,
    ipAddress: input.req ? requestIp(input.req) : null,
    userAgent: input.req ? requestUserAgent(input.req) : null,
  })
  return { matched: true, action, sessionId: session.id }
}

/**
 * Ingest one consult recording into Mux (see the recording.completed
 * branch above). Returns a single audit-safe word — created /
 * already_recorded / not_configured / no_download_url / table_missing
 * / error — never a URL, never an error detail. The download URL is
 * read from the event payload, handed to Mux, and dropped.
 */
async function ingestRecordingToMux(
  client: pg.Client,
  input: {
    tenantId: string
    sessionId: string
    files: unknown[]
  },
): Promise<string> {
  try {
    if (!muxConfig().apiConfigured) return "not_configured"
    let downloadUrl: string | null = null
    for (const f of input.files) {
      if (!f || typeof f !== "object") continue
      const rec = f as Record<string, unknown>
      const url = rec.download_url
      if (typeof url === "string" && url) {
        downloadUrl = url
        // Prefer a video file over audio/transcript companions.
        if (String(rec.file_type || "").toUpperCase() === "MP4") break
      }
    }
    if (!downloadUrl) return "no_download_url"
    const asset = await createMuxAssetFromUrl({
      url: downloadUrl,
      passthrough: `consult:${input.sessionId}`,
    })
    const existing = await client.query(
      `SELECT id FROM clinical.consult_recordings WHERE mux_asset_id = $1 LIMIT 1`,
      [asset.id],
    )
    if (existing.rows[0]) return "already_recorded"
    await client.query(
      `INSERT INTO clinical.consult_recordings
         (tenant_id, session_id, mux_asset_id, status)
       VALUES ($1, $2::uuid, $3, 'preparing')`,
      [input.tenantId, input.sessionId, asset.id],
    )
    return "created"
  } catch (e) {
    // Migration 20261084 unapplied on this database: named, not hidden.
    if ((e as { code?: string })?.code === "42P01") return "table_missing"
    return "error"
  }
}
