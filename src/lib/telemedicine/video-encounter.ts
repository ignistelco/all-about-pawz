import "server-only"
import type pg from "pg"
import {
  writeTelemedAudit,
  requestIp,
  requestUserAgent,
  type TelemedActorType,
} from "@/lib/telemedicine/audit"
import type { HttpDescriptor } from "@/lib/telemedicine/video"
import {
  buildZoomTokenRequest,
  executeDescriptor,
  resolveVideoConfig,
} from "@/lib/telemedicine/video"

// ============================================================================
// telemedicine/video-encounter.ts — §2.4 THE CONSULT ENCOUNTER LEG:
// in-visit chat + document upload enabled for Zoom consults, and the
// meeting's chat transcript + attendance recorded onto the consult
// record. (DDL 20261068, created live; the .sql is the record.)
//
// SUNNY'S CORRECTION (2026-10-14 ~19:10 CDT): "There's a lot of
// capability we left on the table. We then enable chat. Where they
// can upload documents. That's critical… you're not thinking like a
// healthcare [platform]. Traditional healthcare telemedicine
// platform. They have calendar and docs." In a healthcare consult
// the in-visit chat and the document exchange through it ARE part
// of the encounter — and the transcript belongs to the clinical
// record, in OUR storage. Zoom is transport, never the doc store.
//
// CENSUS — ZOOM'S SETTINGS SURFACE (Zoom's published API reference,
// developers.zoom.us, read firsthand 2026-10-14):
//   TIER 1 — PER-MEETING (POST /users/{userId}/meetings `settings`):
//   the object carries scheduling/security/recording controls and
//   exactly ONE chat-shaped field: continuous_meeting_chat { enable }
//   — the meeting's persistent Team Chat channel, documented for
//   scheduled/recurring meetings (types 2/3/8) only. There is NO
//   chat / private_chat / auto_saving_chat / file_transfer field in
//   the create-meeting settings object. video.ts wires
//   continuous_meeting_chat ON at mint.
//   TIER 2 — HOST-LEVEL, API-REACHABLE (GET/PATCH
//   /users/{userId}/settings): the settings payload's `in_meeting`
//   object carries chat ("allow meeting participants to send a
//   message visible to all participants"), private_chat,
//   auto_saving_chat ("automatically save all in-meeting chats so
//   hosts do not need to manually save"), and file_transfer ("hosts
//   and participants can send files through the in-meeting chat").
//   These govern every meeting the host runs — including consults,
//   which the plug mints under the account's host user. The PATCH
//   descriptor below carries the encounter set { chat,
//   auto_saving_chat, file_transfer } = true; private_chat is
//   deliberately NOT forced (group chat reaches every party in a
//   two-party consult; whether 1:1 side-channels are open is the
//   practice's own clinical choice, read back by the parser, never
//   overridden). Granular scope: user:update:settings:admin —
//   Sunny's granted set carries user READ; the settings write needs
//   that one scope added to the Zoom app (named in the report).
//   TIER 3 — ACCOUNT-LEVEL ONLY: an account admin can LOCK any
//   in_meeting value at Settings → Meeting → In Meeting (Basic):
//   "Chat", "Auto saving chats", "In-meeting file transfer". A
//   locked value cannot be moved by the user-settings API at all.
//   Those exact names are Sunny's account-side enablement list —
//   nothing in this build pretends a descriptor can move them.
//
// CENSUS — THE TRANSCRIPT SHAPE: a cloud-recorded meeting's chat is
// a RECORDING FILE. GET /meetings/{meetingId}/recordings returns
// recording_files; the chat artifact is file_type "CHAT"
// (recording_type "chat_file", TXT) with its own download_url. Two
// consequences, stated plainly: (1) the leg exists only because
// §10.3's RECORDED CONSENT already drives auto_recording='cloud'
// in the mint descriptor — no consent, no cloud recording, no chat
// file, no transcript; the store's absence is then the honest
// state, never an error. (2) Zoom's richer CHAT_MESSAGE JSON
// (waiting-room chats, deleted messages, reactions) exists only in
// Zoom's compliance ARCHIVING product (List archived files) — a
// separate account add-on, NOT the recordings API; this build
// takes the recordings chat file and names the difference.
// Scope for the recordings read: the cloud_recording:read family
// (list_recording_files :admin/:master) — the "View recordings"
// grant Sunny made covers it.
//
// CENSUS — ATTENDANCE: GET /past_meetings/{meetingId}/participants
// returns participants[] — id (the participant occurrence id; an
// EMPTY STRING for some guest joins), user_id (a Zoom user id when
// the joiner is one; guests carry none), name, user_email (empty
// for guests who are not signed in — Zoom's rule, not our gap),
// join_time, leave_time, duration (seconds), status. Granular
// scope family: meeting:read:participant / list_past_participants
// (Sunny granted meeting:read:participant:master).
//
// THE STORES (20261068): consultation_chat_transcripts — ONE row
// per consult (UNIQUE tenant+session), the transcript TEXT's only
// home. consultation_video_participants — the attendance rows
// (names/emails are record content here; Zoom's guest masking is
// preserved as-is). consultation_sessions.video_attendance_
// recorded_at — the session-level stamp. PHI DISCIPLINE (the
// video.ts rule, extended): transcript text NEVER enters an audit
// payload, a log line, or the video door (the door reports presence
// only); a recording's download_url is a bearer credential — the
// parser hands it to the executor seam and it is written NOWHERE.
//
// GOOGLE MEET PARITY — stated honestly, no fake equivalence: Meet
// spaces carry in-call chat and file sharing through Drive, but
// Meet's REST surface exposes NO chat-transcript artifact and NO
// participant-list read equivalent to Zoom's (its records are
// conference records + the admin audit log, a different model).
// This leg is Zoom-shaped because Zoom is what it can prove; a
// Meet encounter record is a separate design, not a flag flip.
//
// CALENDAR + DOCS — CENSUS-CLOSED AS NAMED SURFACES (not built):
//   · Zoom Calendar: a consult minted as a scheduled meeting
//     (type 2) already sits on the host's Zoom Calendar surface in
//     the Zoom client — no separate write exists to make. A true
//     two-way calendar sync (external-calendar events, the Zoom
//     Calendar service's own objects) is a follow-on riding the
//     Calendar service's scope family on a Calendar-enabled
//     account; the follow-on starts from the session's recorded
//     scheduled_at + meeting id, both already on the record.
//   · Zoom Docs: an in-product Workplace collaboration surface
//     (create/share/co-edit in and around meetings). Zoom's
//     developer surface carries no Docs content API to build
//     against; docs shared in a visit happen inside Zoom. THE
//     BOUNDARY (Sunny, same hour): documents that are part of the
//     medical record live in OUR file cabinet (a separate gated
//     build) — Zoom Docs sharing is collaboration surface, never
//     the record store, and nothing here blurs the two.
// ============================================================================

// ----------------------------------------------------------------------------
// Pure descriptor builders — the post-meeting reads + the host
// encounter-settings pair. NO network. The recordings + settings
// responses carry bearer material (download URLs) — descriptors and
// parse results are server-internal; no route returns them.
// ----------------------------------------------------------------------------

const zoomApi = (path: string) => `https://api.zoom.us/v2${path}`

const bearer = (accessToken: string) => ({
  Authorization: `Bearer ${accessToken}`,
  "Content-Type": "application/json",
})

/** GET /meetings/{meetingId}/recordings — the meeting's recording
 *  files, among them the CHAT file. (A meeting UUID would need
 *  double-encoding; the plug records Zoom's numeric meeting id.) */
export function buildZoomMeetingRecordingsRequest(input: {
  accessToken: string
  meetingId: string
}): HttpDescriptor {
  return {
    method: "GET",
    url: zoomApi(`/meetings/${encodeURIComponent(input.meetingId)}/recordings`),
    headers: bearer(input.accessToken),
  }
}

/** GET a recording file's download_url (the chat TXT). The URL is a
 *  bearer credential: the executor fetches it server-side and hands
 *  recordConsultChatTranscript the TEXT — the URL is never stored. */
export function buildZoomChatFileDownloadRequest(input: {
  accessToken: string
  downloadUrl: string
}): HttpDescriptor {
  return {
    method: "GET",
    url: input.downloadUrl,
    headers: { Authorization: `Bearer ${input.accessToken}` },
  }
}

/** GET /past_meetings/{meetingId}/participants — attendance. */
export function buildZoomPastMeetingParticipantsRequest(input: {
  accessToken: string
  meetingId: string
  pageSize?: number | null
  nextPageToken?: string | null
}): HttpDescriptor {
  const params = new URLSearchParams({
    page_size: String(input.pageSize ?? 300),
  })
  if (input.nextPageToken) params.set("next_page_token", input.nextPageToken)
  return {
    method: "GET",
    url: `${zoomApi(`/past_meetings/${encodeURIComponent(input.meetingId)}/participants`)}?${params.toString()}`,
    headers: bearer(input.accessToken),
  }
}

/** GET /users/{userId}/settings — the host's settings, in_meeting
 *  among them. userId is the meeting host's Zoom user id ('me' has
 *  no user context under a Server-to-Server token). */
export function buildZoomGetUserSettingsRequest(input: {
  accessToken: string
  userId: string
}): HttpDescriptor {
  return {
    method: "GET",
    url: zoomApi(`/users/${encodeURIComponent(input.userId)}/settings`),
    headers: bearer(input.accessToken),
  }
}

/** The encounter set the platform asserts on the consult host. */
export const ZOOM_ENCOUNTER_IN_MEETING = {
  chat: true,
  auto_saving_chat: true,
  file_transfer: true,
} as const

/** PATCH /users/{userId}/settings with the encounter set. Moves
 *  nothing else; a value LOCKED at account level refuses Zoom-side
 *  (tier 3 in the header) — the read-back parser is the verdict. */
export function buildZoomUpdateEncounterSettingsRequest(input: {
  accessToken: string
  userId: string
}): HttpDescriptor {
  return {
    method: "PATCH",
    url: zoomApi(`/users/${encodeURIComponent(input.userId)}/settings`),
    headers: bearer(input.accessToken),
    body: { in_meeting: { ...ZOOM_ENCOUNTER_IN_MEETING } },
  }
}

// ----------------------------------------------------------------------------
// Response parsers.
// ----------------------------------------------------------------------------

export interface ZoomChatFile {
  fileId: string | null
  fileSize: number | null
  status: string | null
  /** Bearer credential — executor-internal, NEVER persisted. */
  downloadUrl: string
}

export interface ZoomRecordingsParse {
  meetingId: string | null
  recordingFileCount: number
  chatFile: ZoomChatFile | null
}

/** Pick the in-meeting chat file out of a recordings response. */
export function parseZoomRecordingsForChatFile(json: any): ZoomRecordingsParse {
  const files = json?.recording_files
  if (!Array.isArray(files)) throw new Error("zoom_recordings_missing_files")
  const chat = files.find(
    (f: any) => f && f.file_type === "CHAT" && typeof f.download_url === "string",
  )
  return {
    meetingId: json?.id != null ? String(json.id) : null,
    recordingFileCount: files.length,
    chatFile: chat
      ? {
          fileId: typeof chat.id === "string" ? chat.id : null,
          fileSize: typeof chat.file_size === "number" ? chat.file_size : null,
          status: typeof chat.status === "string" ? chat.status : null,
          downloadUrl: chat.download_url,
        }
      : null,
  }
}

export interface ZoomChatTranscriptParse {
  /** The chat file's text, verbatim apart from outer trim. */
  text: string
  /** Message-start lines ("HH:MM:SS From …") — a multi-line message
   *  counts once, by its first line. */
  messageCount: number
}

/** Parse Zoom's chat-file TXT into the record's transcript text. */
export function parseZoomChatTranscriptText(raw: string): ZoomChatTranscriptParse {
  const text = (typeof raw === "string" ? raw : "").trim()
  if (!text) throw new Error("zoom_chat_transcript_empty")
  const messageCount = text
    .split(/\r?\n/)
    .filter((line) => /^\d{1,2}:\d{2}:\d{2}\s+From\s+/i.test(line)).length
  return { text, messageCount }
}

export interface ZoomParticipant {
  /** Zoom's participant occurrence id — can be '' for guest joins;
   *  normalized to null, never an empty-string key. */
  providerParticipantId: string | null
  /** A Zoom user id when the joiner is one; null for guests. */
  providerUserId: string | null
  displayName: string | null
  /** Zoom returns '' for guests who are not signed in — its rule. */
  email: string | null
  joinTime: string | null
  leaveTime: string | null
  durationSeconds: number | null
  status: string | null
}

export interface ZoomParticipantsParse {
  participants: ZoomParticipant[]
  totalRecords: number | null
  nextPageToken: string | null
}

const isoOrNull = (v: unknown): string | null => {
  if (typeof v !== "string" || !v) return null
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

const nonEmpty = (v: unknown): string | null =>
  typeof v === "string" && v.trim() !== "" ? v : null

/** Parse a past-meeting participants response into attendance rows. */
export function parseZoomPastParticipants(json: any): ZoomParticipantsParse {
  const list = json?.participants
  if (!Array.isArray(list)) throw new Error("zoom_participants_missing_list")
  return {
    participants: list.map((p: any) => ({
      providerParticipantId: nonEmpty(p?.id),
      providerUserId: nonEmpty(p?.user_id),
      displayName: nonEmpty(p?.name),
      email: nonEmpty(p?.user_email),
      joinTime: isoOrNull(p?.join_time),
      leaveTime: isoOrNull(p?.leave_time),
      durationSeconds:
        typeof p?.duration === "number" && Number.isFinite(p.duration)
          ? Math.round(p.duration)
          : null,
      status: nonEmpty(p?.status),
    })),
    totalRecords: typeof json?.total_records === "number" ? json.total_records : null,
    nextPageToken: nonEmpty(json?.next_page_token),
  }
}

export interface ZoomEncounterSettings {
  chat: boolean | null
  privateChat: boolean | null
  autoSavingChat: boolean | null
  fileTransfer: boolean | null
}

/** Read the encounter four out of a user-settings response. */
export function parseZoomUserEncounterSettings(json: any): ZoomEncounterSettings {
  const im = json?.in_meeting
  const b = (v: unknown): boolean | null =>
    typeof v === "boolean" ? v : null
  if (!im || typeof im !== "object") {
    return { chat: null, privateChat: null, autoSavingChat: null, fileTransfer: null }
  }
  return {
    chat: b(im.chat),
    privateChat: b(im.private_chat),
    autoSavingChat: b(im.auto_saving_chat),
    fileTransfer: b(im.file_transfer),
  }
}

// ----------------------------------------------------------------------------
// The record acts. Both gate on the session's recorded Zoom meeting
// and its ended stamp (the events leg's video_ended_at) — a
// transcript or an attendance list for a meeting that has not ended
// does not exist Zoom-side, and the act says so instead of guessing.
// ----------------------------------------------------------------------------

interface SessionEncounterFacts {
  id: string
  pet_id: string | null
  video_provider: string | null
  video_meeting_id: string | null
  video_ended_at: string | null
}

async function readSessionEncounterFacts(
  client: pg.Client,
  tenantId: string,
  sessionId: string,
): Promise<SessionEncounterFacts | null> {
  const res = await client.query(
    `SELECT id::text AS id, pet_id::text AS pet_id, video_provider,
            video_meeting_id, video_ended_at
       FROM clinical.consultation_sessions
      WHERE tenant_id = $1 AND id = $2 LIMIT 1`,
    [tenantId, sessionId],
  )
  return (res.rows[0] as SessionEncounterFacts) ?? null
}

type EncounterGateError = "consult_not_found" | "video_not_recorded" | "consult_not_ended"

function gateError(facts: SessionEncounterFacts | null): EncounterGateError | null {
  if (!facts) return "consult_not_found"
  if (facts.video_provider !== "zoom" || !facts.video_meeting_id) {
    return "video_not_recorded"
  }
  if (!facts.video_ended_at) return "consult_not_ended"
  return null
}

export type RecordTranscriptResult =
  | {
      ok: true
      transcriptId: string
      messageCount: number | null
      characterCount: number
    }
  | { ok: false; error: EncounterGateError | "empty_transcript" }

/**
 * Record a completed consult's chat transcript onto the consult
 * record — the write the production executor performs with the
 * fetched chat file's text. One row per consult: a re-fetch
 * replaces (Zoom regenerates files; the record converges). Audited
 * (video.chat_transcript_recorded) with IDs + counts ONLY — the
 * text never enters the trail.
 */
export async function recordConsultChatTranscript(
  client: pg.Client,
  input: {
    tenantId: string
    sessionId: string
    transcriptText: string
    providerFileId?: string | null
    messageCount?: number | null
    actorId?: string | null
    actorType: TelemedActorType
    req?: Request | null
  },
): Promise<RecordTranscriptResult> {
  const text = (input.transcriptText ?? "").trim()
  if (!text) return { ok: false, error: "empty_transcript" }
  const facts = await readSessionEncounterFacts(client, input.tenantId, input.sessionId)
  const gate = gateError(facts)
  if (gate) return { ok: false, error: gate }
  const res = await client.query(
    `INSERT INTO clinical.consultation_chat_transcripts
       (tenant_id, consultation_session_id, provider, source,
        provider_file_id, transcript_text, message_count, character_count)
     VALUES ($1::uuid, $2::uuid, 'zoom', 'zoom_recording_chat_file',
             $3, $4, $5, $6)
     ON CONFLICT (tenant_id, consultation_session_id) DO UPDATE SET
       provider_file_id = EXCLUDED.provider_file_id,
       transcript_text = EXCLUDED.transcript_text,
       message_count = EXCLUDED.message_count,
       character_count = EXCLUDED.character_count,
       fetched_at = now()
     RETURNING id::text AS id`,
    [
      input.tenantId,
      input.sessionId,
      input.providerFileId ?? null,
      text,
      input.messageCount ?? null,
      text.length,
    ],
  )
  const transcriptId = (res.rows[0] as { id: string }).id
  await writeTelemedAudit(client, {
    tenantId: input.tenantId,
    actorId: input.actorId ?? null,
    actorType: input.actorType,
    action: "video.chat_transcript_recorded",
    consultationSessionId: input.sessionId,
    patientRef: facts!.pet_id,
    reason: "Consult chat transcript recorded onto the consult record",
    details: {
      provider: "zoom",
      meetingId: facts!.video_meeting_id,
      transcriptId,
      providerFileId: input.providerFileId ?? null,
      messageCount: input.messageCount ?? null,
      characterCount: text.length,
    },
    ipAddress: input.req ? requestIp(input.req) : null,
    userAgent: input.req ? requestUserAgent(input.req) : null,
  })
  return {
    ok: true,
    transcriptId,
    messageCount: input.messageCount ?? null,
    characterCount: text.length,
  }
}

export type RecordAttendanceResult =
  | { ok: true; participantCount: number }
  | { ok: false; error: EncounterGateError }

/**
 * Record a completed consult's attendance onto the record: the
 * session's participant set is REPLACED in one transaction (the
 * participants store carries no unique key — Zoom's participant
 * id can be an empty string — so convergence is the replace), and
 * the session's video_attendance_recorded_at stamp is set.
 * Audited (video.attendance_recorded) with IDs + count only —
 * names and emails are record content, never trail content.
 */
export async function recordConsultAttendance(
  client: pg.Client,
  input: {
    tenantId: string
    sessionId: string
    participants: ZoomParticipant[]
    actorId?: string | null
    actorType: TelemedActorType
    req?: Request | null
  },
): Promise<RecordAttendanceResult> {
  const facts = await readSessionEncounterFacts(client, input.tenantId, input.sessionId)
  const gate = gateError(facts)
  if (gate) return { ok: false, error: gate }
  await client.query("BEGIN")
  try {
    await client.query(
      `DELETE FROM clinical.consultation_video_participants
        WHERE tenant_id = $1::uuid AND consultation_session_id = $2::uuid`,
      [input.tenantId, input.sessionId],
    )
    for (const p of input.participants) {
      await client.query(
        `INSERT INTO clinical.consultation_video_participants
           (tenant_id, consultation_session_id, provider,
            provider_participant_id, provider_user_id, display_name,
            email, join_time, leave_time, duration_seconds, status)
         VALUES ($1::uuid, $2::uuid, 'zoom', $3, $4, $5, $6,
                 $7::timestamptz, $8::timestamptz, $9, $10)`,
        [
          input.tenantId,
          input.sessionId,
          p.providerParticipantId,
          p.providerUserId,
          p.displayName,
          p.email,
          p.joinTime,
          p.leaveTime,
          p.durationSeconds,
          p.status,
        ],
      )
    }
    await client.query(
      `UPDATE clinical.consultation_sessions
          SET video_attendance_recorded_at = now(), updated_at = now()
        WHERE tenant_id = $1 AND id = $2`,
      [input.tenantId, input.sessionId],
    )
    await client.query("COMMIT")
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {})
    throw e
  }
  await writeTelemedAudit(client, {
    tenantId: input.tenantId,
    actorId: input.actorId ?? null,
    actorType: input.actorType,
    action: "video.attendance_recorded",
    consultationSessionId: input.sessionId,
    patientRef: facts!.pet_id,
    reason: "Consult attendance recorded onto the consult record",
    details: {
      provider: "zoom",
      meetingId: facts!.video_meeting_id,
      participantCount: input.participants.length,
      participantIds: input.participants
        .map((p) => p.providerParticipantId)
        .filter((v): v is string => Boolean(v)),
      providerUserIds: input.participants
        .map((p) => p.providerUserId)
        .filter((v): v is string => Boolean(v)),
    },
    ipAddress: input.req ? requestIp(input.req) : null,
    userAgent: input.req ? requestUserAgent(input.req) : null,
  })
  return { ok: true, participantCount: input.participants.length }
}

// ----------------------------------------------------------------------------
// Readers — the record faces read through these. A transcript read
// returns the clinical content itself (it IS the record); these
// are server-internal and belong behind the record's own gates.
// ----------------------------------------------------------------------------

export interface ConsultChatTranscript {
  id: string
  provider: string
  source: string
  providerFileId: string | null
  transcriptText: string
  messageCount: number | null
  characterCount: number
  fetchedAt: string
}

export async function getConsultChatTranscript(
  client: pg.Client,
  input: { tenantId: string; sessionId: string },
): Promise<ConsultChatTranscript | null> {
  const res = await client.query(
    `SELECT id::text AS id, provider, source, provider_file_id,
            transcript_text, message_count, character_count,
            fetched_at::text AS fetched_at
       FROM clinical.consultation_chat_transcripts
      WHERE tenant_id = $1 AND consultation_session_id = $2 LIMIT 1`,
    [input.tenantId, input.sessionId],
  )
  const row = res.rows[0]
  if (!row) return null
  return {
    id: row.id,
    provider: row.provider,
    source: row.source,
    providerFileId: row.provider_file_id ?? null,
    transcriptText: row.transcript_text,
    messageCount: row.message_count ?? null,
    characterCount: row.character_count,
    fetchedAt: row.fetched_at,
  }
}

export interface ConsultAttendanceRow extends ZoomParticipant {
  recordedAt: string
}

export async function listConsultAttendance(
  client: pg.Client,
  input: { tenantId: string; sessionId: string },
): Promise<ConsultAttendanceRow[]> {
  const res = await client.query(
    `SELECT provider_participant_id, provider_user_id, display_name,
            email, join_time::text AS join_time,
            leave_time::text AS leave_time, duration_seconds, status,
            recorded_at::text AS recorded_at
       FROM clinical.consultation_video_participants
      WHERE tenant_id = $1 AND consultation_session_id = $2
      ORDER BY join_time ASC NULLS LAST, display_name ASC NULLS LAST`,
    [input.tenantId, input.sessionId],
  )
  return (res.rows as any[]).map((r) => ({
    providerParticipantId: r.provider_participant_id ?? null,
    providerUserId: r.provider_user_id ?? null,
    displayName: r.display_name ?? null,
    email: r.email ?? null,
    joinTime: r.join_time ?? null,
    leaveTime: r.leave_time ?? null,
    durationSeconds: r.duration_seconds ?? null,
    status: r.status ?? null,
    recordedAt: r.recorded_at,
  }))
}

// ----------------------------------------------------------------------------
// The live executors. fetchConsultEncounterLive performs the fetch
// recipe server-side (invoked by the §2.4.2 events route when Zoom
// reports recording.completed). The host-settings seam remains
// production-side by design — see its note.
// ----------------------------------------------------------------------------

/** Fetch a descriptor's body as TEXT (the chat file is a TXT, not
 *  JSON). The URL is a bearer credential: fetched server-side, never
 *  logged, never stored. */
async function executeDescriptorText(d: HttpDescriptor): Promise<string> {
  let res: Response
  try {
    res = await fetch(d.url, { method: d.method, headers: d.headers })
  } catch {
    throw new Error("provider_unreachable")
  }
  if (!res.ok) throw new Error(`provider_http_${res.status}`)
  return res.text()
}

export type FetchEncounterLiveResult =
  | {
      ok: true
      transcript: RecordTranscriptResult | null
      attendance: RecordAttendanceResult
    }
  | {
      ok: false
      error: EncounterGateError | "video_not_configured" | "provider_request_failed"
    }

/**
 * THE ENCOUNTER FETCH EXECUTOR — server-side only: resolveVideoConfig
 * → token request → the meeting's recordings → (chat file present)
 * download its TXT → recordConsultChatTranscript; and the past-meeting
 * participants (following nextPageToken) → recordConsultAttendance.
 * Both record acts re-check the encounter gates (recorded Zoom
 * meeting + ended stamp) in their own SQL paths. A meeting with no
 * saved chat file records attendance only — transcript: null is the
 * honest state (the account-side "Save chat messages" enablement is
 * what makes the file exist at all). Failures answer
 * provider_request_failed with a code-only server log line: no
 * descriptor, no download URL, no body is ever logged.
 */
export async function fetchConsultEncounterLive(
  client: pg.Client,
  input: {
    tenantId: string
    sessionId: string
    actorId?: string | null
    actorType: TelemedActorType
    req?: Request | null
  },
): Promise<FetchEncounterLiveResult> {
  const facts = await readSessionEncounterFacts(client, input.tenantId, input.sessionId)
  const gate = gateError(facts)
  if (gate) return { ok: false, error: gate }
  const config = await resolveVideoConfig(client, input.tenantId)
  if (!config || config.provider !== "zoom") {
    return { ok: false, error: "video_not_configured" }
  }
  const meetingId = facts!.video_meeting_id!
  try {
    const tokenJson = await executeDescriptor(buildZoomTokenRequest(config.credentials))
    const accessToken =
      typeof tokenJson?.access_token === "string" ? tokenJson.access_token : ""
    if (!accessToken) throw new Error("provider_token_missing")

    // Chat transcript — only when Zoom saved a chat file.
    let transcript: RecordTranscriptResult | null = null
    const recordingsJson = await executeDescriptor(
      buildZoomMeetingRecordingsRequest({ accessToken, meetingId }),
    )
    const recordings = parseZoomRecordingsForChatFile(recordingsJson)
    if (recordings.chatFile) {
      const raw = await executeDescriptorText(
        buildZoomChatFileDownloadRequest({
          accessToken,
          downloadUrl: recordings.chatFile.downloadUrl,
        }),
      )
      const parsed = parseZoomChatTranscriptText(raw)
      transcript = await recordConsultChatTranscript(client, {
        tenantId: input.tenantId,
        sessionId: input.sessionId,
        transcriptText: parsed.text,
        providerFileId: recordings.chatFile.fileId,
        messageCount: parsed.messageCount,
        actorId: input.actorId ?? null,
        actorType: input.actorType,
        req: input.req ?? null,
      })
    }

    // Attendance — every page, then one replacing record act.
    const participants: ZoomParticipant[] = []
    let nextPageToken: string | null = null
    for (let page = 0; page < 10; page++) {
      const pageJson = await executeDescriptor(
        buildZoomPastMeetingParticipantsRequest({
          accessToken,
          meetingId,
          nextPageToken,
        }),
      )
      const parsedPage = parseZoomPastParticipants(pageJson)
      participants.push(...parsedPage.participants)
      nextPageToken = parsedPage.nextPageToken
      if (!nextPageToken) break
    }
    const attendance = await recordConsultAttendance(client, {
      tenantId: input.tenantId,
      sessionId: input.sessionId,
      participants,
      actorId: input.actorId ?? null,
      actorType: input.actorType,
      req: input.req ?? null,
    })
    if (!attendance.ok) return { ok: false, error: attendance.error }
    return { ok: true, transcript, attendance }
  } catch (err) {
    const code = err instanceof Error ? err.message : "provider_request_failed"
    console.error(
      "[telemed video] encounter fetch failed:",
      code.startsWith("provider_") || code.startsWith("zoom_")
        ? code
        : "provider_request_failed",
    )
    return { ok: false, error: "provider_request_failed" }
  }
}

/**
 * ⚠️ THE HOST-SETTINGS SEAM — production-side. Production wiring
 * performs: token request → buildZoomUpdateEncounterSettingsRequest
 * against the consult host's Zoom user id (scope
 * user:update:settings:admin) → buildZoomGetUserSettingsRequest →
 * parseZoomUserEncounterSettings as the verdict (a value LOCKED at
 * account level will read back unmoved — Sunny's account-side
 * enablement list is the remedy, never a retry).
 */
export async function assertZoomHostEncounterSettingsLive(
  _client: pg.Client,
  _input: { tenantId: string; hostUserId: string },
): Promise<never> {
  throw new Error(
    "video_encounter_settings_production_side: host encounter settings execute server-side in production with the tenant's plugged credentials",
  )
}
