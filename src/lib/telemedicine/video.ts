import "server-only"
import type pg from "pg"
import { maskKey } from "@/lib/email/provider-settings"
import {
  writeTelemedAudit,
  requestIp,
  requestUserAgent,
  type TelemedActorType,
} from "@/lib/telemedicine/audit"

// ============================================================================
// telemedicine/video.ts — §2.4.1 LIVE VIDEO ROOM: THE VIDEO PROVIDER PLUG.
//
// SUNNY'S RULING (2026-10-14 ~18:23 CDT, verbatim): "you still haven't
// given us a way to plug in a Google meet key so that the telemedicine
// has an actual portal. Or Zoom key for video conferences." §2.4.1
// stops being "provider pending": the provider is ADMIN-CONFIGURED.
// The platform ships the plug — a per-tenant settings record + an
// admin face (the franchise_email_settings / Twilio-credentials
// pattern) — the admin plugs in whichever provider's credentials they
// choose, and consultation sessions get real video doors from it.
// The tree's leaf text stands: "2.4.1 Live Video Room (WebRTC) ⚡ M11"
// — the room is this leg; the transport is the plugged provider.
//
// THE STORE (migration 20261065, created live; .sql is the record):
// clinical.telemed_video_settings — ONE row per tenant (UNIQUE
// tenant_id, FK → tenants). Census that decided it (firsthand,
// 2026-10-14): franchise_email_settings is the dedicated per-tenant
// credential-table precedent (its API returns configured + last-4
// mask only); public.policy_settings carries single TEXT values and
// cannot honestly carry two providers' structured credential sets.
// Per-tenant per the franchise principle — never global-from-first-
// tenant. RLS enabled, zero policies (the telemed discipline).
//
// THE CREDENTIAL DESIGN (each provider's actual minting shape — no
// invented unified "key"):
//   · Zoom — Server-to-Server OAuth: zoom_account_id +
//     zoom_client_id + zoom_client_secret. Token:
//     POST https://zoom.us/oauth/token?grant_type=account_credentials
//     &account_id=… (Basic client_id:client_secret). Mint:
//     POST https://api.zoom.us/v2/users/me/meetings →
//     { id, join_url, start_url }.
//   · Google Meet — OAuth client set: google_client_id +
//     google_client_secret + google_refresh_token. Token:
//     POST https://oauth2.googleapis.com/token
//     (grant_type=refresh_token). Mint:
//     POST https://meet.googleapis.com/v2/spaces →
//     { name, meetingUri }. Production prerequisite (named): a
//     Google Workspace account behind the refresh token; the token
//     itself is minted by the admin's own OAuth consent — this app
//     only stores the set.
//
// ⚠️ WRITE-ONLY DISCIPLINE (the hard gate): credential VALUES are
// never returned by any read in this lib (the settings state carries
// per-field configured + last-4 mask, the email precedent — maskKey),
// never logged, and never placed in an audit payload: the settings
// audit rows (video_settings.updated / video_settings.cleared) carry
// the provider, the enabled flag, and the NAMES of fields that
// changed — nothing else. resolveVideoConfig is server-internal: it
// exists for the mint seam and must never be serialized to a client.
//
// DESCRIPTOR DISCIPLINE: the builders below are PURE — they construct
// the exact requests the executor sends and parse the exact responses
// it receives. The live executor is ONE named seam —
// mintSessionVideoLive() — which performs, server-side only:
// resolveVideoConfig → token request → meeting request →
// recordSessionVideo(response). The token request carries the secret
// (Basic auth) and therefore NEVER leaves the server: no route
// returns a descriptor, ever, and no descriptor or provider response
// body is ever logged.
//
// THE SESSION LEG (consultation_sessions video_* columns, 20261065):
// daily_room_url / daily_room_name / stream_channel_id are another
// provider's legacy fields and are NOT reused — the plug records its
// own: video_provider, video_meeting_id, video_join_url (the
// participant link BOTH parties use), video_host_url (Zoom's
// host-only start_url; NULL for Meet — one link), video_recorded_at.
// Census fact: NO code on this lineage transitions a session's
// status (booking writes 'booked'; nothing writes 'in_progress') —
// the record act therefore gates on the same live states §10.3's
// recording-consent writer gates on (booked / in_progress), and the
// door's "start" act is the seam a session-start act calls.
//
// RECORDING CONSENT (§10.3) is READ here, never rebuilt: the door
// carries the session's recorded consent_recording + consent_at, and
// the Zoom descriptor's auto_recording is 'cloud' ONLY when the
// session's recorded consent is granted ('none' otherwise) — consent
// drives the descriptor, the descriptor never drives consent.
//
// §2.4.2 CONSULTATION EVENTS — census-closed: no consultation-events
// store exists in any schema (the events tables are commerce / crm /
// seller / support). Consultation events ride telemed_audit_log
// (§20.4's two-store trail): this build registers
// video.meeting_recorded there. Door READS follow audit.ts's THE
// LINE — a party reading their own session's door is a lightweight
// self-read and is not logged; the RECORD act is a mutation of the
// clinical record and is logged.
//
// §2.4 THE CONSULT ENCOUNTER (20261068, video-encounter.ts): the
// visit's chat + document exchange are part of the encounter, and
// the chat transcript belongs to the consult record. This file's
// share is the mint: the create descriptor above wires
// continuous_meeting_chat on, and the door below reports the
// recorded encounter (transcript + attendance presence). The
// readers, parsers and record acts live in video-encounter.ts.
// ============================================================================

export type VideoProvider = "zoom" | "google_meet"

export const VIDEO_PROVIDERS: VideoProvider[] = ["zoom", "google_meet"]

// The §2.4.2 events endpoint (20261066): Zoom event subscriptions
// deliver here. The admin pastes EVENTS_ENDPOINT_URL into the Zoom
// app's Event Subscription and the subscription's Secret Token into
// the zoom_webhook_secret_token field on this settings record.
export const ZOOM_EVENTS_ENDPOINT_PATH = "/api/telemed/video/events"
export const ZOOM_EVENTS_ENDPOINT_URL = `https://aapawz.com${ZOOM_EVENTS_ENDPOINT_PATH}`

export interface VideoFieldState {
  configured: boolean
  /** Last-4 mask (the email precedent) — never the value. */
  masked: string | null
}

const fieldState = (v: string | null | undefined): VideoFieldState => ({
  configured: typeof v === "string" && v.length > 0,
  masked: maskKey(v ?? null),
})

export interface VideoSettingsState {
  hasRow: boolean
  provider: VideoProvider | null
  enabled: boolean
  /** enabled AND a provider chosen AND that provider's set complete. */
  configured: boolean
  zoom: {
    accountId: VideoFieldState
    clientId: VideoFieldState
    clientSecret: VideoFieldState
    /** The event-subscription Secret Token (20261066) — a fourth,
     *  distinct Zoom credential, issued per subscription in the Zoom
     *  app console. Same write-only discipline as the minting set. */
    webhookSecretToken: VideoFieldState
    complete: boolean
  }
  google: {
    clientId: VideoFieldState
    clientSecret: VideoFieldState
    refreshToken: VideoFieldState
    complete: boolean
  }
  updatedAt: string | null
}

interface VideoSettingsRow {
  provider: string | null
  is_enabled: boolean
  zoom_account_id: string | null
  zoom_client_id: string | null
  zoom_client_secret: string | null
  zoom_webhook_secret_token: string | null
  google_client_id: string | null
  google_client_secret: string | null
  google_refresh_token: string | null
  updated_at: string | null
}

const SETTINGS_SELECT = `
  SELECT provider, is_enabled, zoom_account_id, zoom_client_id,
         zoom_client_secret, zoom_webhook_secret_token,
         google_client_id, google_client_secret,
         google_refresh_token, updated_at
    FROM clinical.telemed_video_settings
   WHERE tenant_id = $1 LIMIT 1`

async function readSettingsRow(
  client: pg.Client,
  tenantId: string,
): Promise<VideoSettingsRow | null> {
  const res = await client.query(SETTINGS_SELECT, [tenantId])
  return (res.rows[0] as VideoSettingsRow) ?? null
}

const zoomComplete = (r: VideoSettingsRow): boolean =>
  Boolean(r.zoom_account_id && r.zoom_client_id && r.zoom_client_secret)
const googleComplete = (r: VideoSettingsRow): boolean =>
  Boolean(r.google_client_id && r.google_client_secret && r.google_refresh_token)

function stateFromRow(row: VideoSettingsRow | null): VideoSettingsState {
  if (!row) {
    const empty: VideoFieldState = { configured: false, masked: null }
    return {
      hasRow: false,
      provider: null,
      enabled: false,
      configured: false,
      zoom: { accountId: empty, clientId: empty, clientSecret: empty, webhookSecretToken: empty, complete: false },
      google: { clientId: empty, clientSecret: empty, refreshToken: empty, complete: false },
      updatedAt: null,
    }
  }
  const provider =
    row.provider === "zoom" || row.provider === "google_meet"
      ? (row.provider as VideoProvider)
      : null
  const zc = zoomComplete(row)
  const gc = googleComplete(row)
  return {
    hasRow: true,
    provider,
    enabled: row.is_enabled === true,
    configured:
      row.is_enabled === true &&
      provider !== null &&
      (provider === "zoom" ? zc : gc),
    zoom: {
      accountId: fieldState(row.zoom_account_id),
      clientId: fieldState(row.zoom_client_id),
      clientSecret: fieldState(row.zoom_client_secret),
      webhookSecretToken: fieldState(row.zoom_webhook_secret_token),
      complete: zc,
    },
    google: {
      clientId: fieldState(row.google_client_id),
      clientSecret: fieldState(row.google_client_secret),
      refreshToken: fieldState(row.google_refresh_token),
      complete: gc,
    },
    updatedAt: row.updated_at ?? null,
  }
}

/** The admin-safe settings state — booleans + masks ONLY. */
export async function getVideoSettingsState(
  client: pg.Client,
  tenantId: string,
): Promise<VideoSettingsState> {
  return stateFromRow(await readSettingsRow(client, tenantId))
}

export interface SaveVideoSettingsInput {
  tenantId: string
  /** When provided, replaces the active provider choice. */
  provider?: VideoProvider | null
  /** When provided, replaces the enabled switch. */
  enabled?: boolean
  /** Per-field: a non-blank value replaces; blank/absent KEEPS the
   *  stored value (the email-settings idiom). */
  zoom?: {
    accountId?: string
    clientId?: string
    clientSecret?: string
    webhookSecretToken?: string
  }
  google?: { clientId?: string; clientSecret?: string; refreshToken?: string }
}

export interface SaveVideoSettingsResult {
  state: VideoSettingsState
  /** Database field NAMES whose stored value actually changed. */
  changedFields: string[]
}

/** Upsert the tenant's video settings row, reporting changed field names. */
export async function saveVideoSettingsDetailed(
  client: pg.Client,
  input: SaveVideoSettingsInput,
): Promise<SaveVideoSettingsResult> {
  const before = await readSettingsRow(client, input.tenantId)
  const keep = (v?: string) => {
    const s = typeof v === "string" ? v.trim() : ""
    return s === "" ? null : s
  }
  const changedFields: string[] = []
  if (input.provider !== undefined && input.provider !== (before?.provider ?? null)) {
    changedFields.push("provider")
  }
  if (input.enabled !== undefined && input.enabled !== (before?.is_enabled ?? false)) {
    changedFields.push("is_enabled")
  }
  const credentialChanges: Array<
    [string, string | null | undefined, string | undefined]
  > = [
    ["zoom_account_id", before?.zoom_account_id, input.zoom?.accountId],
    ["zoom_client_id", before?.zoom_client_id, input.zoom?.clientId],
    ["zoom_client_secret", before?.zoom_client_secret, input.zoom?.clientSecret],
    ["zoom_webhook_secret_token", before?.zoom_webhook_secret_token, input.zoom?.webhookSecretToken],
    ["google_client_id", before?.google_client_id, input.google?.clientId],
    ["google_client_secret", before?.google_client_secret, input.google?.clientSecret],
    ["google_refresh_token", before?.google_refresh_token, input.google?.refreshToken],
  ]
  for (const [field, oldValue, submitted] of credentialChanges) {
    const next = keep(submitted)
    if (next !== null && next !== oldValue) changedFields.push(field)
  }
  await client.query(
    `INSERT INTO clinical.telemed_video_settings
       (tenant_id, provider, is_enabled, zoom_account_id, zoom_client_id,
        zoom_client_secret, zoom_webhook_secret_token, google_client_id,
        google_client_secret, google_refresh_token)
     VALUES ($1::uuid, $2, COALESCE($3, false), $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (tenant_id) DO UPDATE SET
       provider = CASE WHEN $11 THEN $2 ELSE clinical.telemed_video_settings.provider END,
       is_enabled = CASE WHEN $12 THEN COALESCE($3, clinical.telemed_video_settings.is_enabled) ELSE clinical.telemed_video_settings.is_enabled END,
       zoom_account_id = COALESCE($4, clinical.telemed_video_settings.zoom_account_id),
       zoom_client_id = COALESCE($5, clinical.telemed_video_settings.zoom_client_id),
       zoom_client_secret = COALESCE($6, clinical.telemed_video_settings.zoom_client_secret),
       zoom_webhook_secret_token = COALESCE($7, clinical.telemed_video_settings.zoom_webhook_secret_token),
       google_client_id = COALESCE($8, clinical.telemed_video_settings.google_client_id),
       google_client_secret = COALESCE($9, clinical.telemed_video_settings.google_client_secret),
       google_refresh_token = COALESCE($10, clinical.telemed_video_settings.google_refresh_token),
       updated_at = now()`,
    [
      input.tenantId,
      input.provider ?? null,
      input.enabled ?? null,
      keep(input.zoom?.accountId),
      keep(input.zoom?.clientId),
      keep(input.zoom?.clientSecret),
      keep(input.zoom?.webhookSecretToken),
      keep(input.google?.clientId),
      keep(input.google?.clientSecret),
      keep(input.google?.refreshToken),
      input.provider !== undefined,
      input.enabled !== undefined,
    ],
  )
  return {
    state: await getVideoSettingsState(client, input.tenantId),
    changedFields,
  }
}

/** Upsert the tenant's video settings row. Returns the fresh state. */
export async function saveVideoSettings(
  client: pg.Client,
  input: SaveVideoSettingsInput,
): Promise<VideoSettingsState> {
  return (await saveVideoSettingsDetailed(client, input)).state
}

/** Remove the tenant's video settings row entirely. True if one existed. */
export async function clearVideoSettings(
  client: pg.Client,
  tenantId: string,
): Promise<boolean> {
  const res = await client.query(
    `DELETE FROM clinical.telemed_video_settings WHERE tenant_id = $1::uuid`,
    [tenantId],
  )
  return (res.rowCount ?? 0) > 0
}

// ----------------------------------------------------------------------------
// Server-internal credential resolution — NEVER serialize to a client.
// ----------------------------------------------------------------------------

export interface ZoomCredentials {
  accountId: string
  clientId: string
  clientSecret: string
}
export interface GoogleCredentials {
  clientId: string
  clientSecret: string
  refreshToken: string
}
export type ResolvedVideoConfig =
  | { provider: "zoom"; credentials: ZoomCredentials }
  | { provider: "google_meet"; credentials: GoogleCredentials }

/**
 * The tenant's ACTIVE video config (enabled + provider chosen + that
 * provider's set complete), or null. Server-internal: the return
 * carries credential VALUES for the mint seam only.
 */
export async function resolveVideoConfig(
  client: pg.Client,
  tenantId: string,
): Promise<ResolvedVideoConfig | null> {
  const row = await readSettingsRow(client, tenantId)
  if (!row || row.is_enabled !== true) return null
  if (row.provider === "zoom" && zoomComplete(row)) {
    return {
      provider: "zoom",
      credentials: {
        accountId: row.zoom_account_id as string,
        clientId: row.zoom_client_id as string,
        clientSecret: row.zoom_client_secret as string,
      },
    }
  }
  if (row.provider === "google_meet" && googleComplete(row)) {
    return {
      provider: "google_meet",
      credentials: {
        clientId: row.google_client_id as string,
        clientSecret: row.google_client_secret as string,
        refreshToken: row.google_refresh_token as string,
      },
    }
  }
  return null
}

// ----------------------------------------------------------------------------
// Pure descriptor builders + response parsers. NO network, NO secrets in
// any meeting request (the token requests are the only secret-carrying
// shapes, and they are server-internal by construction — no route
// returns a descriptor).
// ----------------------------------------------------------------------------

export interface HttpDescriptor {
  method: string
  url: string
  headers: Record<string, string>
  body?: unknown
}

/** Zoom Server-to-Server OAuth token request (secret-carrying). */
export function buildZoomTokenRequest(creds: ZoomCredentials): HttpDescriptor {
  const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString("base64")
  return {
    method: "POST",
    url: `https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(creds.accountId)}`,
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
  }
}

export interface ZoomMeetingInput {
  accessToken: string
  topic: string
  /** ISO 8601 start; omit for an instant meeting. */
  startTimeIso?: string | null
  durationMinutes?: number | null
  timezone?: string | null
  /** From the session's RECORDED consent (§10.3): cloud recording is
   *  requested ONLY when consent_recording is granted. */
  recordingConsentGranted: boolean
}

/** Zoom create-meeting request (api.zoom.us/v2/users/me/meetings). */
export function buildZoomCreateMeetingRequest(input: ZoomMeetingInput): HttpDescriptor {
  const body: Record<string, unknown> = {
    topic: input.topic,
    type: input.startTimeIso ? 2 : 1,
    settings: {
      join_before_host: false,
      waiting_room: true,
      auto_recording: input.recordingConsentGranted ? "cloud" : "none",
      // §2.4 THE ENCOUNTER LEG (20261068): the create-meeting settings
      // object carries exactly ONE chat-shaped control —
      // continuous_meeting_chat, the meeting's persistent Team Chat
      // channel (documented for scheduled/recurring meetings, types
      // 2/3/8; a type-1 instant mint ignores it). It is wired ON so
      // a consult's chat channel exists around the visit. It is NOT
      // the in-meeting chat switch: chat availability, private chat,
      // chat auto-saving and in-meeting FILE TRANSFER are not
      // per-meeting fields at all — they are the host's in_meeting
      // settings (video-encounter.ts carries that surface).
      continuous_meeting_chat: { enable: true },
    },
  }
  if (input.startTimeIso) {
    body.start_time = input.startTimeIso
    if (input.durationMinutes) body.duration = input.durationMinutes
    if (input.timezone) body.timezone = input.timezone
  }
  return {
    method: "POST",
    url: "https://api.zoom.us/v2/users/me/meetings",
    headers: {
      Authorization: `Bearer ${input.accessToken}`,
      "Content-Type": "application/json",
    },
    body,
  }
}

/** Google OAuth token request from the stored refresh set (secret-carrying). */
export function buildGoogleTokenRequest(creds: GoogleCredentials): HttpDescriptor {
  const form = new URLSearchParams({
    client_id: creds.clientId,
    client_secret: creds.clientSecret,
    refresh_token: creds.refreshToken,
    grant_type: "refresh_token",
  })
  return {
    method: "POST",
    url: "https://oauth2.googleapis.com/token",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  }
}

/** Google Meet create-space request (meet.googleapis.com/v2/spaces). */
export function buildGoogleCreateSpaceRequest(input: {
  accessToken: string
}): HttpDescriptor {
  return {
    method: "POST",
    url: "https://meet.googleapis.com/v2/spaces",
    headers: {
      Authorization: `Bearer ${input.accessToken}`,
      "Content-Type": "application/json",
    },
    body: { config: { accessType: "TRUSTED", entryPointAccess: "ALL" } },
  }
}

export interface MintedMeeting {
  meetingId: string
  joinUrl: string
  /** Host-only start link (Zoom start_url). Meet has one link → null. */
  hostUrl: string | null
}

export function parseZoomMeetingResponse(json: any): MintedMeeting {
  const id = json?.id != null ? String(json.id) : ""
  const joinUrl = typeof json?.join_url === "string" ? json.join_url : ""
  if (!id || !joinUrl) throw new Error("zoom_response_missing_id_or_join_url")
  return {
    meetingId: id,
    joinUrl,
    hostUrl: typeof json?.start_url === "string" ? json.start_url : null,
  }
}

export function parseGoogleMeetSpaceResponse(json: any): MintedMeeting {
  const name = typeof json?.name === "string" ? json.name : ""
  const uri = typeof json?.meetingUri === "string" ? json.meetingUri : ""
  if (!name || !uri) throw new Error("meet_response_missing_name_or_uri")
  return { meetingId: name, joinUrl: uri, hostUrl: null }
}

export function parseProviderResponse(
  provider: VideoProvider,
  json: any,
): MintedMeeting {
  return provider === "zoom"
    ? parseZoomMeetingResponse(json)
    : parseGoogleMeetSpaceResponse(json)
}

// ----------------------------------------------------------------------------
// The session video door.
// ----------------------------------------------------------------------------

export type VideoDoorState = "recorded" | "not_configured" | "awaiting_start"

export interface SessionVideoDoor {
  state: VideoDoorState
  provider: VideoProvider | null
  /** The participant link — present ONLY when state is 'recorded'. */
  joinUrl: string | null
  /** Host-only link — vet viewers only; ALWAYS null for pet owners. */
  hostUrl: string | null
  meetingRecordedAt: string | null
  /** The session's RECORDED recording consent (§10.3's store). */
  recordingConsent: { granted: boolean; at: string | null }
  sessionStatus: string
  /** The recorded encounter (20261068): whether the consult's chat
   *  transcript and attendance have been recorded onto the record,
   *  and how many participants attendance carries. Presence facts
   *  only — transcript TEXT never rides the door. */
  encounter: {
    transcriptRecorded: boolean
    attendanceRecorded: boolean
    participantCount: number
  }
}

interface SessionVideoFacts {
  status: string
  video_provider: string | null
  video_meeting_id: string | null
  video_join_url: string | null
  video_host_url: string | null
  video_recorded_at: string | null
  consent_recording: boolean | null
  consent_at: string | null
  /** Encounter presence (20261068) — present on door reads; the
   *  prepare/record paths shape without them and report unrecorded. */
  chat_transcript_recorded?: boolean | null
  video_attendance_recorded_at?: string | null
  video_participant_count?: number | string | null
}

/** One definition of the door, from a session's recorded facts + the
 *  tenant's configured provider (null when the plug is unconfigured). */
export function shapeVideoDoor(
  facts: SessionVideoFacts,
  configuredProvider: VideoProvider | null,
  viewer: "vet" | "pet_owner",
): SessionVideoDoor {
  const recorded = Boolean(facts.video_meeting_id && facts.video_join_url)
  return {
    state: recorded
      ? "recorded"
      : configuredProvider
        ? "awaiting_start"
        : "not_configured",
    provider: recorded
      ? ((facts.video_provider as VideoProvider | null) ?? configuredProvider)
      : configuredProvider,
    joinUrl: recorded ? facts.video_join_url : null,
    hostUrl: recorded && viewer === "vet" ? facts.video_host_url : null,
    meetingRecordedAt: recorded ? facts.video_recorded_at : null,
    recordingConsent: {
      granted: facts.consent_recording === true,
      at: facts.consent_at ?? null,
    },
    sessionStatus: facts.status,
    encounter: {
      transcriptRecorded: facts.chat_transcript_recorded === true,
      attendanceRecorded: Boolean(facts.video_attendance_recorded_at),
      participantCount: Number(facts.video_participant_count ?? 0) || 0,
    },
  }
}

const SESSION_VIDEO_SELECT = `
  SELECT s.status, s.video_provider, s.video_meeting_id, s.video_join_url,
         s.video_host_url, s.video_recorded_at, s.consent_recording,
         s.consent_at, s.pet_id, s.video_attendance_recorded_at,
         EXISTS (SELECT 1 FROM clinical.consultation_chat_transcripts t
                  WHERE t.tenant_id = s.tenant_id
                    AND t.consultation_session_id = s.id)
           AS chat_transcript_recorded,
         (SELECT count(*) FROM clinical.consultation_video_participants p
           WHERE p.tenant_id = s.tenant_id
             AND p.consultation_session_id = s.id)
           AS video_participant_count
    FROM clinical.consultation_sessions s
   WHERE s.tenant_id = $1 AND s.id = $2`

/**
 * The door for one session, ownership enforced IN SQL by the viewer's
 * own predicate (vet: the session's vet_id; owner: the session's
 * client_id). A session outside the predicate reads as null — the
 * route answers 404, indistinguishable from nonexistent. Tenant
 * isolation rides the same predicates: the settings read is keyed to
 * the session's own tenant.
 */
export async function getSessionVideoDoor(
  client: pg.Client,
  input: {
    tenantId: string
    sessionId: string
    viewer: "vet" | "pet_owner"
    vetId?: string | null
    clientId?: string | null
  },
): Promise<SessionVideoDoor | null> {
  const predicate =
    input.viewer === "vet" ? "AND s.vet_id = $3" : "AND s.client_id = $3"
  const ownerId = input.viewer === "vet" ? input.vetId : input.clientId
  if (!ownerId) return null
  const res = await client.query(`${SESSION_VIDEO_SELECT} ${predicate} LIMIT 1`, [
    input.tenantId,
    input.sessionId,
    ownerId,
  ])
  const row = res.rows[0]
  if (!row) return null
  const config = await resolveVideoConfig(client, input.tenantId)
  return shapeVideoDoor(row, config?.provider ?? null, input.viewer)
}

// ----------------------------------------------------------------------------
// Prepare (descriptor) + record (from a provider response) + the live seam.
// ----------------------------------------------------------------------------

export type PrepareVideoResult =
  | { state: "recorded"; door: SessionVideoDoor }
  | { state: "not_configured" }
  | { state: "consult_not_found" }
  | {
      state: "ready"
      provider: VideoProvider
      /** The create request production will send once its token is
       *  minted server-side. Server-internal: no route returns it. */
      descriptor: HttpDescriptor
    }

/**
 * Build the mint descriptor for a session in its live window
 * (booked / in_progress — §10.3's gate vocabulary). Records NOTHING:
 * recording happens in recordSessionVideo once the provider answers.
 */
export async function prepareSessionVideo(
  client: pg.Client,
  input: { tenantId: string; sessionId: string },
): Promise<PrepareVideoResult> {
  const res = await client.query(
    `SELECT s.status, s.video_provider, s.video_meeting_id, s.video_join_url,
            s.video_host_url, s.video_recorded_at, s.consent_recording,
            s.consent_at, s.scheduled_at, s.chief_complaint, s.pet_id,
            p.name AS pet_name
       FROM clinical.consultation_sessions s
       LEFT JOIN public.crm_pets p ON p.id = s.pet_id
      WHERE s.tenant_id = $1 AND s.id = $2 LIMIT 1`,
    [input.tenantId, input.sessionId],
  )
  const row = res.rows[0]
  if (!row) return { state: "consult_not_found" }
  const config = await resolveVideoConfig(client, input.tenantId)
  if (row.video_meeting_id && row.video_join_url) {
    return {
      state: "recorded",
      door: shapeVideoDoor(row, config?.provider ?? null, "vet"),
    }
  }
  if (!config) return { state: "not_configured" }
  const topic = `Telemedicine visit${row.pet_name ? ` — ${row.pet_name}` : ""}`
  const descriptor =
    config.provider === "zoom"
      ? buildZoomCreateMeetingRequest({
          accessToken: "<minted server-side>",
          topic,
          startTimeIso: row.scheduled_at ?? null,
          recordingConsentGranted: row.consent_recording === true,
        })
      : buildGoogleCreateSpaceRequest({ accessToken: "<minted server-side>" })
  return { state: "ready", provider: config.provider, descriptor }
}

export type RecordVideoResult =
  | { ok: true; door: SessionVideoDoor }
  | {
      ok: false
      error:
        | "consult_not_found"
        | "consult_closed"
        | "video_not_configured"
        | "already_recorded"
        | "bad_provider_response"
    }

/**
 * Record a minted meeting's facts on the session — the write the
 * production executor performs with the provider's response. Guarded:
 * the session must be in its live window (booked / in_progress) and
 * carry no meeting yet (a second mint matches 0 rows —
 * 'already_recorded'). Audited (video.meeting_recorded; details carry
 * provider + meeting id — NEVER a URL: a join link is a bearer
 * credential for the room and stays out of the trail).
 */
export async function recordSessionVideo(
  client: pg.Client,
  input: {
    tenantId: string
    sessionId: string
    providerResponse: unknown
    actorId?: string | null
    actorType: TelemedActorType
    req?: Request | null
  },
): Promise<RecordVideoResult> {
  const config = await resolveVideoConfig(client, input.tenantId)
  if (!config) return { ok: false, error: "video_not_configured" }
  let minted: MintedMeeting
  try {
    minted = parseProviderResponse(config.provider, input.providerResponse)
  } catch {
    return { ok: false, error: "bad_provider_response" }
  }
  const upd = await client.query(
    `UPDATE clinical.consultation_sessions
        SET video_provider = $3, video_meeting_id = $4, video_join_url = $5,
            video_host_url = $6, video_recorded_at = now(), updated_at = now()
      WHERE tenant_id = $1 AND id = $2
        AND status IN ('booked', 'in_progress')
        AND video_meeting_id IS NULL
      RETURNING status, video_provider, video_meeting_id, video_join_url,
                video_host_url, video_recorded_at, consent_recording,
                consent_at, pet_id`,
    [
      input.tenantId,
      input.sessionId,
      config.provider,
      minted.meetingId,
      minted.joinUrl,
      minted.hostUrl,
    ],
  )
  const row = upd.rows[0]
  if (!row) {
    const cur = await client.query(
      `SELECT status, video_meeting_id FROM clinical.consultation_sessions
        WHERE tenant_id = $1 AND id = $2 LIMIT 1`,
      [input.tenantId, input.sessionId],
    )
    const curRow = cur.rows[0]
    if (!curRow) return { ok: false, error: "consult_not_found" }
    if (curRow.video_meeting_id) return { ok: false, error: "already_recorded" }
    return { ok: false, error: "consult_closed" }
  }
  await writeTelemedAudit(client, {
    tenantId: input.tenantId,
    actorId: input.actorId ?? null,
    actorType: input.actorType,
    action: "video.meeting_recorded",
    consultationSessionId: input.sessionId,
    patientRef: row.pet_id,
    reason: "Video meeting recorded for this consult",
    details: { provider: config.provider, meetingId: minted.meetingId },
    ipAddress: input.req ? requestIp(input.req) : null,
    userAgent: input.req ? requestUserAgent(input.req) : null,
  })
  return {
    ok: true,
    door: shapeVideoDoor(row, config.provider, "vet"),
  }
}

/**
 * Perform one descriptor against the provider. Returns the parsed
 * JSON body on a 2xx; throws a code-only error otherwise. Descriptors
 * and response bodies are NEVER logged — the token descriptor carries
 * the account secret (Basic auth), and provider bodies can carry
 * meeting links (bearer credentials for the room).
 */
export async function executeDescriptor(d: HttpDescriptor): Promise<any> {
  let res: Response
  try {
    res = await fetch(d.url, {
      method: d.method,
      headers: d.headers,
      body:
        d.body == null
          ? undefined
          : typeof d.body === "string"
            ? d.body
            : JSON.stringify(d.body),
    })
  } catch {
    throw new Error("provider_unreachable")
  }
  if (!res.ok) throw new Error(`provider_http_${res.status}`)
  return res.json().catch(() => null)
}

export type MintLiveResult =
  | RecordVideoResult
  | { ok: false; error: "provider_request_failed" }

/**
 * THE LIVE EXECUTOR. Server-side only: resolves the tenant's plugged
 * provider config, mints an access token with the stored credentials,
 * creates the meeting, and records the provider's response on the
 * session via recordSessionVideo (which re-checks configuration,
 * parses the response through the pure parsers, guards the live
 * window + no-meeting-yet, and writes the §20.4 audit event).
 *
 * Failure honesty: a provider that cannot be reached or refuses the
 * request yields { ok: false, error: "provider_request_failed" } —
 * no meeting is recorded, no link is fabricated, and the only trace
 * is a code-only server log line (never a descriptor, never a body,
 * never a credential).
 */
export async function mintSessionVideoLive(
  client: pg.Client,
  input: {
    tenantId: string
    sessionId: string
    actorId?: string | null
    actorType: TelemedActorType
    req?: Request | null
  },
): Promise<MintLiveResult> {
  const config = await resolveVideoConfig(client, input.tenantId)
  if (!config) return { ok: false, error: "video_not_configured" }

  // The session facts the create request is built from — the same
  // read prepareSessionVideo makes (status gate lives in the record
  // act; an unrecordable session fails there, not at the provider).
  const res = await client.query(
    `SELECT s.status, s.video_meeting_id, s.scheduled_at,
            s.consent_recording, p.name AS pet_name
       FROM clinical.consultation_sessions s
       LEFT JOIN public.crm_pets p ON p.id = s.pet_id
      WHERE s.tenant_id = $1 AND s.id = $2 LIMIT 1`,
    [input.tenantId, input.sessionId],
  )
  const row = res.rows[0]
  if (!row) return { ok: false, error: "consult_not_found" }
  if (row.video_meeting_id) return { ok: false, error: "already_recorded" }

  try {
    const tokenDescriptor =
      config.provider === "zoom"
        ? buildZoomTokenRequest(config.credentials)
        : buildGoogleTokenRequest(config.credentials)
    const tokenJson = await executeDescriptor(tokenDescriptor)
    const accessToken =
      typeof tokenJson?.access_token === "string" ? tokenJson.access_token : ""
    if (!accessToken) throw new Error("provider_token_missing")

    const topic = `Telemedicine visit${row.pet_name ? ` — ${row.pet_name}` : ""}`
    const createDescriptor =
      config.provider === "zoom"
        ? buildZoomCreateMeetingRequest({
            accessToken,
            topic,
            startTimeIso: row.scheduled_at ?? null,
            recordingConsentGranted: row.consent_recording === true,
          })
        : buildGoogleCreateSpaceRequest({ accessToken })
    const meetingJson = await executeDescriptor(createDescriptor)

    return recordSessionVideo(client, {
      tenantId: input.tenantId,
      sessionId: input.sessionId,
      providerResponse: meetingJson,
      actorId: input.actorId ?? null,
      actorType: input.actorType,
      req: input.req ?? null,
    })
  } catch (err) {
    // Code-only: the message is one of our own provider_* codes by
    // construction; anything else collapses to the same code.
    const code = err instanceof Error ? err.message : "provider_request_failed"
    console.error(
      "[telemed video] live mint failed:",
      code.startsWith("provider_") ? code : "provider_request_failed",
    )
    return { ok: false, error: "provider_request_failed" }
  }
}
