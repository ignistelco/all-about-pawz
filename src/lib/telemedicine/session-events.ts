import type pg from "pg"
import { MASTER_TENANT } from "@/lib/telemedicine/customer"
import type { TelemedVetActor } from "@/lib/telemedicine/patients"

// ============================================================================
// Telemedicine §2.4.2 — the consultation event timeline. The encounter
// stores exist and the video webhooks write them
// (clinical.consultation_video_participants,
// clinical.consultation_chat_transcripts, the Mux/Zoom recording rows,
// clinical.telemed_audit_log, clinical.telemed_session_assignments),
// but no surface ever composed them. This read builds ONE
// chronological timeline for a session from those real stores —
// session lifecycle, assignments, joins/leaves, transcript and
// recording arrivals, and every audited act on the session.
//
// Gate: the requesting vet must be the session's vet (the video
// door's predicate). Outside it, the session reads as null → 404.
// ============================================================================

export interface SessionEvent {
  at: string
  kind: string
  label: string
  detail: string | null
}

export interface SessionTimeline {
  session: {
    id: string
    status: string
    patientState: string | null
    chiefComplaint: string | null
    urgencyLevel: string | null
    scheduledAt: string | null
    createdAt: string
    petId: string | null
    clientId: string | null
  }
  events: SessionEvent[]
  participants: Array<{
    displayName: string | null
    email: string | null
    joinTime: string | null
    leaveTime: string | null
    durationSeconds: number | null
    status: string | null
  }>
  transcript: { recorded: boolean; messageCount: number | null; characterCount: number | null; fetchedAt: string | null }
}

const iso = (v: unknown): string | null =>
  v == null ? null : v instanceof Date ? v.toISOString() : String(v)

export async function getSessionTimeline(
  client: pg.Client,
  vet: TelemedVetActor,
  sessionId: string,
): Promise<SessionTimeline | null> {
  const tenant = MASTER_TENANT()
  const sess = await client.query(
    `SELECT id, status, patient_state, chief_complaint, urgency_level,
            scheduled_at, created_at, pet_id, client_id,
            video_recorded_at, soap_finalized_at, consent_at
       FROM clinical.consultation_sessions
      WHERE tenant_id = $1 AND id = $2::uuid AND vet_id = $3::uuid
      LIMIT 1`,
    [tenant, sessionId, vet.id],
  )
  const s = sess.rows[0]
  if (!s) return null

  const events: SessionEvent[] = []
  const push = (at: unknown, kind: string, label: string, detail: string | null = null) => {
    const t = iso(at)
    if (t) events.push({ at: t, kind, label, detail })
  }

  push(s.created_at, "session", "Consult requested", s.chief_complaint ?? null)
  if (s.scheduled_at) push(s.scheduled_at, "session", "Scheduled for")
  if (s.consent_at) push(s.consent_at, "consent", "Consents recorded")
  if (s.video_recorded_at) push(s.video_recorded_at, "video", "Video session recorded")
  if (s.soap_finalized_at) push(s.soap_finalized_at, "soap", "SOAP note finalized")

  const [assignRes, partRes, auditRes, recRes] = await Promise.all([
    client.query(
      `SELECT created_at, assignment_type, status, from_vet_id, to_vet_id
         FROM clinical.telemed_session_assignments
        WHERE tenant_id = $1 AND session_id = $2::uuid
        ORDER BY created_at ASC LIMIT 100`,
      [tenant, sessionId],
    ).catch(() => ({ rows: [] as any[] })),
    client.query(
      `SELECT display_name, email, join_time, leave_time, duration_seconds, status
         FROM clinical.consultation_video_participants
        WHERE tenant_id = $1 AND consultation_session_id = $2::uuid
        ORDER BY join_time ASC NULLS LAST LIMIT 100`,
      [tenant, sessionId],
    ).catch(() => ({ rows: [] as any[] })),
    client.query(
      `SELECT created_at, action, actor_type
         FROM clinical.telemed_audit_log
        WHERE tenant_id = $1 AND consultation_session_id = $2::uuid
        ORDER BY created_at ASC LIMIT 200`,
      [tenant, sessionId],
    ).catch(() => ({ rows: [] as any[] })),
    client.query(
      `SELECT created_at, status, provider
         FROM clinical.consult_recordings
        WHERE tenant_id = $1 AND session_id = $2::uuid
        ORDER BY created_at ASC LIMIT 20`,
      [tenant, sessionId],
    ).catch(() => ({ rows: [] as any[] })),
  ])

  for (const r of assignRes.rows) {
    push(
      r.created_at,
      "assignment",
      `Assignment: ${r.assignment_type} (${r.status})`,
      r.to_vet_id ? `to vet ${r.to_vet_id}` : null,
    )
  }
  const participants = partRes.rows.map((r: any) => {
    push(r.join_time, "video", `${r.display_name ?? "Participant"} joined`)
    push(r.leave_time, "video", `${r.display_name ?? "Participant"} left`)
    return {
      displayName: r.display_name ?? null,
      email: r.email ?? null,
      joinTime: iso(r.join_time),
      leaveTime: iso(r.leave_time),
      durationSeconds: r.duration_seconds == null ? null : Number(r.duration_seconds),
      status: r.status ?? null,
    }
  })
  for (const r of auditRes.rows) {
    push(r.created_at, "audit", `Audit: ${r.action}`, r.actor_type ? `by ${r.actor_type}` : null)
  }
  for (const r of recRes.rows) {
    push(r.created_at, "recording", `Recording (${r.provider}) — ${r.status}`)
  }

  const transcriptRes = await client
    .query(
      `SELECT message_count, character_count, fetched_at
         FROM clinical.consultation_chat_transcripts
        WHERE tenant_id = $1 AND consultation_session_id = $2::uuid
        LIMIT 1`,
      [tenant, sessionId],
    )
    .catch(() => ({ rows: [] as any[] }))
  const t = transcriptRes.rows[0]
  if (t) push(t.fetched_at, "transcript", "Chat transcript recorded")

  events.sort((a, b) => a.at.localeCompare(b.at))

  return {
    session: {
      id: s.id,
      status: s.status,
      patientState: s.patient_state ? String(s.patient_state).trim() : null,
      chiefComplaint: s.chief_complaint ?? null,
      urgencyLevel: s.urgency_level ?? null,
      scheduledAt: iso(s.scheduled_at),
      createdAt: iso(s.created_at) ?? "",
      petId: s.pet_id ?? null,
      clientId: s.client_id ?? null,
    },
    events,
    participants,
    transcript: {
      recorded: Boolean(t),
      messageCount: t?.message_count == null ? null : Number(t.message_count),
      characterCount: t?.character_count == null ? null : Number(t.character_count),
      fetchedAt: iso(t?.fetched_at),
    },
  }
}
