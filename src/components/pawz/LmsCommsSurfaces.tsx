'use client';

import React, { useEffect, useState } from 'react';

// ============================================================================
// LMS Cluster 7 — Support, Comms & Notifications surfaces.
//
// Component-coverage doctrine (Sunny, 2026-10-13): every table gets its
// component, shaped to the real lms.* columns (verified live against
// information_schema), standing in the shell now; hooks/APIs spin up fast
// later. A component standing ready with an honest state is COMPLETE — it
// never shows demo data.
//
// This file carries ONLY the homes the component map marked owed for
// Cluster 7 (23 tables). Before this file, 7 of them were named only in
// DomainTabShell placeholders in the LMS console and 16 had no surface.
//
// Read status today:
//   LIVE — every Cluster 7 table now has an /api/admin/lms/* list route
//   in the established adminList pattern (announcements pre-existed; the
//   other 22 were built with this cluster), so each admin section reads
//   through useLmsList and renders its honest empty state when the route
//   answers. Where PostgREST does not expose a table, the hook falls back
//   to the standing-ready state rather than claiming an empty table.
//   The portal panels read learner-scoped rows from /api/customer/learn
//   (announcements for the learner's courses, their messages, threads,
//   notifications, preferences, reminders, check-ins, and the resource
//   directories). All Cluster 7 tables hold 0 rows today.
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

function money(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const n = Number(v);
  return Number.isNaN(n) ? s(v) : `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
}

function strList(v: any): string {
  if (!Array.isArray(v) || v.length === 0) return dash;
  return v.map(String).join(', ');
}

function cityState(r: Row): string {
  const parts = [r.city, r.state].filter((x) => x !== null && x !== undefined && x !== '');
  return parts.length ? parts.map(String).join(', ') : dash;
}

function caseload(r: Row): string {
  if (r.current_caseload === null || r.current_caseload === undefined) return dash;
  return r.max_caseload === null || r.max_caseload === undefined
    ? String(r.current_caseload)
    : `${r.current_caseload} / ${r.max_caseload}`;
}

function retries(r: Row): string {
  if (r.retry_count === null || r.retry_count === undefined) return dash;
  return r.max_retries === null || r.max_retries === undefined
    ? String(r.retry_count)
    : `${r.retry_count} / ${r.max_retries}`;
}

// ------------------------------------------------------------- data loading

interface ListState {
  rows: Row[] | null; // null = still loading (live sections only)
  live: boolean; // true only when the API actually returned rows data
}

function useLmsList(path: string): ListState {
  const [state, setState] = useState<ListState>({ rows: null, live: false });
  useEffect(() => {
    let cancelled = false;
    fetch(path)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (cancelled) return;
        if (d && Array.isArray(d.data) && !d._empty) {
          setState({ rows: d.data as Row[], live: true });
        } else {
          // Route exists but the lms schema read is not exposed yet — the
          // component stands ready rather than claiming an empty table.
          setState({ rows: [], live: false });
        }
      })
      .catch(() => {
        if (!cancelled) setState({ rows: [], live: false });
      });
    return () => {
      cancelled = true;
    };
  }, [path]);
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
  live: boolean;
  panelOf?: string;
}) {
  return (
    <div className={`space-y-3 ${panelOf ? 'pl-4 border-l-2 border-muted' : ''}`}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
          <p className="text-[13px] text-muted-foreground mt-0.5">{description}</p>
        </div>
        <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded bg-muted/60 text-muted-foreground">
          lms.{table}
          {panelOf ? ` · panel of ${panelOf}` : ''}
          {live ? ' · live read' : ' · API pending'}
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
            {live && rows === null && (
              <tr className="border-t border-border">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                  Loading…
                </td>
              </tr>
            )}
            {live && rows !== null && rows !== undefined && rows.length > 0 &&
              rows.map((r, i) => (
                <tr key={String(r.id ?? i)} className="border-t border-border">
                  {columns.map((col) => (
                    <td
                      key={col.label}
                      className={`px-4 py-2 text-[13px] text-foreground ${col.right ? 'text-right' : 'text-left'}`}
                    >
                      {col.get(r)}
                    </td>
                  ))}
                </tr>
              ))}
            {live && rows !== null && rows !== undefined && rows.length === 0 && (
              <tr className="border-t border-border">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                  No records in lms.{table} yet.
                </td>
              </tr>
            )}
            {!live && (
              <tr className="border-t border-border">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                  Surface ready — shaped to lms.{table}. Its read API spins up after courses are authored; no records are shown until then.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ============================================================================
// ANNOUNCEMENTS — course/cohort announcements authored by staff, and the
// reusable message templates comms are built from.
// Mounted as the console Announcements tab AND on /admin/lms-communication.
// ============================================================================

export function AnnouncementsSurface() {
  const announcements = useLmsList('/api/admin/lms/announcements?limit=200');
  const templates = useLmsList('/api/admin/lms/message_templates?limit=200');

  const annRows = announcements.live ? announcements.rows ?? [] : [];
  const publishedCount = annRows.filter((r) => r.is_published).length;
  const tplRows = templates.live ? templates.rows ?? [] : [];
  const activeTplCount = tplRows.filter((r) => r.is_active).length;

  const stats = [
    {
      label: 'Announcements',
      value: announcements.live ? String(annRows.length) : dash,
      sub: announcements.live ? 'lms.announcements · live read' : 'lms.announcements · API pending',
    },
    {
      label: 'Published',
      value: announcements.live ? String(publishedCount) : dash,
      sub: 'is_published = true',
    },
    {
      label: 'Message templates',
      value: templates.live ? String(tplRows.length) : dash,
      sub: templates.live ? 'lms.message_templates · live read' : 'lms.message_templates · API pending',
    },
    {
      label: 'Active templates',
      value: templates.live ? String(activeTplCount) : dash,
      sub: 'is_active = true',
    },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Announcements posted to courses and cohorts, and the reusable message templates the
        academy&apos;s comms are built from — subjects, bodies, and template variables.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Announcements"
        description="Course and cohort announcements — audience scope, author, publish state, and sticky window. Reads live from the existing LMS API."
        table="announcements"
        live={announcements.live}
        rows={announcements.rows}
        columns={[
          { label: 'Title', get: (r) => trunc(r.title, 50) },
          { label: 'Audience', get: (r) => s(r.audience_scope) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Cohort', get: (r) => idShort(r.cohort_id) },
          { label: 'Author', get: (r) => s(r.author_type) },
          { label: 'Published', get: (r) => boolYN(r.is_published) },
          { label: 'Published At', get: (r) => dDateTime(r.published_at) },
        ]}
      />

      <LmsTableSection
        title="Message Templates"
        description="Reusable comms templates — category, subject, AI-generation flag, and active state. Reads live from the LMS API."
        table="message_templates"
        live={templates.live}
        rows={templates.rows}
        columns={[
          { label: 'Template', get: (r) => s(r.template_name) },
          { label: 'Category', get: (r) => s(r.template_category) },
          { label: 'Subject', get: (r) => trunc(r.template_subject, 50) },
          { label: 'AI Generated', get: (r) => boolYN(r.is_ai_generated) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// CONVERSATIONS — chat threads (direct, group, course, cohort, support)
// with their messages and participants as panels, plus direct in-app
// messages sent to learners outside a thread.
// Mounted on /admin/lms-communication.
// ============================================================================

export function ConversationsSurface() {
  const conversations = useLmsList('/api/admin/lms/conversations?limit=200');
  const messages = useLmsList('/api/admin/lms/conversation_messages?limit=200');
  const participants = useLmsList('/api/admin/lms/conversation_participants?limit=200');
  const inApp = useLmsList('/api/admin/lms/in_app_messages?limit=200');

  const convRows = conversations.live ? conversations.rows ?? [] : [];
  const archivedCount = convRows.filter((r) => r.is_archived).length;
  const inAppRows = inApp.live ? inApp.rows ?? [] : [];
  const unreadCount = inAppRows.filter((r) => !r.is_read).length;

  const stats = [
    {
      label: 'Conversations',
      value: conversations.live ? String(convRows.length) : dash,
      sub: conversations.live ? 'lms.conversations · live read' : 'lms.conversations · API pending',
    },
    {
      label: 'Archived threads',
      value: conversations.live ? String(archivedCount) : dash,
      sub: 'is_archived = true',
    },
    {
      label: 'In-app messages',
      value: inApp.live ? String(inAppRows.length) : dash,
      sub: inApp.live ? 'lms.in_app_messages · live read' : 'lms.in_app_messages · API pending',
    },
    {
      label: 'Unread messages',
      value: inApp.live ? String(unreadCount) : dash,
      sub: 'is_read = false',
    },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Learner messaging: chat threads across courses, cohorts, and support — their messages and
        participants — plus direct in-app messages delivered outside any thread.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Conversations"
        description="Chat threads — type (direct, group, course, cohort, support), scope, and last activity. Reads live from the LMS API."
        table="conversations"
        live={conversations.live}
        rows={conversations.rows}
        columns={[
          { label: 'Thread', get: (r) => trunc(r.title, 50) },
          { label: 'Type', get: (r) => s(r.conversation_type) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Cohort', get: (r) => idShort(r.cohort_id) },
          { label: 'Created By', get: (r) => idShort(r.created_by) },
          { label: 'Last Message', get: (r) => dDateTime(r.last_message_at) },
          { label: 'Archived', get: (r) => boolYN(r.is_archived) },
        ]}
      />

      <LmsTableSection
        title="Conversation Messages"
        description="Individual messages inside threads — sender, type, attachments, pins, and read state."
        table="conversation_messages"
        live={messages.live}
        rows={messages.rows}
        panelOf="conversations"
        columns={[
          { label: 'Conversation', get: (r) => idShort(r.conversation_id) },
          { label: 'Sender', get: (r) => idShort(r.sender_id) },
          { label: 'Type', get: (r) => s(r.message_type) },
          { label: 'Message', get: (r) => trunc(r.body, 70) },
          { label: 'Attachment', get: (r) => (r.attachment_url ? 'Attached' : dash) },
          { label: 'Pinned', get: (r) => boolYN(r.is_pinned) },
          { label: 'Sent', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Conversation Participants"
        description="Who is in each thread — role, join/leave, last-read position, and mute/pin state."
        table="conversation_participants"
        live={participants.live}
        rows={participants.rows}
        panelOf="conversations"
        columns={[
          { label: 'Conversation', get: (r) => idShort(r.conversation_id) },
          { label: 'User', get: (r) => idShort(r.user_id) },
          { label: 'Role', get: (r) => s(r.role) },
          { label: 'Joined', get: (r) => dDateTime(r.joined_at) },
          { label: 'Last Read', get: (r) => dDateTime(r.last_read_at) },
          { label: 'Muted', get: (r) => boolYN(r.muted) },
          { label: 'Left', get: (r) => dDateTime(r.left_at) },
        ]}
      />

      <LmsTableSection
        title="In-App Messages"
        description="Direct messages sent to learners outside a thread — sender kind, read state, and delivery time. Reads live from the LMS API."
        table="in_app_messages"
        live={inApp.live}
        rows={inApp.rows}
        columns={[
          { label: 'Recipient', get: (r) => idShort(r.recipient_id) },
          { label: 'Sender', get: (r) => s(r.sender_type) },
          { label: 'Message', get: (r) => trunc(r.message_body, 70) },
          { label: 'Read', get: (r) => boolYN(r.is_read) },
          { label: 'Read At', get: (r) => dDateTime(r.read_at) },
          { label: 'Sent', get: (r) => dDateTime(r.created_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// NOTIFICATIONS — the unified notification center and per-user
// notification log, the outbound queue, and delivery attempts behind it.
// Mounted as the console Notifications tab AND on /admin/lms-communication.
// ============================================================================

export function NotificationsSurface() {
  const center = useLmsList('/api/admin/lms/notification_center?limit=200');
  const userNotifs = useLmsList('/api/admin/lms/user_notifications?limit=200');
  const queue = useLmsList('/api/admin/lms/notification_queue?limit=200');
  const delivery = useLmsList('/api/admin/lms/notification_delivery_log?limit=200');

  const centerRows = center.live ? center.rows ?? [] : [];
  const centerUnread = centerRows.filter((r) => !r.is_read).length;
  const queueRows = queue.live ? queue.rows ?? [] : [];
  const queuePending = queueRows.filter((r) => r.status && r.status !== 'sent').length;

  const stats = [
    {
      label: 'Notification center',
      value: center.live ? String(centerRows.length) : dash,
      sub: center.live ? 'lms.notification_center · live read' : 'lms.notification_center · API pending',
    },
    {
      label: 'Unread (center)',
      value: center.live ? String(centerUnread) : dash,
      sub: 'is_read = false',
    },
    {
      label: 'Queued',
      value: queue.live ? String(queueRows.length) : dash,
      sub: queue.live ? 'lms.notification_queue · live read' : 'lms.notification_queue · API pending',
    },
    {
      label: 'Not yet sent',
      value: queue.live ? String(queuePending) : dash,
      sub: 'status ≠ sent',
    },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Notifications end to end: what learners see in the notification center and their
        notification log, the outbound email/SMS/push queue behind it, and the delivery record
        for every queued notification.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Notification Center"
        description="Unified in-app notifications per user — type, category, priority, read and expiry state. Reads live from the LMS API."
        table="notification_center"
        live={center.live}
        rows={center.rows}
        columns={[
          { label: 'Title', get: (r) => trunc(r.title, 50) },
          { label: 'User', get: (r) => idShort(r.user_id) },
          { label: 'Type', get: (r) => s(r.notification_type) },
          { label: 'Category', get: (r) => s(r.category) },
          { label: 'Priority', get: (r) => s(r.priority) },
          { label: 'Read', get: (r) => boolYN(r.is_read) },
          { label: 'Received', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="User Notifications"
        description="The per-user notification log — every notification issued to a learner, with read state. Reads live from the LMS API."
        table="user_notifications"
        live={userNotifs.live}
        rows={userNotifs.rows}
        columns={[
          { label: 'Title', get: (r) => trunc(r.title, 50) },
          { label: 'User', get: (r) => idShort(r.user_id) },
          { label: 'Type', get: (r) => s(r.notification_type) },
          { label: 'Priority', get: (r) => s(r.priority) },
          { label: 'Read', get: (r) => boolYN(r.is_read) },
          { label: 'Read At', get: (r) => dDateTime(r.read_at) },
          { label: 'Issued', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Notification Queue"
        description="The outbound queue — channel, subject, schedule, send state, and retry budget. Reads live from the LMS API."
        table="notification_queue"
        live={queue.live}
        rows={queue.rows}
        columns={[
          { label: 'Subject', get: (r) => trunc(r.subject, 50) },
          { label: 'User', get: (r) => idShort(r.user_id) },
          { label: 'Type', get: (r) => s(r.notification_type) },
          { label: 'Channel', get: (r) => s(r.channel) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Scheduled', get: (r) => dDateTime(r.scheduled_for) },
          { label: 'Sent', get: (r) => dDateTime(r.sent_at) },
          { label: 'Retries', get: (r) => retries(r), right: true },
        ]}
      />

      <LmsTableSection
        title="Notification Delivery Log"
        description="Delivery attempts and results for queued notifications — sent, delivered, and read timestamps, with errors."
        table="notification_delivery_log"
        live={delivery.live}
        rows={delivery.rows}
        panelOf="notification_queue"
        columns={[
          { label: 'User', get: (r) => idShort(r.user_id) },
          { label: 'Type', get: (r) => s(r.notification_type) },
          { label: 'Channel', get: (r) => s(r.channel) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Sent', get: (r) => dDateTime(r.sent_at) },
          { label: 'Delivered', get: (r) => dDateTime(r.delivered_at) },
          { label: 'Read', get: (r) => dDateTime(r.read_at) },
          { label: 'Error', get: (r) => trunc(r.error_message, 50) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// SUPPORT & NAVIGATORS — navigator profiles and caseloads, check-ins,
// benefits-cliff coaching, and support referrals with their case notes
// as a panel.
// Mounted as the console Support Referrals tab.
// ============================================================================

export function SupportReferralsSurface() {
  const profiles = useLmsList('/api/admin/lms/navigator_profiles?limit=200');
  const caseloads = useLmsList('/api/admin/lms/navigator_caseloads?limit=200');
  const checkIns = useLmsList('/api/admin/lms/navigator_check_ins?limit=200');
  const coaching = useLmsList('/api/admin/lms/benefits_cliff_coaching?limit=200');
  const referrals = useLmsList('/api/admin/lms/support_referrals?limit=200');
  const caseNotes = useLmsList('/api/admin/lms/support_case_notes?limit=200');

  const profileRows = profiles.live ? profiles.rows ?? [] : [];
  const activeNavs = profileRows.filter((r) => r.is_active).length;
  const referralRows = referrals.live ? referrals.rows ?? [] : [];
  const openReferrals = referralRows.filter((r) => r.status && r.status !== 'resolved' && r.status !== 'closed').length;

  const stats = [
    {
      label: 'Navigators',
      value: profiles.live ? String(profileRows.length) : dash,
      sub: profiles.live ? 'lms.navigator_profiles · live read' : 'lms.navigator_profiles · API pending',
    },
    {
      label: 'Active navigators',
      value: profiles.live ? String(activeNavs) : dash,
      sub: 'is_active = true',
    },
    {
      label: 'Referrals',
      value: referrals.live ? String(referralRows.length) : dash,
      sub: referrals.live ? 'lms.support_referrals · live read' : 'lms.support_referrals · API pending',
    },
    {
      label: 'Open referrals',
      value: referrals.live ? String(openReferrals) : dash,
      sub: 'status not resolved/closed',
    },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        The learner-support program: support navigators and their caseloads, the check-ins and
        benefits-cliff coaching sessions they run, and referrals to outside services —
        housing, transport, benefits, legal, childcare — with the case notes on each referral.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Navigator Profiles"
        description="Support navigator records — caseload load against capacity, specializations, and active state. Reads live from the LMS API."
        table="navigator_profiles"
        live={profiles.live}
        rows={profiles.rows}
        columns={[
          { label: 'Navigator', get: (r) => s(r.display_name) },
          { label: 'Title', get: (r) => s(r.title) },
          { label: 'Specializations', get: (r) => strList(r.specializations) },
          { label: 'Caseload', get: (r) => caseload(r), right: true },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
        ]}
      />

      <LmsTableSection
        title="Navigator Caseloads"
        description="Which learners sit on which navigator's caseload — assignment, status, and closure. Reads live from the LMS API."
        table="navigator_caseloads"
        live={caseloads.live}
        rows={caseloads.rows}
        columns={[
          { label: 'Navigator', get: (r) => idShort(r.navigator_user_id) },
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Assigned', get: (r) => dDateTime(r.assigned_at) },
          { label: 'Assigned By', get: (r) => idShort(r.assigned_by) },
          { label: 'Closed', get: (r) => dDateTime(r.closed_at) },
        ]}
      />

      <LmsTableSection
        title="Navigator Check-ins"
        description="Navigator check-ins with learners — topics, action items, mood, and follow-up dates. Reads live from the LMS API."
        table="navigator_check_ins"
        live={checkIns.live}
        rows={checkIns.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Navigator', get: (r) => idShort(r.navigator_user_id) },
          { label: 'Date', get: (r) => dDateTime(r.check_in_date) },
          { label: 'Type', get: (r) => s(r.check_in_type) },
          { label: 'Topics', get: (r) => strList(r.topics_discussed) },
          { label: 'Mood', get: (r) => s(r.mood_assessment) },
          { label: 'Follow-up', get: (r) => dDate(r.follow_up_date) },
        ]}
      />

      <LmsTableSection
        title="Benefits-Cliff Coaching"
        description="Coaching records for learners near a benefits cliff — programs discussed, projected income change, and the action plan. Reads live from the LMS API."
        table="benefits_cliff_coaching"
        live={coaching.live}
        rows={coaching.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Navigator', get: (r) => idShort(r.navigator_user_id) },
          { label: 'Session', get: (r) => dDate(r.session_date) },
          { label: 'Programs Discussed', get: (r) => strList(r.benefits_programs_discussed) },
          { label: 'Projected Change', get: (r) => money(r.projected_income_change), right: true },
          { label: 'Cliff Risk', get: (r) => boolYN(r.cliff_risk_identified) },
          { label: 'Follow-up', get: (r) => dDate(r.follow_up_date) },
        ]}
      />

      <LmsTableSection
        title="Support Referrals"
        description="Referrals to support services — category, partner organization, priority, and resolution state. Reads live from the LMS API."
        table="support_referrals"
        live={referrals.live}
        rows={referrals.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Category', get: (r) => s(r.referral_category) },
          { label: 'Source', get: (r) => s(r.referral_source) },
          { label: 'Partner', get: (r) => s(r.partner_organization) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Priority', get: (r) => s(r.priority) },
          { label: 'Resolved', get: (r) => dDateTime(r.resolved_at) },
        ]}
      />

      <LmsTableSection
        title="Support Case Notes"
        description="Case notes written on support referrals and safety incidents — author, confidentiality, and the note itself."
        table="support_case_notes"
        live={caseNotes.live}
        rows={caseNotes.rows}
        panelOf="support_referrals"
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Referral', get: (r) => idShort(r.referral_id) },
          { label: 'Author', get: (r) => idShort(r.author_user_id) },
          { label: 'Note', get: (r) => trunc(r.note_body, 80) },
          { label: 'Confidential', get: (r) => boolYN(r.is_confidential) },
          { label: 'Written', get: (r) => dDateTime(r.created_at) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// SAFETY & WELLNESS — reported safety incidents across the roster, the
// crisis responses they triggered, and learner wellness check-ins.
// Mounted as the console Safety Incidents tab. (lms.ai_safety_incidents
// keeps its Cluster 6 home in the Human Escalation Queue surface.)
// ============================================================================

export function SafetyWellnessSurface() {
  const incidents = useLmsList('/api/admin/lms/safety_incidents?limit=200');
  const crisis = useLmsList('/api/admin/lms/crisis_response_log?limit=200');
  const wellness = useLmsList('/api/admin/lms/learner_wellness_checkins?limit=200');

  const incidentRows = incidents.live ? incidents.rows ?? [] : [];
  const openIncidents = incidentRows.filter((r) => r.status && r.status !== 'resolved' && r.status !== 'closed').length;
  const crisisRows = crisis.live ? crisis.rows ?? [] : [];
  const followUps = crisisRows.filter((r) => r.follow_up_required).length;

  const stats = [
    {
      label: 'Safety incidents',
      value: incidents.live ? String(incidentRows.length) : dash,
      sub: incidents.live ? 'lms.safety_incidents · live read' : 'lms.safety_incidents · API pending',
    },
    {
      label: 'Open incidents',
      value: incidents.live ? String(openIncidents) : dash,
      sub: 'status not resolved/closed',
    },
    {
      label: 'Crisis responses',
      value: crisis.live ? String(crisisRows.length) : dash,
      sub: crisis.live ? 'lms.crisis_response_log · live read' : 'lms.crisis_response_log · API pending',
    },
    {
      label: 'Follow-ups required',
      value: crisis.live ? String(followUps) : dash,
      sub: 'follow_up_required = true',
    },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Learner safety: incidents reported across the roster, the crisis responses logged
        against them, and the wellness check-ins learners file with the support program.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Safety Incidents"
        description="Reported safety incidents — type, severity, handling state, and whether an external authority was notified. Reads live from the LMS API."
        table="safety_incidents"
        live={incidents.live}
        rows={incidents.rows}
        columns={[
          { label: 'Type', get: (r) => s(r.incident_type) },
          { label: 'Severity', get: (r) => s(r.severity) },
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Reported By', get: (r) => idShort(r.reported_by) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Authority Notified', get: (r) => boolYN(r.external_authority_notified) },
          { label: 'Resolved', get: (r) => dDateTime(r.resolved_at) },
          { label: 'Reported', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Crisis Response Log"
        description="Crisis responses for learner safety events — actions taken, external resources contacted, and follow-up state. Reads live from the LMS API."
        table="crisis_response_log"
        live={crisis.live}
        rows={crisis.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Crisis', get: (r) => s(r.crisis_type) },
          { label: 'Incident', get: (r) => idShort(r.safety_incident_id) },
          { label: 'Actions', get: (r) => strList(r.response_actions) },
          { label: 'Follow-up Required', get: (r) => boolYN(r.follow_up_required) },
          { label: 'Resolved', get: (r) => dDateTime(r.resolved_at) },
          { label: 'Logged', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Learner Wellness Check-ins"
        description="Wellness check-ins filed by learners — mood, stress, sleep, and whether the support program needs to follow up. Reads live from the LMS API."
        table="learner_wellness_checkins"
        live={wellness.live}
        rows={wellness.rows}
        columns={[
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Check-in', get: (r) => dDateTime(r.check_in_date) },
          { label: 'Mood', get: (r) => s(r.mood_rating), right: true },
          { label: 'Stress', get: (r) => s(r.stress_level) },
          { label: 'Sleep', get: (r) => s(r.sleep_quality) },
          { label: 'Follow-up', get: (r) => s(r.follow_up_status) },
          { label: 'Needs Follow-up', get: (r) => boolYN(r.requires_follow_up) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// COMMUNITY RESOURCES — the two curated resource directories: verified
// community resources and the support resource directory shown to
// learners.
// Mounted on /admin/lms-communication.
// ============================================================================

export function CommunityResourcesSurface() {
  const resources = useLmsList('/api/admin/lms/community_resources?limit=200');
  const directory = useLmsList('/api/admin/lms/resource_directory?limit=200');

  const resRows = resources.live ? resources.rows ?? [] : [];
  const verifiedCount = resRows.filter((r) => r.is_verified).length;
  const dirRows = directory.live ? directory.rows ?? [] : [];
  const activeDir = dirRows.filter((r) => r.is_active).length;

  const stats = [
    {
      label: 'Community resources',
      value: resources.live ? String(resRows.length) : dash,
      sub: resources.live ? 'lms.community_resources · live read' : 'lms.community_resources · API pending',
    },
    {
      label: 'Verified',
      value: resources.live ? String(verifiedCount) : dash,
      sub: 'is_verified = true',
    },
    {
      label: 'Directory entries',
      value: directory.live ? String(dirRows.length) : dash,
      sub: directory.live ? 'lms.resource_directory · live read' : 'lms.resource_directory · API pending',
    },
    {
      label: 'Active entries',
      value: directory.live ? String(activeDir) : dash,
      sub: 'is_active = true',
    },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        The support directories learners are pointed to: verified community resources curated
        by the academy, and the resource directory of support and community providers.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Community Resources"
        description="Community support resources curated for learners — organization, service area, verification, and active state. Reads live from the LMS API."
        table="community_resources"
        live={resources.live}
        rows={resources.rows}
        columns={[
          { label: 'Resource', get: (r) => s(r.resource_name) },
          { label: 'Type', get: (r) => s(r.resource_type) },
          { label: 'Organization', get: (r) => s(r.organization_name) },
          { label: 'Service Area', get: (r) => s(r.service_area) },
          { label: 'Verified', get: (r) => boolYN(r.is_verified) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
        ]}
      />

      <LmsTableSection
        title="Resource Directory"
        description="The directory of support and community resources shown to learners — provider, contacts, and location. Reads live from the LMS API."
        table="resource_directory"
        live={directory.live}
        rows={directory.rows}
        columns={[
          { label: 'Resource', get: (r) => s(r.resource_name) },
          { label: 'Type', get: (r) => s(r.resource_type) },
          { label: 'Provider', get: (r) => s(r.provider_organization) },
          { label: 'Phone', get: (r) => s(r.contact_phone) },
          { label: 'Email', get: (r) => s(r.contact_email) },
          { label: 'City / State', get: (r) => cityState(r) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
        ]}
      />
    </div>
  );
}

// ============================================================================
// PORTAL PANELS — learner-facing homes for the BOTH/PORTAL Cluster 7
// tables. Mounted in the customer-portal Learn page; data read
// learner-scoped and published-only from /api/customer/learn.
// ============================================================================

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
    <section className="space-y-5">
      <div>
        <p className="text-[11px] font-bold tracking-[0.18em] uppercase text-[#6B8F3E]">{label}</p>
        <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-[#5C6660]">{intro}</p>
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
  rows,
  live,
  emptyText,
  panelOf,
}: {
  title: string;
  description: string;
  table: string;
  columns: ColDef[];
  rows?: Row[] | null;
  live: boolean;
  emptyText?: string;
  panelOf?: string;
}) {
  return (
    <div className={`rounded-2xl bg-white p-5 shadow-sm ring-1 ring-[#E4E7E2] ${panelOf ? 'ml-4' : ''}`}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-[15px] font-semibold text-[#1D241F]">{title}</h3>
          <p className="mt-0.5 max-w-2xl text-[13px] text-[#5C6660]">{description}</p>
        </div>
        <span className="shrink-0 rounded-full bg-[#F1F4EE] px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-[#5C6660]">
          lms.{table}
          {panelOf ? ` · panel of ${panelOf}` : ''}
          {live ? ' · live read' : ' · API pending'}
        </span>
      </div>
      <div className="mt-4 overflow-hidden rounded-xl ring-1 ring-[#E4E7E2]">
        <table className="w-full text-sm">
          <thead className="bg-[#F7F8F5]">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.label}
                  className={`px-4 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-[#5C6660] ${col.right ? 'text-right' : ''}`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {live && rows && rows.length > 0 &&
              rows.map((r, i) => (
                <tr key={String(r.id ?? i)} className="border-t border-[#E4E7E2]">
                  {columns.map((col) => (
                    <td
                      key={col.label}
                      className={`px-4 py-2 text-[13px] text-[#1D241F] ${col.right ? 'text-right' : ''}`}
                    >
                      {col.get(r)}
                    </td>
                  ))}
                </tr>
              ))}
            {live && (!rows || rows.length === 0) && (
              <tr className="border-t border-[#E4E7E2]">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[13px] text-[#5C6660]">
                  {emptyText ?? `Nothing in lms.${table} yet.`}
                </td>
              </tr>
            )}
            {!live && (
              <tr className="border-t border-[#E4E7E2]">
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[13px] text-[#5C6660]">
                  Surface ready — shaped to lms.{table}. Your records will appear here once this feed is connected.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ portal data

export interface AnnouncementData {
  id: string;
  title: string;
  audienceScope: string | null;
  publishedAt: string | null;
  body: string | null;
}

export interface InAppMessageData {
  id: string;
  senderType: string | null;
  messageBody: string | null;
  isRead: boolean | null;
  createdAt: string | null;
}

export interface ConversationData {
  id: string;
  title: string | null;
  conversationType: string | null;
  lastMessageAt: string | null;
}

export interface NotificationCenterData {
  id: string;
  title: string | null;
  notificationType: string | null;
  category: string | null;
  priority: string | null;
  isRead: boolean | null;
  createdAt: string | null;
}

export interface UserNotificationData {
  id: string;
  title: string | null;
  notificationType: string | null;
  priority: string | null;
  isRead: boolean | null;
  createdAt: string | null;
}

export interface NotificationPreferenceData {
  id: string;
  category: string | null;
  preferredChannel: string | null;
  enabled: boolean | null;
}

export interface LearnerReminderData {
  id: string;
  reminderType: string | null;
  scheduledFor: string | null;
  delivered: boolean | null;
}

export interface WellnessCheckinData {
  id: string;
  checkInDate: string | null;
  moodRating: number | null;
  stressLevel: string | null;
  sleepQuality: string | null;
  followUpStatus: string | null;
}

export interface NavigatorCheckInData {
  id: string;
  checkInDate: string | null;
  checkInType: string | null;
  topicsDiscussed: string[];
  moodAssessment: string | null;
}

export interface CommunityResourceData {
  id: string;
  resourceName: string | null;
  resourceType: string | null;
  organizationName: string | null;
  serviceArea: string | null;
}

export interface ResourceDirectoryData {
  id: string;
  resourceName: string | null;
  resourceType: string | null;
  providerOrganization: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  city: string | null;
  state: string | null;
}

// -------------------------------------------------------- messages panel

export function MessagesPortalPanel({
  announcements,
  inAppMessages,
  conversations,
}: {
  announcements: AnnouncementData[];
  inAppMessages: InAppMessageData[];
  conversations: ConversationData[];
}) {
  const announcementRows = announcements as unknown as Row[];
  const messageRows = inAppMessages as unknown as Row[];
  const conversationRows = conversations as unknown as Row[];
  return (
    <PortalPanelShell
      label="Messages & announcements"
      intro="Course announcements for your classes, direct messages from the academy, and your conversation threads — all read live from your learner record."
    >
      <PortalTableSection
        title="Announcements"
        description="Published announcements for your courses and school-wide announcements."
        table="announcements"
        live
        rows={announcementRows}
        emptyText="No announcements yet — course announcements will appear here."
        columns={[
          { label: 'Title', get: (r) => trunc(r.title, 60) },
          { label: 'Scope', get: (r) => s(r.audienceScope) },
          { label: 'Published', get: (r) => dDateTime(r.publishedAt) },
        ]}
      />

      <PortalTableSection
        title="My Messages"
        description="Direct messages sent to you by the academy and your instructors."
        table="in_app_messages"
        live
        rows={messageRows}
        emptyText="No messages yet."
        columns={[
          { label: 'From', get: (r) => s(r.senderType) },
          { label: 'Message', get: (r) => trunc(r.messageBody, 80) },
          { label: 'Read', get: (r) => boolYN(r.isRead) },
          { label: 'Received', get: (r) => dDateTime(r.createdAt) },
        ]}
      />

      <PortalTableSection
        title="Conversations"
        description="Your conversation threads — direct, course, cohort, and support."
        table="conversations"
        live
        rows={conversationRows}
        emptyText="No conversations yet — threads you join will appear here."
        columns={[
          { label: 'Thread', get: (r) => trunc(r.title, 60) },
          { label: 'Type', get: (r) => s(r.conversationType) },
          { label: 'Last Message', get: (r) => dDateTime(r.lastMessageAt) },
        ]}
      />

      <CommunicationBar />
    </PortalPanelShell>
  );
}

// --------------------------------------------------- notifications panel

export function NotificationsPortalPanel({
  notificationCenter,
  userNotifications,
  notificationPreferences,
  learnerReminders,
}: {
  notificationCenter: NotificationCenterData[];
  userNotifications: UserNotificationData[];
  notificationPreferences: NotificationPreferenceData[];
  learnerReminders: LearnerReminderData[];
}) {
  const centerRows = notificationCenter as unknown as Row[];
  const notifRows = userNotifications as unknown as Row[];
  const prefRows = notificationPreferences as unknown as Row[];
  const reminderRows = learnerReminders as unknown as Row[];
  return (
    <PortalPanelShell
      label="Notifications & reminders"
      intro="Your notification center and activity log, how you prefer to be contacted, and the reminders set for your learning — all read live from your learner record."
    >
      <PortalTableSection
        title="Notification Center"
        description="Notifications in your in-app center — course news, deadlines, and academy updates."
        table="notification_center"
        live
        rows={centerRows}
        emptyText="No notifications yet."
        columns={[
          { label: 'Title', get: (r) => trunc(r.title, 60) },
          { label: 'Category', get: (r) => s(r.category) },
          { label: 'Priority', get: (r) => s(r.priority) },
          { label: 'Read', get: (r) => boolYN(r.isRead) },
          { label: 'Received', get: (r) => dDateTime(r.createdAt) },
        ]}
      />

      <PortalTableSection
        title="Notification Activity"
        description="Every notification issued to you, with its read state."
        table="user_notifications"
        live
        rows={notifRows}
        emptyText="No notification activity yet."
        columns={[
          { label: 'Title', get: (r) => trunc(r.title, 60) },
          { label: 'Type', get: (r) => s(r.notificationType) },
          { label: 'Priority', get: (r) => s(r.priority) },
          { label: 'Read', get: (r) => boolYN(r.isRead) },
          { label: 'Issued', get: (r) => dDateTime(r.createdAt) },
        ]}
      />

      <PortalTableSection
        title="Notification Preferences"
        description="Your per-category channel choices — email, SMS, push, or in-app."
        table="notification_preferences"
        live
        rows={prefRows}
        emptyText="No notification preferences set yet — defaults apply until you set them."
        columns={[
          { label: 'Category', get: (r) => s(r.category) },
          { label: 'Preferred Channel', get: (r) => s(r.preferredChannel) },
          { label: 'Enabled', get: (r) => boolYN(r.enabled) },
        ]}
      />

      <PortalTableSection
        title="Reminders"
        description="Reminders scheduled for your learning — study nudges, deadlines, and check-ins."
        table="learner_reminders"
        live
        rows={reminderRows}
        emptyText="No reminders scheduled."
        columns={[
          { label: 'Type', get: (r) => s(r.reminderType) },
          { label: 'Scheduled', get: (r) => dDateTime(r.scheduledFor) },
          { label: 'Delivered', get: (r) => boolYN(r.delivered) },
        ]}
      />
    </PortalPanelShell>
  );
}

// --------------------------------------------------- support resources panel

export function SupportResourcesPortalPanel({
  wellnessCheckins,
  navigatorCheckIns,
  communityResources,
  resourceDirectory,
}: {
  wellnessCheckins: WellnessCheckinData[];
  navigatorCheckIns: NavigatorCheckInData[];
  communityResources: CommunityResourceData[];
  resourceDirectory: ResourceDirectoryData[];
}) {
  const wellnessRows = wellnessCheckins as unknown as Row[];
  const checkInRows = navigatorCheckIns as unknown as Row[];
  const resourceRows = communityResources as unknown as Row[];
  const directoryRows = resourceDirectory as unknown as Row[];
  return (
    <PortalPanelShell
      label="Support & resources"
      intro="Your wellness check-ins and navigator check-ins, plus the community support directories the academy curates — read live from your learner record."
    >
      <PortalTableSection
        title="Wellness Check-ins"
        description="Your wellness check-ins — mood, stress, and sleep, and whether support is following up."
        table="learner_wellness_checkins"
        live
        rows={wellnessRows}
        emptyText="No wellness check-ins yet."
        columns={[
          { label: 'Date', get: (r) => dDateTime(r.checkInDate) },
          { label: 'Mood', get: (r) => s(r.moodRating), right: true },
          { label: 'Stress', get: (r) => s(r.stressLevel) },
          { label: 'Sleep', get: (r) => s(r.sleepQuality) },
          { label: 'Follow-up', get: (r) => s(r.followUpStatus) },
        ]}
      />

      <PortalTableSection
        title="Navigator Check-ins"
        description="Check-ins with your support navigator — topics discussed and follow-up plans."
        table="navigator_check_ins"
        live
        rows={checkInRows}
        emptyText="No navigator check-ins yet."
        columns={[
          { label: 'Date', get: (r) => dDateTime(r.checkInDate) },
          { label: 'Type', get: (r) => s(r.checkInType) },
          { label: 'Topics', get: (r) => strList(r.topicsDiscussed) },
          { label: 'Mood', get: (r) => s(r.moodAssessment) },
        ]}
      />

      <PortalTableSection
        title="Community Resources"
        description="Community support resources curated by the academy."
        table="community_resources"
        live
        rows={resourceRows}
        emptyText="No community resources listed yet."
        columns={[
          { label: 'Resource', get: (r) => s(r.resourceName) },
          { label: 'Type', get: (r) => s(r.resourceType) },
          { label: 'Organization', get: (r) => s(r.organizationName) },
          { label: 'Service Area', get: (r) => s(r.serviceArea) },
        ]}
      />

      <PortalTableSection
        title="Resource Directory"
        description="Support and community providers — housing, transport, benefits, and more."
        table="resource_directory"
        live
        rows={directoryRows}
        emptyText="No directory entries yet."
        columns={[
          { label: 'Resource', get: (r) => s(r.resourceName) },
          { label: 'Provider', get: (r) => s(r.providerOrganization) },
          { label: 'Phone', get: (r) => s(r.contactPhone) },
          { label: 'City / State', get: (r) => cityState(r) },
        ]}
      />
    </PortalPanelShell>
  );
}

// ============================================================================
// PORTAL — Communication Bar (§6.16.2.3.4): the compose input on the home
// messages panel. Sending writes a real lms.conversation_messages row
// via /api/customer/learn/home-actions (into the learner's most recent
// thread, or a new support thread when they have none) — the same store
// the academy reads in its Conversations surface.
// ============================================================================

export function CommunicationBar() {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    setStatus(null);
    try {
      const res = await fetch('/api/customer/learn/home-actions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'message', message: body }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) throw new Error(d?.message || d?.error || 'send failed');
      setText('');
      setStatus('Message sent — it is in your conversation thread, where the academy can read and reply to it.');
    } catch {
      setError("Your message didn't go through — please try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-[#E4E7E2]">
      <h3 className="text-[15px] font-semibold text-[#1D241F]">Write a message</h3>
      <p className="mt-0.5 text-[13px] text-[#5C6660]">
        Send a message into your conversation thread with the academy.
      </p>
      <div className="mt-3 flex items-end gap-2">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          rows={2}
          maxLength={2000}
          placeholder="Write a message…"
          aria-label="Write a message"
          className="min-w-0 flex-1 resize-none rounded-md border border-[#E4E7E2] bg-white px-3 py-2 text-[13px] text-[#1D241F]"
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={sending || !text.trim()}
          className="shrink-0 rounded-md bg-[#007C7D] px-4 py-2 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
        >
          {sending ? 'Sending…' : 'Send'}
        </button>
      </div>
      {status && <p className="mt-2 text-[12.5px] text-[#007C7D]">{status}</p>}
      {error && (
        <p className="mt-2 text-[12.5px] text-red-700" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

// ============================================================================
// PORTAL — AI Instructor home card (§6.16.2.1.1 Portrait, §6.16.2.1.2
// Welcome Message, §6.16.2.3.2 Raise Hand, §6.16.2.3.3 Request Human).
//   Portrait — the active lms.ai_instructor_personas row's real
//     avatar_url; when the persona carries no image, its initials (from
//     its real display name) stand in the portrait frame.
//   Welcome — built only from the learner's real record: their name,
//     enrolled-course count, next uncompleted lesson, current streak.
//     Nothing about the learner is asserted that the record doesn't say.
//   Raise Hand — POSTs home-actions raise_hand: a pending
//     lms.human_escalation_routing row for an instructor (+ the active
//     tutor session stamped escalated when one exists).
//   Request Human — POSTs home-actions request_human: a real
//     support_tickets ticket on the portal's support chain; the ref
//     the desk will quote back is shown to the learner.
// ============================================================================

export interface HomePersonaData {
  id: string;
  name: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  toneDefault: string | null;
  courseId: string | null;
}

export function TutorWelcomePortalPanel({
  persona,
  learnerName,
  enrolledCourseCount,
  nextLessonTitle,
  currentStreakDays,
}: {
  persona?: HomePersonaData | null;
  learnerName?: string | null;
  enrolledCourseCount?: number;
  nextLessonTitle?: string | null;
  currentStreakDays?: number | null;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'hand' | 'human' | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const displayName = persona?.displayName ?? persona?.name ?? null;
  const initials = displayName
    ? displayName
        .split(/\s+/)
        .map((w) => w[0])
        .filter(Boolean)
        .slice(0, 2)
        .join('')
        .toUpperCase()
    : 'AI';

  async function act(kind: 'hand' | 'human') {
    if (busy) return;
    setBusy(kind);
    setError(null);
    setStatus(null);
    try {
      const res = await fetch('/api/customer/learn/home-actions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: kind === 'hand' ? 'raise_hand' : 'request_human',
          note: note.trim() || undefined,
        }),
      });
      const d = await res.json().catch(() => null);
      if (!res.ok) throw new Error(d?.message || d?.error || 'failed');
      if (kind === 'hand') {
        setStatus('Hand raised — an instructor has your request in the escalation queue.');
      } else {
        setStatus(
          d?.ticketRef
            ? `Request sent to the support desk — your ticket is ${d.ticketRef}${d.reused ? ' (added to your open Learn ticket)' : ''}. A human will reply there.`
            : 'Request sent to the support desk — a human will reply in your support thread.',
        );
      }
      setNote('');
    } catch (e) {
      setError(
        e instanceof Error && e.message && e.message !== 'failed'
          ? e.message
          : "That didn't go through — please try again.",
      );
    } finally {
      setBusy(null);
    }
  }

  const facts: string[] = [];
  if (enrolledCourseCount && enrolledCourseCount > 0)
    facts.push(
      `You're enrolled in ${enrolledCourseCount} ${enrolledCourseCount === 1 ? 'course' : 'courses'}.`,
    );
  if (nextLessonTitle) facts.push(`Your next lesson is “${nextLessonTitle}”.`);
  if (currentStreakDays && currentStreakDays > 0)
    facts.push(`Your learning streak is ${currentStreakDays} ${currentStreakDays === 1 ? 'day' : 'days'}.`);

  return (
    <section aria-label="AI instructor" className="space-y-5">
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-[#E4E7E2]">
        <div className="flex items-start gap-4">
          {persona?.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={persona.avatarUrl}
              alt={displayName ? `Portrait of ${displayName}, your AI instructor` : 'Your AI instructor'}
              className="size-14 shrink-0 rounded-full object-cover ring-1 ring-[#E4E7E2]"
            />
          ) : (
            <div
              aria-label={displayName ? `Portrait of ${displayName}, your AI instructor` : 'Your AI instructor'}
              role="img"
              className="flex size-14 shrink-0 items-center justify-center rounded-full bg-[#007C7D] text-[18px] font-bold text-white"
            >
              {initials}
            </div>
          )}
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-[#1D241F]">
              {displayName ? `Meet ${displayName}, your AI instructor` : 'Your AI instructor'}
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-[#5C6660]">
              {learnerName ? `Welcome back, ${learnerName}. ` : 'Welcome. '}
              {facts.length
                ? facts.join(' ')
                : 'When you enroll in a course, your instructor will pick up right here with your lessons and progress.'}
            </p>
          </div>
        </div>

        <div className="mt-4 border-t border-[#E4E7E2] pt-4">
          <label className="block text-[12.5px] font-medium text-[#1D241F]" htmlFor="learn-home-help-note">
            Need a person? Tell us what you&apos;re stuck on (optional)
          </label>
          <textarea
            id="learn-home-help-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={1000}
            placeholder="What do you need help with?"
            className="mt-1.5 w-full resize-none rounded-md border border-[#E4E7E2] bg-white px-3 py-2 text-[13px] text-[#1D241F]"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void act('hand')}
              disabled={busy !== null}
              className="rounded-md bg-[#007C7D] px-4 py-2 text-[13px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              {busy === 'hand' ? 'Raising…' : '✋ Raise hand'}
            </button>
            <button
              type="button"
              onClick={() => void act('human')}
              disabled={busy !== null}
              className="rounded-md border border-[#007C7D] px-4 py-2 text-[13px] font-semibold text-[#007C7D] hover:bg-[#F1F4EE] disabled:opacity-50"
            >
              {busy === 'human' ? 'Sending…' : 'Request a human'}
            </button>
          </div>
          {status && <p className="mt-2 text-[12.5px] text-[#007C7D]">{status}</p>}
          {error && (
            <p className="mt-2 text-[12.5px] text-red-700" role="alert">
              {error}
            </p>
          )}
          <p className="mt-2 text-[12px] leading-relaxed text-[#5C6660]">
            Raise hand puts you in your instructor&apos;s escalation queue. Request a human opens a
            support ticket a person on the team will answer.
          </p>
        </div>
      </div>
    </section>
  );
}
