'use client';

import React from 'react';
import { useEffect as useEffectHk, useState as useStateHk } from 'react';

// ============================================================================
// LMS Cluster 6 — AI Teaching & Instructor surfaces.
//
// Component-coverage doctrine (Sunny, 2026-10-13): every table gets its
// component, shaped to the real lms.* columns (verified live against
// information_schema), standing in the shell now; hooks/APIs spin up fast
// later (after courses are authored). A component standing ready with an
// honest state is COMPLETE — it never shows demo data.
//
// This file carries ONLY the homes the component map marked owed for
// Cluster 6 (31 tables, 34 component instances — the 3 BOTH tables get an
// admin surface here plus a portal panel below). Before this file, the
// AI Teaching Sessions / AI Consent Gate / Human Escalation Queue / AI
// Instructor Config console tabs were DomainTabShell placeholders and the
// two standalone /admin/lms-ai-* routes were "No data yet" stubs.
//
// Read status today:
//   NO admin list route serves any Cluster 6 table (the 16 existing
//   /api/admin/lms/* routes cover other clusters), and /api/customer/learn
//   returns no AI data — so every section renders its real column
//   structure standing-ready until its read API lands. Four tables hold
//   real rows today (ai_rag_documents 59, ai_rag_chunks 270,
//   ai_teaching_sessions 2, ai_tutor_messages 3 — all under the
//   placeholder tenant); the sections do NOT claim those counts until
//   the read APIs expose them.
// ============================================================================

type Row = Record<string, any>;

interface ColDef {
  label: string;
  get: (r: Row) => string;
  right?: boolean;
}

// ------------------------------------------------------------------ helpers

const dash = '—';

function s(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  return String(v);
}

function idShort(v: any): string {
  const t = s(v);
  return t === dash ? dash : t.length > 13 ? `${t.slice(0, 8)}…` : t;
}

function dDate(v: any): string {
  if (!v) return dash;
  const dt = new Date(v);
  return Number.isNaN(dt.getTime()) ? s(v) : dt.toLocaleDateString();
}

function dDateTime(v: any): string {
  if (!v) return dash;
  const dt = new Date(v);
  return Number.isNaN(dt.getTime())
    ? s(v)
    : `${dt.toLocaleDateString()} ${dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function boolYN(v: any): string {
  if (v === null || v === undefined) return dash;
  return v ? 'Yes' : 'No';
}

function trunc(v: any, max = 90): string {
  const t = s(v);
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

function num(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const n = Number(v);
  return Number.isNaN(n) ? s(v) : n.toLocaleString();
}

/** Numeric scores (confidence, AI scores) — up to two decimals. */
function score(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const n = Number(v);
  return Number.isNaN(n) ? s(v) : String(Math.round(n * 100) / 100);
}

/** Estimated AI cost in dollars. */
function usd(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const n = Number(v);
  return Number.isNaN(n) ? s(v) : `$${n.toFixed(4)}`;
}

/** Seconds → "12m 30s" / "45s". */
function durationSecs(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const n = Number(v);
  if (Number.isNaN(n)) return s(v);
  if (n < 60) return `${n}s`;
  return `${Math.floor(n / 60)}m ${n % 60}s`;
}

function arrCount(v: any): string {
  return Array.isArray(v) ? String(v.length) : dash;
}

/** jsonb value → short one-line preview. */
function jsonBrief(v: any): string {
  if (v === null || v === undefined) return dash;
  try {
    return trunc(JSON.stringify(v), 60);
  } catch {
    return dash;
  }
}

/** jsonb object/array → how many entries it holds. */
function jsonCount(v: any): string {
  if (v === null || v === undefined) return dash;
  if (Array.isArray(v)) return String(v.length);
  if (typeof v === 'object') return String(Object.keys(v).length);
  return dash;
}

/** "entity_type · id…" for queue rows that point at another entity. */
function entityRef(type: any, id: any): string {
  if (!type && !id) return dash;
  return `${s(type)} · ${idShort(id)}`;
}


type Row = Record<string, any>;
type ListState = { rows: Row[] | null; live: boolean };

function useLmsList(url: string): ListState {
  const [state, setState] = useStateHk<ListState>({ rows: null, live: false });
  useEffectHk(() => {
    let cancelled = false;
    fetch(url, { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (cancelled) return;
        if (j && Array.isArray(j.data)) setState({ rows: j.data as Row[], live: true });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [url]);
  return state;
}

// ------------------------------------------------------------ shell pieces

function StatGrid({ stats }: { stats: { label: string; value: string; sub: string }[] }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      {stats.map((c) => (
        <div key={c.label} className="border border-border bg-card rounded-xl p-5">
          <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{c.label}</p>
          <p className="text-3xl font-bold text-foreground mt-2">{c.value}</p>
          <p className="text-[11px] text-muted-foreground mt-1">{c.sub}</p>
        </div>
      ))}
    </div>
  );
}

function SurfaceIntro({ children }: { children: React.ReactNode }) {
  return <p className="text-[13px] text-muted-foreground max-w-3xl">{children}</p>;
}

function LmsTableSection({
  title,
  description,
  table,
  columns,
  rows,
  live,
  panelOf,
}: {
  title: string;
  description: string;
  table: string;
  columns: ColDef[];
  rows?: Row[] | null;
  live?: boolean;
  panelOf?: string;
}) {
  const isLive = live === true;
  const data = rows ?? null;
  return (
    <div className={`space-y-3 ${panelOf ? 'pl-4 border-l-2 border-muted' : ''}`}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
          <p className="text-[13px] text-muted-foreground mt-0.5">{description}</p>
        </div>
        <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded bg-muted/60 text-muted-foreground">
          lms.{table}
          {panelOf ? ` \u00b7 panel of ${panelOf}` : ''}
          {isLive ? '' : ' \u00b7 API pending'}
        </span>
      </div>
      <div className="border border-border rounded-lg overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-muted/20">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.label}
                  className={`px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground ${col.right ? 'text-right' : 'text-left'}`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {!isLive ? (
              <tr className="border-t border-border">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                  Surface ready \u2014 shaped to lms.{table}. Its read API spins up after courses are authored; no records are shown until then.
                </td>
              </tr>
            ) : data === null ? (
              <tr className="border-t border-border">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                  Loading records from lms.{table}\u2026
                </td>
              </tr>
            ) : data.length === 0 ? (
              <tr className="border-t border-border">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                  No records in lms.{table} yet.
                </td>
              </tr>
            ) : (
              data.map((row, i) => (
                <tr key={row.id ?? i} className="border-t border-border">
                  {columns.map((col) => (
                    <td
                      key={col.label}
                      className={`px-4 py-2.5 text-[13px] text-foreground ${col.right ? 'text-right' : ''}`}
                    >
                      {col.get(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ============================================================================
// AI TEACHING SESSIONS — the AI instructor session records, with the
// per-turn conversation log, the tutor messages, the AI-generated session
// summaries, and the session telemetry as panels.
// Mounted as the console AI Teaching Sessions tab AND on
// /admin/lms-ai-teaching.
// ============================================================================

export function AiTeachingSessionsSurface() {
  const h_ai_teaching_sessions = useLmsList('/api/admin/lms/ai_teaching_sessions?limit=200');
  const h_ai_turn_logs = useLmsList('/api/admin/lms/ai_turn_logs?limit=200');
  const h_ai_tutor_messages = useLmsList('/api/admin/lms/ai_tutor_messages?limit=200');
  const h_ai_session_summaries = useLmsList('/api/admin/lms/ai_session_summaries?limit=200');
  const h_ai_session_telemetry = useLmsList('/api/admin/lms/ai_session_telemetry?limit=200');
  const stats = [
    { label: 'Teaching sessions', value: dash, sub: 'lms.ai_teaching_sessions · API pending' },
    { label: 'Tutor messages', value: dash, sub: 'lms.ai_tutor_messages · API pending' },
    { label: 'Session summaries', value: dash, sub: 'lms.ai_session_summaries · API pending' },
    { label: 'Telemetry events', value: dash, sub: 'lms.ai_session_telemetry · API pending' },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Every AI instructor session with a learner — which course and lesson, which persona taught it,
        how the conversation ran turn by turn, the messages exchanged with the AI tutor, the summary the
        AI wrote afterwards, and the telemetry the session streamed.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="AI Teaching Sessions"
        description="One row per learner AI-teaching session — course, lesson, persona, consent gate, status, turns, duration, and whether the session escalated to a human."
        table="ai_teaching_sessions"
          rows={h_ai_teaching_sessions.rows}
          live={h_ai_teaching_sessions.live}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Lesson', get: (r) => idShort(r.lesson_id) },
          { label: 'Persona', get: (r) => idShort(r.persona_id) },
          { label: 'Status', get: (r) => s(r.session_status) },
          { label: 'Started', get: (r) => dDateTime(r.started_at) },
          { label: 'Turns', get: (r) => num(r.total_turns), right: true },
          { label: 'Duration', get: (r) => durationSecs(r.total_duration_seconds) },
          { label: 'Mode', get: (r) => s(r.delivery_mode) },
          { label: 'Escalated', get: (r) => boolYN(r.escalation_triggered) },
        ]}
      />

      <LmsTableSection
        title="Turn Logs"
        description="The per-turn conversation log inside each session — the learner's message, the AI's response, the pedagogy signal read from the turn, and any escalation the turn triggered."
        table="ai_turn_logs"
          rows={h_ai_turn_logs.rows}
          live={h_ai_turn_logs.live}
        panelOf="ai_teaching_sessions"
        columns={[
          { label: 'Session', get: (r) => idShort(r.session_id) },
          { label: 'Turn', get: (r) => num(r.turn_number), right: true },
          { label: 'Learner Message', get: (r) => trunc(r.learner_message, 60) },
          { label: 'AI Response', get: (r) => trunc(r.ai_response, 60) },
          { label: 'Pedagogy Signal', get: (r) => s(r.pedagogy_signal) },
          { label: 'Confidence', get: (r) => score(r.signal_confidence), right: true },
          { label: 'Escalation', get: (r) => boolYN(r.is_escalation_triggered) },
          { label: 'Response Time', get: (r) => (r.response_time_ms === null || r.response_time_ms === undefined ? dash : `${num(r.response_time_ms)} ms`), right: true },
          { label: 'At', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="AI Tutor Messages"
        description="Messages exchanged with the AI tutor — role, content, type, and whether the message was flagged for human review."
        table="ai_tutor_messages"
          rows={h_ai_tutor_messages.rows}
          live={h_ai_tutor_messages.live}
        panelOf="ai_teaching_sessions"
        columns={[
          { label: 'Session', get: (r) => idShort(r.session_id) },
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Role', get: (r) => s(r.message_role) },
          { label: 'Message', get: (r) => trunc(r.message_content, 70) },
          { label: 'Type', get: (r) => s(r.message_type) },
          { label: 'Flagged', get: (r) => boolYN(r.is_flagged_for_review) },
          { label: 'Sent', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Session Summaries"
        description="The AI-generated summary of each teaching session — narrative, key takeaways, areas of struggle and strength, recommended next steps, and human verification."
        table="ai_session_summaries"
          rows={h_ai_session_summaries.rows}
          live={h_ai_session_summaries.live}
        panelOf="ai_teaching_sessions"
        columns={[
          { label: 'Session', get: (r) => idShort(r.session_id) },
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Summary', get: (r) => trunc(r.summary_text, 70) },
          { label: 'Takeaways', get: (r) => arrCount(r.key_takeaways), right: true },
          { label: 'Struggles', get: (r) => arrCount(r.areas_of_struggle), right: true },
          { label: 'Strengths', get: (r) => arrCount(r.areas_of_strength), right: true },
          { label: 'Human Verified', get: (r) => boolYN(r.is_human_verified) },
          { label: 'Created', get: (r) => dDate(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Session Telemetry"
        description="Telemetry events streamed from AI teaching sessions (and roleplay sessions) — metric type and value as recorded."
        table="ai_session_telemetry"
          rows={h_ai_session_telemetry.rows}
          live={h_ai_session_telemetry.live}
        panelOf="ai_teaching_sessions"
        columns={[
          { label: 'Session', get: (r) => idShort(r.session_id) },
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Metric', get: (r) => s(r.metric_type) },
          { label: 'Value', get: (r) => score(r.metric_value), right: true },
          { label: 'Recorded', get: (r) => dDateTime(r.recorded_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// AI CONSENT GATE — per-learner, per-enrollment consent state for
// AI-guided instruction: granted, revoked, expired. The admin home of
// ai_consent_gates; the learner's own home is the AI Tutor panel on the
// Learn page.
// Mounted as the console AI Consent Gate tab.
// ============================================================================

export function AiConsentSurface() {
  const h_ai_consent_gates = useLmsList('/api/admin/lms/ai_consent_gates?limit=200');
  const stats = [
    { label: 'Consent records', value: dash, sub: 'lms.ai_consent_gates · API pending' },
    { label: 'Granted', value: dash, sub: 'consent_status = granted' },
    { label: 'Revoked', value: dash, sub: 'consent_status = revoked' },
    { label: 'Expired', value: dash, sub: 'consent_status = expired' },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Consent state for AI-guided instruction, per learner and enrollment — the scope consented to,
        when it was granted, revoked, or expires, and the consent document behind it. No AI teaching
        session runs without a granted gate.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="AI Consent Gates"
        description="Per-learner, per-enrollment consent for AI-guided instruction — status, scope, grant/revoke/expire timestamps, and the stored consent document."
        table="ai_consent_gates"
          rows={h_ai_consent_gates.rows}
          live={h_ai_consent_gates.live}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Enrollment', get: (r) => idShort(r.enrollment_id) },
          { label: 'Status', get: (r) => s(r.consent_status) },
          { label: 'Scope', get: (r) => s(r.consent_scope) },
          { label: 'Granted', get: (r) => dDateTime(r.granted_at) },
          { label: 'Revoked', get: (r) => (r.revoked_at ? dDateTime(r.revoked_at) : 'No') },
          { label: 'Expires', get: (r) => dDateTime(r.expires_at) },
          { label: 'Document', get: (r) => (r.consent_document_path ? 'Stored' : dash) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// HUMAN ESCALATION — the routing queue AI cases wait in, the routing
// rules/records that assign them to humans, and the safety incidents AI
// monitoring raised.
// Mounted as the console Human Escalation Queue tab.
// NOTE: lms.ai_safety_incidents is also named in the Safety Incidents
// placeholder (Cluster 7's tab) — that naming belongs to Cluster 7 and
// stays until that cluster mounts its surface; the table's Cluster 6
// home is this surface.
// ============================================================================

export function AiEscalationSurface() {
  const h_ai_escalation_queue = useLmsList('/api/admin/lms/ai_escalation_queue?limit=200');
  const h_human_escalation_routing = useLmsList('/api/admin/lms/human_escalation_routing?limit=200');
  const h_ai_safety_incidents = useLmsList('/api/admin/lms/ai_safety_incidents?limit=200');
  const stats = [
    { label: 'Queued escalations', value: dash, sub: 'lms.ai_escalation_queue · API pending' },
    { label: 'Routing records', value: dash, sub: 'lms.human_escalation_routing · API pending' },
    { label: 'Safety incidents', value: dash, sub: 'lms.ai_safety_incidents · API pending' },
    { label: 'Unresolved', value: dash, sub: 'is_resolved = false' },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        When the AI hits its limits — a struggling learner, a safety flag, a question it should not
        answer — the case escalates to a human. This is the queue those cases wait in, how they are
        routed and assigned, and the safety incidents AI monitoring raised along the way.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Escalation Queue"
        description="The routing queue for AI escalations — position, whether routing was automatic, the role routed to, and acknowledgement."
        table="ai_escalation_queue"
          rows={h_ai_escalation_queue.rows}
          live={h_ai_escalation_queue.live}
        columns={[
          { label: 'Escalation', get: (r) => idShort(r.escalation_id) },
          { label: 'Position', get: (r) => num(r.queue_position), right: true },
          { label: 'Auto-routed', get: (r) => boolYN(r.is_auto_routed) },
          { label: 'Routed To', get: (r) => s(r.routed_to_role) },
          { label: 'Routed', get: (r) => dDateTime(r.routed_at) },
          { label: 'Acknowledged', get: (r) => (r.acknowledged_at ? dDateTime(r.acknowledged_at) : 'Not yet') },
          { label: 'Queued', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Human Escalation Routing"
        description="Routing records assigning escalated cases to humans — type, priority, assignee or role, status, and resolution."
        table="human_escalation_routing"
          rows={h_human_escalation_routing.rows}
          live={h_human_escalation_routing.live}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Session', get: (r) => idShort(r.session_id) },
          { label: 'Type', get: (r) => s(r.escalation_type) },
          { label: 'Priority', get: (r) => s(r.priority) },
          { label: 'Assigned To', get: (r) => idShort(r.assigned_to) },
          { label: 'Role', get: (r) => s(r.assigned_role) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Raised', get: (r) => dDateTime(r.created_at) },
          { label: 'Resolved', get: (r) => (r.resolved_at ? dDateTime(r.resolved_at) : 'Open') },
        ]}
      />

      <LmsTableSection
        title="AI Safety Incidents"
        description="Safety incidents raised by AI monitoring — the filter that fired, the incident type and severity, the action taken, and resolution."
        table="ai_safety_incidents"
          rows={h_ai_safety_incidents.rows}
          live={h_ai_safety_incidents.live}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Session', get: (r) => idShort(r.session_id) },
          { label: 'Type', get: (r) => s(r.incident_type) },
          { label: 'Severity', get: (r) => s(r.severity) },
          { label: 'Action Taken', get: (r) => s(r.action_taken) },
          { label: 'Resolved', get: (r) => boolYN(r.is_resolved) },
          { label: 'Resolved By', get: (r) => idShort(r.resolved_by) },
          { label: 'Detected', get: (r) => dDateTime(r.created_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// AI INSTRUCTOR CONFIG — the personas that teach, their per-persona
// configuration and co-instructor assignments, the model configurations
// behind them, the prompt templates they run, the safety filters applied
// to every interaction, and the usage metering that costs it all.
// Mounted as the console AI Instructor Config tab AND on
// /admin/lms-ai-instructor.
// ============================================================================

export function AiInstructorConfigSurface() {
  const h_ai_instructor_personas = useLmsList('/api/admin/lms/ai_instructor_personas?limit=200');
  const h_ai_persona_configurations = useLmsList('/api/admin/lms/ai_persona_configurations?limit=200');
  const h_ai_co_instructor_assignments = useLmsList('/api/admin/lms/ai_co_instructor_assignments?limit=200');
  const h_ai_model_configs = useLmsList('/api/admin/lms/ai_model_configs?limit=200');
  const h_ai_prompt_templates = useLmsList('/api/admin/lms/ai_prompt_templates?limit=200');
  const h_ai_safety_filters = useLmsList('/api/admin/lms/ai_safety_filters?limit=200');
  const h_ai_usage_tracking = useLmsList('/api/admin/lms/ai_usage_tracking?limit=200');
  const stats = [
    { label: 'Personas', value: dash, sub: 'lms.ai_instructor_personas · API pending' },
    { label: 'Model configs', value: dash, sub: 'lms.ai_model_configs · API pending' },
    { label: 'Prompt templates', value: dash, sub: 'lms.ai_prompt_templates · API pending' },
    { label: 'Safety filters', value: dash, sub: 'lms.ai_safety_filters · API pending' },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        The AI instructor&apos;s configuration: the personas learners meet (voice, tone, personality),
        the settings behind each persona and where each is assigned as co-instructor, the models that
        power them, the prompt templates they run, the safety filters guarding every interaction, and
        the usage metering that tracks tokens and cost.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="AI Instructor Personas"
        description="AI instructor personas — display name, voice profile, personality traits, default tone, co-instructor flag, and active state."
        table="ai_instructor_personas"
          rows={h_ai_instructor_personas.rows}
          live={h_ai_instructor_personas.live}
        columns={[
          { label: 'Persona', get: (r) => s(r.display_name) },
          { label: 'Name', get: (r) => s(r.name) },
          { label: 'Voice', get: (r) => s(r.voice_profile) },
          { label: 'Traits', get: (r) => jsonBrief(r.personality_traits) },
          { label: 'Default Tone', get: (r) => s(r.tone_default) },
          { label: 'Co-instructor', get: (r) => boolYN(r.is_co_instructor) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Persona Configurations"
        description="Per-persona configuration detail — the key/value settings beyond the persona row itself, and whether each can be overridden."
        table="ai_persona_configurations"
          rows={h_ai_persona_configurations.rows}
          live={h_ai_persona_configurations.live}
        panelOf="ai_instructor_personas"
        columns={[
          { label: 'Persona', get: (r) => idShort(r.persona_id) },
          { label: 'Key', get: (r) => s(r.config_key) },
          { label: 'Value', get: (r) => jsonBrief(r.config_value) },
          { label: 'Overridable', get: (r) => boolYN(r.is_overridable) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="Co-instructor Assignments"
        description="Personas assigned as co-instructor on a course — who assigned them, the permissions they teach with, and active state."
        table="ai_co_instructor_assignments"
          rows={h_ai_co_instructor_assignments.rows}
          live={h_ai_co_instructor_assignments.live}
        panelOf="ai_instructor_personas"
        columns={[
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Persona', get: (r) => idShort(r.persona_id) },
          { label: 'Assigned By', get: (r) => idShort(r.assigned_by) },
          { label: 'Permissions', get: (r) => (r.permissions ? `${jsonCount(r.permissions)} granted` : dash) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Assigned', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="AI Model Configurations"
        description="LLM model configurations — provider, version, endpoint, token and temperature limits, capabilities, per-1k pricing, and which config is the default."
        table="ai_model_configs"
          rows={h_ai_model_configs.rows}
          live={h_ai_model_configs.live}
        columns={[
          { label: 'Model', get: (r) => s(r.model_name) },
          { label: 'Provider', get: (r) => s(r.model_provider) },
          { label: 'Version', get: (r) => s(r.model_version) },
          { label: 'Max Tokens', get: (r) => num(r.max_tokens), right: true },
          { label: 'Temperature', get: (r) => score(r.temperature), right: true },
          { label: 'Capabilities', get: (r) => arrCount(r.capabilities), right: true },
          { label: 'Default', get: (r) => boolYN(r.is_default) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="AI Prompt Templates"
        description="Reusable prompt templates for AI instructor and tutor functions — category, the model config they run on, variable count, and active state."
        table="ai_prompt_templates"
          rows={h_ai_prompt_templates.rows}
          live={h_ai_prompt_templates.live}
        columns={[
          { label: 'Template', get: (r) => s(r.template_name) },
          { label: 'Category', get: (r) => s(r.template_category) },
          { label: 'Model Config', get: (r) => idShort(r.model_config_id) },
          { label: 'Variables', get: (r) => jsonCount(r.variables), right: true },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="AI Safety Filters"
        description="Safety filter rules and configuration applied to AI interactions — filter type, what happens when one triggers, and active state."
        table="ai_safety_filters"
          rows={h_ai_safety_filters.rows}
          live={h_ai_safety_filters.live}
        columns={[
          { label: 'Filter', get: (r) => s(r.filter_name) },
          { label: 'Type', get: (r) => s(r.filter_type) },
          { label: 'On Trigger', get: (r) => s(r.action_on_trigger) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <LmsTableSection
        title="AI Usage Tracking"
        description="AI usage metering for cost and quota tracking — model, token counts, estimated cost, and usage type per call."
        table="ai_usage_tracking"
          rows={h_ai_usage_tracking.rows}
          live={h_ai_usage_tracking.live}
        columns={[
          { label: 'User', get: (r) => idShort(r.user_id) },
          { label: 'Model', get: (r) => s(r.model_name) },
          { label: 'Type', get: (r) => s(r.usage_type) },
          { label: 'Input Tokens', get: (r) => num(r.input_tokens), right: true },
          { label: 'Output Tokens', get: (r) => num(r.output_tokens), right: true },
          { label: 'Total Tokens', get: (r) => num(r.total_tokens), right: true },
          { label: 'Est. Cost', get: (r) => usd(r.estimated_cost), right: true },
          { label: 'At', get: (r) => dDateTime(r.created_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// AI CONTENT STUDIO — AI-generated content and the humans who approve it:
// content drafts, the approval queue they wait in, generated lectures
// (with their own approval queue as a panel), assessment generation jobs,
// and generated test cases.
// Mounted as the console AI Content Studio tab.
// ============================================================================

export function AiContentStudioSurface() {
  const h_ai_content_drafts = useLmsList('/api/admin/lms/ai_content_drafts?limit=200');
  const h_ai_content_approval_queue = useLmsList('/api/admin/lms/ai_content_approval_queue?limit=200');
  const h_ai_generated_lectures = useLmsList('/api/admin/lms/ai_generated_lectures?limit=200');
  const h_ai_lecture_approval_queue = useLmsList('/api/admin/lms/ai_lecture_approval_queue?limit=200');
  const h_ai_assessment_generation_jobs = useLmsList('/api/admin/lms/ai_assessment_generation_jobs?limit=200');
  const h_ai_test_case_generation = useLmsList('/api/admin/lms/ai_test_case_generation?limit=200');
  const stats = [
    { label: 'Content drafts', value: dash, sub: 'lms.ai_content_drafts · API pending' },
    { label: 'Awaiting approval', value: dash, sub: 'lms.ai_content_approval_queue · API pending' },
    { label: 'Generated lectures', value: dash, sub: 'lms.ai_generated_lectures · API pending' },
    { label: 'Generation jobs', value: dash, sub: 'lms.ai_assessment_generation_jobs · API pending' },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Content the AI drafts for the academy — and the human review every piece passes through before
        a learner ever sees it: drafts by type and target, the approval queue, generated lectures and
        their lecture-specific reviews, assessment generation jobs, and generated test cases.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="AI Content Drafts"
        description="AI-generated draft content — draft type, the entity it targets, the model and prompt behind it, and its review state."
        table="ai_content_drafts"
          rows={h_ai_content_drafts.rows}
          live={h_ai_content_drafts.live}
        columns={[
          { label: 'Type', get: (r) => s(r.draft_type) },
          { label: 'Target', get: (r) => entityRef(r.target_entity_type, r.target_entity_id) },
          { label: 'Model', get: (r) => s(r.generation_model) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Requested By', get: (r) => idShort(r.requested_by) },
          { label: 'Reviewed By', get: (r) => idShort(r.reviewed_by) },
          { label: 'Created', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="AI Content Approval Queue"
        description="The review queue for AI-generated content entities awaiting human approval — entity, priority, review status, and reviewer."
        table="ai_content_approval_queue"
          rows={h_ai_content_approval_queue.rows}
          live={h_ai_content_approval_queue.live}
        columns={[
          { label: 'Entity', get: (r) => entityRef(r.entity_type, r.entity_id) },
          { label: 'Requested By', get: (r) => s(r.requested_by) },
          { label: 'Priority', get: (r) => s(r.priority) },
          { label: 'Status', get: (r) => s(r.review_status) },
          { label: 'Reviewed By', get: (r) => idShort(r.reviewed_by) },
          { label: 'Reviewed', get: (r) => (r.reviewed_at ? dDateTime(r.reviewed_at) : 'Awaiting') },
          { label: 'Queued', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="AI Generated Lectures"
        description="AI-generated lectures per lesson and persona — lecture type, version, the model that wrote them, and approval state."
        table="ai_generated_lectures"
          rows={h_ai_generated_lectures.rows}
          live={h_ai_generated_lectures.live}
        columns={[
          { label: 'Lesson', get: (r) => idShort(r.lesson_id) },
          { label: 'Persona', get: (r) => idShort(r.persona_id) },
          { label: 'Type', get: (r) => s(r.lecture_type) },
          { label: 'Version', get: (r) => num(r.version_number), right: true },
          { label: 'Model', get: (r) => s(r.generation_model) },
          { label: 'Approval', get: (r) => s(r.approval_status) },
          { label: 'Approved By', get: (r) => idShort(r.approved_by) },
          { label: 'Created', get: (r) => dDate(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Lecture Approval Queue"
        description="The review queue specific to AI-generated lectures — review status, reviewer, notes, and the revision instructions sent back."
        table="ai_lecture_approval_queue"
          rows={h_ai_lecture_approval_queue.rows}
          live={h_ai_lecture_approval_queue.live}
        panelOf="ai_generated_lectures"
        columns={[
          { label: 'Lecture', get: (r) => idShort(r.lecture_id) },
          { label: 'Status', get: (r) => s(r.review_status) },
          { label: 'Reviewed By', get: (r) => idShort(r.reviewed_by) },
          { label: 'Reviewed', get: (r) => (r.reviewed_at ? dDateTime(r.reviewed_at) : 'Awaiting') },
          { label: 'Notes', get: (r) => trunc(r.review_notes, 60) },
          { label: 'Revision Instructions', get: (r) => trunc(r.revision_instructions, 60) },
          { label: 'Queued', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Assessment Generation Jobs"
        description="Async AI jobs that generate assessment items for a course or lesson — job type, model, status, and the approval each finished job needs."
        table="ai_assessment_generation_jobs"
          rows={h_ai_assessment_generation_jobs.rows}
          live={h_ai_assessment_generation_jobs.live}
        columns={[
          { label: 'Job Type', get: (r) => s(r.job_type) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Lesson', get: (r) => idShort(r.lesson_id) },
          { label: 'Model', get: (r) => s(r.generation_model) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Requested By', get: (r) => idShort(r.requested_by) },
          { label: 'Approved By', get: (r) => idShort(r.approved_by) },
          { label: 'Created', get: (r) => dDateTime(r.created_at) },
          { label: 'Completed', get: (r) => (r.completed_at ? dDateTime(r.completed_at) : 'Running') },
        ]}
      />

      <LmsTableSection
        title="AI Test Case Generation"
        description="AI-generated test cases and practice items for coding exercises — the generated set, its model, and approval state."
        table="ai_test_case_generation"
          rows={h_ai_test_case_generation.rows}
          live={h_ai_test_case_generation.live}
        columns={[
          { label: 'Coding Exercise', get: (r) => idShort(r.coding_exercise_id) },
          { label: 'Test Cases', get: (r) => jsonCount(r.generated_test_cases), right: true },
          { label: 'Model', get: (r) => s(r.generation_model) },
          { label: 'Approved', get: (r) => boolYN(r.is_approved) },
          { label: 'Approved By', get: (r) => idShort(r.approved_by) },
          { label: 'Generated', get: (r) => dDateTime(r.created_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// RAG CORPUS — the retrieval corpus the AI tutor answers from: the
// configured sources, the documents ingested from them, the embedded
// chunks each document was split into, and the retrieval queries run
// against the corpus.
// Mounted as the console RAG Corpus tab.
// ============================================================================

export function AiRagCorpusSurface() {
  const h_rag_sources = useLmsList('/api/admin/lms/rag_sources?limit=200');
  const h_ai_rag_documents = useLmsList('/api/admin/lms/ai_rag_documents?limit=200');
  const h_ai_rag_chunks = useLmsList('/api/admin/lms/ai_rag_chunks?limit=200');
  const h_ai_rag_queries = useLmsList('/api/admin/lms/ai_rag_queries?limit=200');
  const stats = [
    { label: 'RAG sources', value: dash, sub: 'lms.rag_sources · API pending' },
    { label: 'Documents', value: dash, sub: 'lms.ai_rag_documents · API pending' },
    { label: 'Chunks', value: dash, sub: 'lms.ai_rag_chunks · API pending' },
    { label: 'Retrieval queries', value: dash, sub: 'lms.ai_rag_queries · API pending' },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        The knowledge base the AI tutor retrieves from: the sources configured to feed it, every
        document ingested from them, the embedded text chunks each document was split into, and the
        retrieval queries learners&apos; questions have run against the corpus.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="RAG Sources"
        description="Configured sources feeding the RAG corpus — role in retrieval, pathway, chunk strategy, authority rank, and learner-facing state."
        table="rag_sources"
          rows={h_rag_sources.rows}
          live={h_rag_sources.live}
        columns={[
          { label: 'Source', get: (r) => s(r.title) },
          { label: 'Code', get: (r) => s(r.source_code) },
          { label: 'Role', get: (r) => s(r.rag_role) },
          { label: 'Pathway', get: (r) => idShort(r.primary_pathway_id) },
          { label: 'Chunk Strategy', get: (r) => s(r.chunk_strategy) },
          { label: 'Authority', get: (r) => num(r.authority_rank), right: true },
          { label: 'Learner-facing', get: (r) => boolYN(r.learner_facing) },
          { label: 'Safety Flag', get: (r) => boolYN(r.safety_flag) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
        ]}
      />

      <LmsTableSection
        title="RAG Documents"
        description="Source documents ingested for retrieval-augmented tutoring — type, author, chunking and embedding settings, and processing status."
        table="ai_rag_documents"
          rows={h_ai_rag_documents.rows}
          live={h_ai_rag_documents.live}
        columns={[
          { label: 'Document', get: (r) => trunc(r.title, 50) },
          { label: 'Type', get: (r) => s(r.document_type) },
          { label: 'Author', get: (r) => s(r.author) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Chunks', get: (r) => num(r.total_chunks), right: true },
          { label: 'Pages', get: (r) => num(r.total_pages), right: true },
          { label: 'Embedding', get: (r) => s(r.embedding_model) },
          { label: 'Status', get: (r) => s(r.processing_status) },
          { label: 'Ingested', get: (r) => dDate(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="RAG Chunks"
        description="The chunked, embedded text segments of RAG documents — position in the document, section, page, token count, and embedding model."
        table="ai_rag_chunks"
          rows={h_ai_rag_chunks.rows}
          live={h_ai_rag_chunks.live}
        panelOf="ai_rag_documents"
        columns={[
          { label: 'Document', get: (r) => idShort(r.document_id) },
          { label: 'Chunk', get: (r) => num(r.chunk_index), right: true },
          { label: 'Section', get: (r) => s(r.section_heading) },
          { label: 'Page', get: (r) => num(r.page_number), right: true },
          { label: 'Content', get: (r) => trunc(r.content, 70) },
          { label: 'Tokens', get: (r) => num(r.content_tokens), right: true },
          { label: 'Embedding', get: (r) => s(r.embedding_model) },
        ]}
      />

      <LmsTableSection
        title="RAG Queries"
        description="Retrieval queries run against the corpus — the question asked, the model used, token and latency cost, and the learner's feedback on the answer."
        table="ai_rag_queries"
          rows={h_ai_rag_queries.rows}
          live={h_ai_rag_queries.live}
        panelOf="ai_rag_documents"
        columns={[
          { label: 'User', get: (r) => idShort(r.user_id) },
          { label: 'Query', get: (r) => trunc(r.query_text, 60) },
          { label: 'Model', get: (r) => s(r.model_used) },
          { label: 'Chunks Retrieved', get: (r) => arrCount(r.retrieved_chunk_ids), right: true },
          { label: 'Tokens', get: (r) => num(r.total_tokens), right: true },
          { label: 'Latency', get: (r) => (r.latency_ms === null || r.latency_ms === undefined ? dash : `${num(r.latency_ms)} ms`), right: true },
          { label: 'Rating', get: (r) => score(r.feedback_rating), right: true },
          { label: 'Asked', get: (r) => dDateTime(r.created_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// AI ASSESSMENT & REMEDIATION — the AI's competency verdicts on learners
// and the remediation it recommends from them. The admin homes of
// ai_competency_assessments and ai_remediation_recommendations; the
// learner's own homes are the AI Tutor panel on the Learn page.
// Mounted as the console AI Assessment & Remediation tab.
// ============================================================================

export function AiAssessmentSurface() {
  const h_ai_competency_assessments = useLmsList('/api/admin/lms/ai_competency_assessments?limit=200');
  const h_ai_remediation_recommendations = useLmsList('/api/admin/lms/ai_remediation_recommendations?limit=200');
  const stats = [
    { label: 'Competency assessments', value: dash, sub: 'lms.ai_competency_assessments · API pending' },
    { label: 'Awaiting verification', value: dash, sub: 'human_verification_required = true' },
    { label: 'Recommendations', value: dash, sub: 'lms.ai_remediation_recommendations · API pending' },
    { label: 'Acted upon', value: dash, sub: 'is_acted_upon = true' },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        The AI&apos;s scored verdicts on learner competency — confidence, feedback, and the human
        verification each verdict requires before it counts — and the remediation the AI recommends
        for learners who are struggling, with whether anyone acted on it.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="AI Competency Assessments"
        description="AI-scored competency verdicts per learner and skill — confidence, AI feedback, human verification state, and the final competency level."
        table="ai_competency_assessments"
          rows={h_ai_competency_assessments.rows}
          live={h_ai_competency_assessments.live}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Skill', get: (r) => idShort(r.skill_id) },
          { label: 'Confidence', get: (r) => score(r.ai_confidence_score), right: true },
          { label: 'AI Feedback', get: (r) => trunc(r.ai_feedback, 60) },
          { label: 'Final Level', get: (r) => s(r.final_competency_level) },
          { label: 'Human Verified', get: (r) => boolYN(r.human_verified) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Assessed', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="AI Remediation Recommendations"
        description="AI-recommended remediation actions for struggling learners — type, priority, the skill or attempt behind them, and whether they were acted upon."
        table="ai_remediation_recommendations"
          rows={h_ai_remediation_recommendations.rows}
          live={h_ai_remediation_recommendations.live}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Type', get: (r) => s(r.recommendation_type) },
          { label: 'Priority', get: (r) => s(r.priority) },
          { label: 'Skill', get: (r) => idShort(r.skill_id) },
          { label: 'AI Generated', get: (r) => boolYN(r.is_ai_generated) },
          { label: 'Acted Upon', get: (r) => boolYN(r.is_acted_upon) },
          { label: 'Acted', get: (r) => (r.acted_upon_at ? dDateTime(r.acted_upon_at) : dash) },
          { label: 'Recommended', get: (r) => dDateTime(r.created_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// ROLEPLAY STUDIO — the roleplay scenarios learners practice against the
// AI, and the AI evaluations of their practice sessions (a panel of the
// learner-facing roleplay_sessions, whose home is the Learn page).
// Mounted as the console Roleplay Studio tab.
// ============================================================================

export function AiRoleplaySurface() {
  const h_roleplay_scenarios = useLmsList('/api/admin/lms/roleplay_scenarios?limit=200');
  const h_ai_roleplay_evaluations = useLmsList('/api/admin/lms/ai_roleplay_evaluations?limit=200');
  const stats = [
    { label: 'Scenarios', value: dash, sub: 'lms.roleplay_scenarios · API pending' },
    { label: 'Published', value: dash, sub: 'is_published = true' },
    { label: 'AI evaluations', value: dash, sub: 'lms.ai_roleplay_evaluations · API pending' },
    { label: 'Human verified', value: dash, sub: 'human_verified = true' },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Roleplay practice: the scenarios the academy authors for learners to rehearse client
        conversations against the AI — and the AI evaluations of each practice session, with the
        final score a human verified.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Roleplay Scenarios"
        description="Roleplay scenario definitions for AI practice — course and lesson, the persona played, rubric, and published state."
        table="roleplay_scenarios"
          rows={h_roleplay_scenarios.rows}
          live={h_roleplay_scenarios.live}
        columns={[
          { label: 'Scenario', get: (r) => trunc(r.title, 50) },
          { label: 'Type', get: (r) => s(r.scenario_type) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Lesson', get: (r) => idShort(r.lesson_id) },
          { label: 'Persona', get: (r) => idShort(r.persona_id) },
          { label: 'AI Generated', get: (r) => boolYN(r.is_ai_generated) },
          { label: 'Published', get: (r) => boolYN(r.is_published) },
          { label: 'Created', get: (r) => dDate(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="AI Roleplay Evaluations"
        description="AI evaluations of learner roleplay sessions — the AI's score and feedback against the rubric, human verification, and the final score."
        table="ai_roleplay_evaluations"
          rows={h_ai_roleplay_evaluations.rows}
          live={h_ai_roleplay_evaluations.live}
        panelOf="roleplay_sessions"
        columns={[
          { label: 'Session', get: (r) => idShort(r.roleplay_session_id) },
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'AI Score', get: (r) => score(r.ai_overall_score), right: true },
          { label: 'AI Feedback', get: (r) => trunc(r.ai_feedback, 60) },
          { label: 'Human Verified', get: (r) => boolYN(r.human_verified) },
          { label: 'Final Score', get: (r) => score(r.final_score), right: true },
          { label: 'Evaluated', get: (r) => dDateTime(r.created_at) },
        ]}
      />
    </div>
  );
}

// ------------------------------------------------------------ portal pieces

function PortalPanelShell({
  label,
  intro,
  children,
}: {
  label: string;
  intro: string;
  children: React.ReactNode;
}) {
  return (
    <section aria-label={label} className="space-y-5">
      <div>
        <h2 className="text-[15px] font-semibold text-foreground">{label}</h2>
        <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">{intro}</p>
      </div>
      {children}
    </section>
  );
}

function PortalTableSection({
  title,
  description,
  table,
  columns,
  emptyText,
}: {
  title: string;
  description: string;
  table: string;
  columns: ColDef[];
  /** Honest empty copy for a table with no rows for this learner yet. */
  emptyText?: string;
}) {
  return (
    <div className="space-y-2.5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-[14px] font-semibold text-foreground">{title}</h3>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{description}</p>
        </div>
        <span className="shrink-0 rounded bg-muted/60 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          lms.{table}
          {' · API pending'}
        </span>
      </div>
      <div className="overflow-hidden rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted/20">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.label}
                  className={`px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground ${col.right ? 'text-right' : 'text-left'}`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="border-t">
              <td colSpan={columns.length} className="px-4 py-6 text-center text-[12.5px] text-muted-foreground">
                {emptyText ?? `Surface ready — shaped to lms.${table}. Its read API spins up after courses are authored; no records are shown until then.`}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ============================================================================
// PORTAL — AI Tutor: the learner's own AI consent state, the AI's
// competency verdicts on them, the practice the AI recommended, and
// their roleplay practice sessions.
// ============================================================================

export function AiTutorPortalPanel() {
  return (
    <PortalPanelShell
      label="AI tutor"
      intro="Your AI-guided learning: your consent for AI instruction, the AI's assessments of your skills, the practice it recommends for you, and your roleplay practice sessions."
    >
      <PortalTableSection
        title="My AI Consent"
        description="Your consent state for AI-guided instruction — scope, and when it was granted or expires."
        table="ai_consent_gates"
        emptyText="No AI instruction consent on file yet — your consent choice will appear here."
        columns={[
          { label: 'Status', get: (r) => s(r.consent_status) },
          { label: 'Scope', get: (r) => s(r.consent_scope) },
          { label: 'Granted', get: (r) => dDateTime(r.granted_at) },
          { label: 'Expires', get: (r) => dDateTime(r.expires_at) },
        ]}
      />

      <PortalTableSection
        title="My AI Competency Results"
        description="The AI's competency verdicts on your work — its feedback, and the final level once a human verifies it."
        table="ai_competency_assessments"
        emptyText="No AI competency assessments yet — results will appear here as you complete assessed work."
        columns={[
          { label: 'Skill', get: (r) => idShort(r.skill_id) },
          { label: 'AI Feedback', get: (r) => trunc(r.ai_feedback, 60) },
          { label: 'Final Level', get: (r) => s(r.final_competency_level) },
          { label: 'Human Verified', get: (r) => boolYN(r.human_verified) },
          { label: 'Assessed', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <PortalTableSection
        title="Recommended For Me"
        description="Practice and remediation the AI recommends for you — and whether you've acted on it."
        table="ai_remediation_recommendations"
        emptyText="No recommendations right now — when the AI spots something to work on, it will appear here."
        columns={[
          { label: 'Type', get: (r) => s(r.recommendation_type) },
          { label: 'Priority', get: (r) => s(r.priority) },
          { label: 'Skill', get: (r) => idShort(r.skill_id) },
          { label: 'Acted Upon', get: (r) => boolYN(r.is_acted_upon) },
          { label: 'Recommended', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <PortalTableSection
        title="My Roleplay Practice"
        description="Your roleplay practice sessions — status, the AI's score, and human verification."
        table="roleplay_sessions"
        emptyText="No roleplay practice yet — sessions you start will appear here."
        columns={[
          { label: 'Scenario', get: (r) => idShort(r.scenario_id) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Started', get: (r) => dDateTime(r.started_at) },
          { label: 'Ended', get: (r) => (r.ended_at ? dDateTime(r.ended_at) : 'In progress') },
          { label: 'AI Score', get: (r) => score(r.ai_score), right: true },
          { label: 'Human Verified', get: (r) => boolYN(r.human_verified) },
        ]}
      />
    </PortalPanelShell>
  );
}
