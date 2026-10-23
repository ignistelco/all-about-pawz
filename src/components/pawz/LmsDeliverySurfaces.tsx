'use client';

import React from 'react';
import { useEffect, useState } from 'react';

// ============================================================================
// LMS Cluster 3 — Learner Delivery, Study & Progress (Master Tree B.14
// territory). Companion to LmsCurriculumSurfaces (Cluster 1),
// LmsEnrollmentSurfaces (Cluster 2), and LmsReportingSurfaces (analytics).
//
// Component-coverage doctrine (Sunny, 2026-10-13): every lms table gets
// its component, shaped to the real lms.* columns (verified live against
// information_schema 2026-10-13), standing in the shell now; hooks/APIs
// spin up fast later. A component standing ready with an honest state is
// COMPLETE — it never shows demo data.
//
// Coverage in this file (27 owed homes from the component map):
//   LiveCommunitySurface (ADMIN, console "Live & Community" tab)
//     — live_sessions + panels breakout_rooms, live_session_recordings;
//       meeting_records + panel meeting_participants;
//       discussions + panel discussion_replies;
//       forum_threads + panel forum_posts; qa_threads; mentorship_matches.
//       (The ADMIN homes of the six BOTH tables.)
//   StudySpacePortalPanel (PORTAL, customer Learn page)
//     — streak_tracking (PORTAL home, read live via /api/customer/learn),
//       personalization_state, dashboard_layouts, quick_actions,
//       user_ui_preferences.
//   NotebookPortalPanel (PORTAL)
//     — notebook_sections + panel notebook_pages, notebook_templates,
//       learner_notes.
//   LibraryPortalPanel (PORTAL)
//     — reading_progress (PORTAL home, read live via /api/customer/learn),
//       reading_lists + panel reading_list_items,
//       media_playlists + panel media_playlist_items.
//   CommunityPortalPanel (PORTAL)
//     — the PORTAL homes of discussions, forum_threads, qa_threads,
//       live_sessions, meeting_records, mentorship_matches;
//       peer_study_groups + panel peer_study_group_members.
//
// NOT rebuilt here (already covered): the ADMIN reporting homes of
// lesson_progress, module_progress, progress_snapshots,
// cohort_progress_snapshots, course_completions, at_risk_learners,
// attendance_records, live_session_attendance, learning_analytics_events
// (LmsReportingSurfaces, Learner Tracking) and the learner progress reads
// on /api/customer/learn (lesson/module progress inside My Courses).
// ============================================================================

type Row = Record<string, any>;

// ------------------------------------------------------------- data loading
// (Same useLmsList contract as the sibling Lms*Surfaces files — added
// 2026-10-23 with the panel wiring, LMS census fix 3: this file's
// sections previously rendered only their "API pending" placeholder.)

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

function pct(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  const n = Number(v);
  return Number.isFinite(n) ? `${n}%` : s(v);
}

function pageOf(current: any, total: any): string {
  if (current === null || current === undefined) return dash;
  return total === null || total === undefined ? s(current) : `${current} / ${total}`;
}

function secs(v: any): string {
  if (v === null || v === undefined || v === '') return dash;
  return `${v} sec`;
}

// ------------------------------------------------------- admin shell pieces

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

function SurfaceIntro({ children }: { children: React.ReactNode }) {
  return <p className="text-[13px] text-muted-foreground max-w-3xl">{children}</p>;
}

// ============================================================================
// ADMIN — Live & Community: the admin homes of live_sessions,
// meeting_records, discussions, forum_threads, qa_threads and
// mentorship_matches, with their panels. Attendance inside live sessions
// renders in Learner Tracking (lms.live_session_attendance).
// ============================================================================

export function LiveCommunitySurface() {
  const liveSessionsList = useLmsList('/api/admin/lms/live_sessions?limit=200');
  const breakoutRoomsList = useLmsList('/api/admin/lms/breakout_rooms?limit=200');
  const liveSessionRecordingsList = useLmsList('/api/admin/lms/live_session_recordings?limit=200');
  const meetingRecordsList = useLmsList('/api/admin/lms/meeting_records?limit=200');
  const meetingParticipantsList = useLmsList('/api/admin/lms/meeting_participants?limit=200');
  const discussionsList = useLmsList('/api/admin/lms/discussions?limit=200');
  const discussionRepliesList = useLmsList('/api/admin/lms/discussion_replies?limit=200');
  const forumThreadsList = useLmsList('/api/admin/lms/forum_threads?limit=200');
  const forumPostsList = useLmsList('/api/admin/lms/forum_posts?limit=200');
  const qaThreadsList = useLmsList('/api/admin/lms/qa_threads?limit=200');
  const mentorshipMatchesList = useLmsList('/api/admin/lms/mentorship_matches?limit=200');
  const stats = [
    { label: 'Live Sessions', value: dash, sub: 'lms.live_sessions · API pending' },
    { label: 'Meetings', value: dash, sub: 'lms.meeting_records · API pending' },
    { label: 'Discussion Threads', value: dash, sub: 'lms.discussions · API pending' },
    { label: 'Q&A Threads', value: dash, sub: 'lms.qa_threads · API pending' },
  ];

  return (
    <div className="space-y-8">
      <SurfaceIntro>
        Live teaching and community, administered: scheduled live sessions and their breakout rooms
        and recordings, provider-agnostic meetings and their participants, course discussions,
        community forum threads, learner Q&amp;A, and mentor matches. The learner-facing homes of
        these tables stand on the customer portal&apos;s Learn page; attendance taken inside live
        sessions renders in Learner Tracking. These surfaces stand ready — their read APIs spin up
        after courses are authored.
      </SurfaceIntro>
      <StatGrid stats={stats} />

      <LmsTableSection
        title="Live Sessions"
        description="Scheduled live teaching sessions — virtual or in-person — with their meeting links and recording settings."
        table="live_sessions"
        live={liveSessionsList.live}
        rows={liveSessionsList.rows}
        columns={[
          { label: 'Session', get: (r) => s(r.title) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Cohort', get: (r) => idShort(r.cohort_id) },
          { label: 'Type', get: (r) => s(r.session_type) },
          { label: 'Starts', get: (r) => dDateTime(r.starts_at) },
          { label: 'Ends', get: (r) => dDateTime(r.ends_at) },
          { label: 'Instructor', get: (r) => idShort(r.instructor_user_id) },
          { label: 'Provider', get: (r) => s(r.meeting_provider) },
          { label: 'Recorded', get: (r) => boolYN(r.is_recorded) },
          { label: 'Status', get: (r) => s(r.status) },
        ]}
      />

      <LmsTableSection
        title="Breakout Rooms"
        description="Breakout rooms belonging to live sessions, with facilitators and participant caps."
        table="breakout_rooms"
        panelOf="live_sessions"
        live={breakoutRoomsList.live}
        rows={breakoutRoomsList.rows}
        columns={[
          { label: 'Room', get: (r) => s(r.room_name) },
          { label: 'Session', get: (r) => idShort(r.live_session_id) },
          { label: 'URL', get: (r) => trunc(r.room_url, 40) },
          { label: 'Max', get: (r) => s(r.max_participants), right: true },
          { label: 'Facilitator', get: (r) => idShort(r.facilitator_id) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Started', get: (r) => dDateTime(r.started_at) },
          { label: 'Ended', get: (r) => dDateTime(r.ended_at) },
        ]}
      />

      <LmsTableSection
        title="Session Recordings"
        description="Recordings captured from live sessions, with processing and availability state."
        table="live_session_recordings"
        panelOf="live_sessions"
        live={liveSessionRecordingsList.live}
        rows={liveSessionRecordingsList.rows}
        columns={[
          { label: 'Session', get: (r) => idShort(r.live_session_id) },
          { label: 'Duration', get: (r) => secs(r.recording_duration_seconds) },
          { label: 'Size (MB)', get: (r) => s(r.recording_size_mb), right: true },
          { label: 'Media Asset', get: (r) => idShort(r.media_asset_id) },
          { label: 'Processed', get: (r) => boolYN(r.is_processed) },
          { label: 'Processing', get: (r) => s(r.processing_status) },
          { label: 'Available', get: (r) => boolYN(r.is_available) },
          { label: 'Available From', get: (r) => dDateTime(r.available_from) },
        ]}
      />

      <LmsTableSection
        title="Meetings"
        description="Virtual and in-person meeting sessions for Meet — provider-agnostic, with recurrence and recording state."
        table="meeting_records"
        live={meetingRecordsList.live}
        rows={meetingRecordsList.rows}
        columns={[
          { label: 'Meeting', get: (r) => s(r.title) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Cohort', get: (r) => idShort(r.cohort_id) },
          { label: 'Type', get: (r) => s(r.meeting_type) },
          { label: 'Provider', get: (r) => s(r.provider) },
          { label: 'Starts', get: (r) => dDateTime(r.start_time) },
          { label: 'Ends', get: (r) => dDateTime(r.end_time) },
          { label: 'Recurring', get: (r) => boolYN(r.is_recurring) },
          { label: 'Recording', get: (r) => s(r.recording_status) },
          { label: 'Status', get: (r) => s(r.status) },
        ]}
      />

      <LmsTableSection
        title="Meeting Participants"
        description="Who was invited to each meeting, who joined, and how long they stayed."
        table="meeting_participants"
        panelOf="meeting_records"
        live={meetingParticipantsList.live}
        rows={meetingParticipantsList.rows}
        columns={[
          { label: 'Meeting', get: (r) => idShort(r.meeting_id) },
          { label: 'Participant', get: (r) => idShort(r.user_id) },
          { label: 'Role', get: (r) => s(r.role) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Invited', get: (r) => dDateTime(r.invited_at) },
          { label: 'Joined', get: (r) => dDateTime(r.joined_at) },
          { label: 'Left', get: (r) => dDateTime(r.left_at) },
          { label: 'Duration', get: (r) => secs(r.duration_seconds) },
        ]}
      />

      <LmsTableSection
        title="Course Discussions"
        description="Discussion threads attached to courses and lessons."
        table="discussions"
        live={discussionsList.live}
        rows={discussionsList.rows}
        columns={[
          { label: 'Thread', get: (r) => trunc(r.title, 60) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Lesson', get: (r) => idShort(r.lesson_id) },
          { label: 'Author', get: (r) => idShort(r.author_user_id) },
          { label: 'Pinned', get: (r) => boolYN(r.pinned) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Started', get: (r) => dDate(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Discussion Replies"
        description="Replies inside course discussions, including nested replies."
        table="discussion_replies"
        panelOf="discussions"
        live={discussionRepliesList.live}
        rows={discussionRepliesList.rows}
        columns={[
          { label: 'Discussion', get: (r) => idShort(r.discussion_id) },
          { label: 'Reply To', get: (r) => idShort(r.parent_reply_id) },
          { label: 'Author', get: (r) => idShort(r.author_user_id) },
          { label: 'Reply', get: (r) => trunc(r.content, 70) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Posted', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Forum Threads"
        description="Community and Q&A board threads, with moderation and engagement counts."
        table="forum_threads"
        live={forumThreadsList.live}
        rows={forumThreadsList.rows}
        columns={[
          { label: 'Thread', get: (r) => trunc(r.title, 60) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Author', get: (r) => idShort(r.author_user_id) },
          { label: 'Pinned', get: (r) => boolYN(r.is_pinned) },
          { label: 'Locked', get: (r) => boolYN(r.is_locked) },
          { label: 'Replies', get: (r) => s(r.reply_count), right: true },
          { label: 'Views', get: (r) => s(r.view_count), right: true },
          { label: 'Moderation', get: (r) => s(r.ai_moderation_status) },
          { label: 'Started', get: (r) => dDate(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Forum Posts"
        description="Posts inside forum threads, including AI-generated and accepted-answer posts."
        table="forum_posts"
        panelOf="forum_threads"
        live={forumPostsList.live}
        rows={forumPostsList.rows}
        columns={[
          { label: 'Thread', get: (r) => idShort(r.thread_id) },
          { label: 'Author', get: (r) => idShort(r.author_user_id) },
          { label: 'Post', get: (r) => trunc(r.body, 70) },
          { label: 'Answer', get: (r) => boolYN(r.is_answer) },
          { label: 'AI Generated', get: (r) => boolYN(r.is_ai_generated) },
          { label: 'Upvotes', get: (r) => s(r.upvotes), right: true },
          { label: 'Posted', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Q&A Threads"
        description="Learner questions with AI answers, human answers, and flags for human follow-up."
        table="qa_threads"
        live={qaThreadsList.live}
        rows={qaThreadsList.rows}
        columns={[
          { label: 'Question', get: (r) => trunc(r.question_text, 70) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Lesson', get: (r) => idShort(r.lesson_id) },
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'AI Answered', get: (r) => (r.ai_answered_at ? 'Yes' : 'No') },
          { label: 'Flagged', get: (r) => boolYN(r.is_flagged_for_human) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Asked', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <LmsTableSection
        title="Mentorship Matches"
        description="Mentor and mentee pairings, human-made or AI-matched."
        table="mentorship_matches"
        live={mentorshipMatchesList.live}
        rows={mentorshipMatchesList.rows}
        columns={[
          { label: 'Mentor', get: (r) => idShort(r.mentor_user_id) },
          { label: 'Mentee', get: (r) => idShort(r.mentee_user_id) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'AI Matched', get: (r) => boolYN(r.is_ai_matched) },
          { label: 'Matched By', get: (r) => idShort(r.matched_by) },
          { label: 'Matched', get: (r) => dDate(r.matched_at) },
          { label: 'Status', get: (r) => s(r.status) },
        ]}
      />
    </div>
  );
}

// ------------------------------------------------------ portal shell pieces
// The portal homes stand on the customer Learn page (.pawz-theme skin:
// white cards, gray text and borders, teal primary). Sections mirror the
// LearnerProfilePortalPanel shape — a heading row with the lms.<table>
// badge, then the table inside the card treatment.

export interface StreakData {
  enrollmentId: string | null;
  currentStreakDays: number;
  longestStreakDays: number;
  lastActiveDate: string | null;
  streakType: string | null;
}

export interface ReadingProgressData {
  id: string;
  contentItemId: string | null;
  courseId: string | null;
  lessonId: string | null;
  resourceId: string | null;
  readingStatus: string | null;
  progressPercentage: number | null;
  currentPage: number | null;
  totalPages: number | null;
  currentSection: string | null;
  timeSpentSeconds: number | null;
  lastReadAt: string | null;
  completedAt: string | null;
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
  /** Honest empty copy for a live table with no rows yet. */
  emptyText?: string;
  panelOf?: string;
}) {
  return (
    <div className={panelOf ? 'space-y-2.5 border-l-2 border-muted pl-4' : 'space-y-2.5'}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-[14px] font-semibold text-foreground">{title}</h3>
          <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{description}</p>
        </div>
        <span className="shrink-0 rounded bg-muted/60 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          lms.{table}
          {panelOf ? ` · panel of ${panelOf}` : ''}
          {live ? ' · live read' : ' · API pending'}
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
            {live && rows !== null && rows !== undefined && rows.length > 0 &&
              rows.map((r, i) => (
                <tr key={String(r.id ?? i)} className="border-t">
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
            {live && (rows === null || rows === undefined || rows.length === 0) && (
              <tr className="border-t">
                <td colSpan={columns.length} className="px-4 py-6 text-center text-[12.5px] text-muted-foreground">
                  {emptyText ?? `No records in lms.${table} yet.`}
                </td>
              </tr>
            )}
            {!live && (
              <tr className="border-t">
                <td colSpan={columns.length} className="px-4 py-6 text-center text-[12.5px] text-muted-foreground">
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

// ============================================================================
// PORTAL — My Study Space: the learner's streak (lms.streak_tracking,
// read live) plus the home/personalization tables standing ready.
// ============================================================================

export function StudySpacePortalPanel({ streaks }: { streaks: StreakData[] }) {
  const streakRows = streaks as unknown as Row[];
  return (
    <PortalPanelShell
      label="My study space"
      intro="Your learning streak and the preferences that shape your classroom home — layout, shortcuts, and personalization. Your streak is read live from your learner record; the preference surfaces stand ready for their APIs."
    >
      <PortalTableSection
        title="Learning Streak"
        description="Consecutive active days, per enrollment. Study today to keep it alive."
        table="streak_tracking"
        live
        rows={streakRows}
        emptyText="No learning streak recorded yet — it starts with your first study day."
        columns={[
          { label: 'Streak Type', get: (r) => s(r.streakType) },
          { label: 'Current Streak', get: (r) => `${s(r.currentStreakDays)} days`, right: true },
          { label: 'Longest Streak', get: (r) => `${s(r.longestStreakDays)} days`, right: true },
          { label: 'Last Active', get: (r) => dDate(r.lastActiveDate) },
        ]}
      />

      <PortalTableSection
        title="Personalization"
        description="How the classroom adapts to you — pace, tone, difficulty, and learning style."
        table="personalization_state"
        live={false}
        columns={[
          { label: 'Pace', get: (r) => s(r.pace_preference) },
          { label: 'Tone', get: (r) => s(r.tone_preference) },
          { label: 'Difficulty', get: (r) => s(r.difficulty_level) },
          { label: 'Learning Style', get: (r) => s(r.learning_style) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <PortalTableSection
        title="Dashboard Layouts"
        description="Your saved home-dashboard widget arrangements."
        table="dashboard_layouts"
        live={false}
        columns={[
          { label: 'Layout', get: (r) => s(r.layout_type) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Cohort', get: (r) => idShort(r.cohort_id) },
          { label: 'Default', get: (r) => boolYN(r.is_default) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <PortalTableSection
        title="Quick Actions"
        description="Your home-dashboard shortcuts."
        table="quick_actions"
        live={false}
        columns={[
          { label: 'Shortcut', get: (r) => s(r.label) },
          { label: 'Action', get: (r) => s(r.action_type) },
          { label: 'Target', get: (r) => trunc(r.target_url, 40) },
          { label: 'Visible', get: (r) => boolYN(r.is_visible) },
          { label: 'Order', get: (r) => s(r.sort_order), right: true },
        ]}
      />

      <PortalTableSection
        title="Interface Preferences"
        description="Theme, landing page, and sidebar preferences for your classroom."
        table="user_ui_preferences"
        live={false}
        columns={[
          { label: 'Theme', get: (r) => s(r.preferred_theme) },
          { label: 'Landing Page', get: (r) => s(r.default_landing_page) },
          { label: 'Sidebar Collapsed', get: (r) => boolYN(r.sidebar_collapsed) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />
    </PortalPanelShell>
  );
}

// ============================================================================
// PORTAL — My Notebook: sections, their pages, templates, and the private
// per-lesson notes a learner keeps.
// ============================================================================

export function NotebookPortalPanel() {
  return (
    <PortalPanelShell
      label="My notebook"
      intro="Your study notebook — sections and pages for notes, outlines, and study guides, reusable templates, and the private notes you keep against lessons. These surfaces stand ready for their APIs."
    >
      <PortalTableSection
        title="Notebook Sections"
        description="The folders your notebook is organized into."
        table="notebook_sections"
        live={false}
        columns={[
          { label: 'Section', get: (r) => s(r.name) },
          { label: 'Type', get: (r) => s(r.section_type) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Color', get: (r) => s(r.color) },
          { label: 'Archived', get: (r) => boolYN(r.is_archived) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <PortalTableSection
        title="Notebook Pages"
        description="Pages inside your sections — rich-text notes, outlines, flashcards, and study guides."
        table="notebook_pages"
        panelOf="notebook_sections"
        live={false}
        columns={[
          { label: 'Page', get: (r) => trunc(r.title, 60) },
          { label: 'Type', get: (r) => s(r.page_type) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Lesson', get: (r) => idShort(r.lesson_id) },
          { label: 'Starred', get: (r) => boolYN(r.is_starred) },
          { label: 'Words', get: (r) => s(r.word_count), right: true },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <PortalTableSection
        title="Notebook Templates"
        description="Reusable page templates, shareable within your school."
        table="notebook_templates"
        live={false}
        columns={[
          { label: 'Template', get: (r) => s(r.name) },
          { label: 'Type', get: (r) => s(r.template_type) },
          { label: 'Shared', get: (r) => boolYN(r.is_shared) },
          { label: 'Used', get: (r) => s(r.usage_count), right: true },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <PortalTableSection
        title="Lesson Notes"
        description="Private notes you keep against lessons as you study."
        table="learner_notes"
        live={false}
        columns={[
          { label: 'Note', get: (r) => trunc(r.note_body, 80) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Lesson', get: (r) => idShort(r.lesson_id) },
          { label: 'AI Summary', get: (r) => boolYN(r.is_ai_summarized) },
          { label: 'Written', get: (r) => dDate(r.created_at) },
        ]}
      />
    </PortalPanelShell>
  );
}

// ============================================================================
// PORTAL — Books, Reads & Media: reading progress (lms.reading_progress,
// read live), reading lists and their items, media playlists and theirs.
// ============================================================================

export function LibraryPortalPanel({ readingProgress }: { readingProgress: ReadingProgressData[] }) {
  const readingRows = readingProgress as unknown as Row[];
  return (
    <PortalPanelShell
      label="Books, reads & media"
      intro="Your reading progress across books, study guides, and resources — read live from your learner record — plus your reading lists and media playlists, standing ready for their APIs."
    >
      <PortalTableSection
        title="Reading Progress"
        description="Where you left off in each book, guide, or resource."
        table="reading_progress"
        live
        rows={readingRows}
        emptyText="No reading in progress yet — your books and guides will track here as you read."
        columns={[
          { label: 'Item', get: (r) => idShort(r.contentItemId) },
          { label: 'Status', get: (r) => s(r.readingStatus) },
          { label: 'Progress', get: (r) => pct(r.progressPercentage), right: true },
          { label: 'Page', get: (r) => pageOf(r.currentPage, r.totalPages), right: true },
          { label: 'Section', get: (r) => s(r.currentSection) },
          { label: 'Last Read', get: (r) => dDate(r.lastReadAt) },
        ]}
      />

      <PortalTableSection
        title="Reading Lists"
        description="Curated reading collections for your courses."
        table="reading_lists"
        live={false}
        columns={[
          { label: 'List', get: (r) => s(r.name) },
          { label: 'Type', get: (r) => s(r.list_type) },
          { label: 'About', get: (r) => trunc(r.description, 60) },
          { label: 'Published', get: (r) => boolYN(r.is_published) },
          { label: 'Updated', get: (r) => dDate(r.updated_at) },
        ]}
      />

      <PortalTableSection
        title="Reading List Items"
        description="The items inside each reading list, in order."
        table="reading_list_items"
        panelOf="reading_lists"
        live={false}
        columns={[
          { label: 'Item', get: (r) => trunc(r.title, 60) },
          { label: 'Type', get: (r) => s(r.item_type) },
          { label: 'Required', get: (r) => boolYN(r.is_required) },
          { label: 'Est. Read', get: (r) => (r.estimated_read_time_minutes == null ? dash : `${r.estimated_read_time_minutes} min`), right: true },
          { label: 'Order', get: (r) => s(r.sort_order), right: true },
        ]}
      />

      <PortalTableSection
        title="Media Playlists"
        description="Curated video and audio collections for your courses."
        table="media_playlists"
        live={false}
        columns={[
          { label: 'Playlist', get: (r) => s(r.name) },
          { label: 'Type', get: (r) => s(r.playlist_type) },
          { label: 'Items', get: (r) => s(r.item_count), right: true },
          { label: 'Duration', get: (r) => secs(r.total_duration_seconds) },
          { label: 'Published', get: (r) => boolYN(r.is_published) },
        ]}
      />

      <PortalTableSection
        title="Playlist Items"
        description="The videos and audio inside each playlist, in order."
        table="media_playlist_items"
        panelOf="media_playlists"
        live={false}
        columns={[
          { label: 'Item', get: (r) => trunc(r.title, 60) },
          { label: 'Type', get: (r) => s(r.item_type) },
          { label: 'Duration', get: (r) => secs(r.duration_seconds) },
          { label: 'Required', get: (r) => boolYN(r.is_required) },
          { label: 'Order', get: (r) => s(r.sort_order), right: true },
        ]}
      />
    </PortalPanelShell>
  );
}

// ============================================================================
// PORTAL — Community & Live: the learner-facing homes of discussions,
// forum_threads, qa_threads, live_sessions, meeting_records and
// mentorship_matches (admin homes stand in the console's Live & Community
// tab), plus peer study groups and their members.
// ============================================================================

export function CommunityPortalPanel() {
  return (
    <PortalPanelShell
      label="Community & live"
      intro="Your course discussions, the community forum, Q&A with instructors, upcoming live sessions and meetings, your mentor match, and peer study groups. These surfaces stand ready for their APIs."
    >
      <PortalTableSection
        title="Course Discussions"
        description="Discussion threads in your courses and lessons."
        table="discussions"
        live={false}
        columns={[
          { label: 'Thread', get: (r) => trunc(r.title, 60) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Pinned', get: (r) => boolYN(r.pinned) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Started', get: (r) => dDate(r.created_at) },
        ]}
      />

      <PortalTableSection
        title="Forum"
        description="Community and Q&A board threads across the school."
        table="forum_threads"
        live={false}
        columns={[
          { label: 'Thread', get: (r) => trunc(r.title, 60) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Replies', get: (r) => s(r.reply_count), right: true },
          { label: 'Views', get: (r) => s(r.view_count), right: true },
          { label: 'Pinned', get: (r) => boolYN(r.is_pinned) },
          { label: 'Started', get: (r) => dDate(r.created_at) },
        ]}
      />

      <PortalTableSection
        title="Q&A"
        description="Questions from learners, answered by AI and instructors."
        table="qa_threads"
        live={false}
        columns={[
          { label: 'Question', get: (r) => trunc(r.question_text, 70) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Answered', get: (r) => dDateTime(r.answered_at) },
          { label: 'Asked', get: (r) => dDateTime(r.created_at) },
        ]}
      />

      <PortalTableSection
        title="Live Sessions"
        description="Scheduled live teaching sessions for your courses and cohorts."
        table="live_sessions"
        live={false}
        columns={[
          { label: 'Session', get: (r) => s(r.title) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Type', get: (r) => s(r.session_type) },
          { label: 'Starts', get: (r) => dDateTime(r.starts_at) },
          { label: 'Ends', get: (r) => dDateTime(r.ends_at) },
          { label: 'Status', get: (r) => s(r.status) },
        ]}
      />

      <PortalTableSection
        title="Meetings"
        description="Meetings scheduled for your courses and cohorts."
        table="meeting_records"
        live={false}
        columns={[
          { label: 'Meeting', get: (r) => s(r.title) },
          { label: 'Type', get: (r) => s(r.meeting_type) },
          { label: 'Starts', get: (r) => dDateTime(r.start_time) },
          { label: 'Ends', get: (r) => dDateTime(r.end_time) },
          { label: 'Status', get: (r) => s(r.status) },
        ]}
      />

      <PortalTableSection
        title="Mentorship"
        description="Your mentor and mentee matches."
        table="mentorship_matches"
        live={false}
        columns={[
          { label: 'Mentor', get: (r) => idShort(r.mentor_user_id) },
          { label: 'Mentee', get: (r) => idShort(r.mentee_user_id) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Status', get: (r) => s(r.status) },
          { label: 'Matched', get: (r) => dDate(r.matched_at) },
        ]}
      />

      <PortalTableSection
        title="Peer Study Groups"
        description="Study groups for your courses and cohorts."
        table="peer_study_groups"
        live={false}
        columns={[
          { label: 'Group', get: (r) => s(r.group_name) },
          { label: 'Course', get: (r) => idShort(r.course_id) },
          { label: 'Members', get: (r) => pageOf(r.current_members, r.max_members), right: true },
          { label: 'AI Formed', get: (r) => boolYN(r.is_ai_formed) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
        ]}
      />

      <PortalTableSection
        title="Study Group Members"
        description="Who belongs to each of your study groups."
        table="peer_study_group_members"
        panelOf="peer_study_groups"
        live={false}
        columns={[
          { label: 'Group', get: (r) => idShort(r.group_id) },
          { label: 'Learner', get: (r) => idShort(r.learner_user_id) },
          { label: 'Role', get: (r) => s(r.role) },
          { label: 'Active', get: (r) => boolYN(r.is_active) },
          { label: 'Joined', get: (r) => dDate(r.joined_at) },
        ]}
      />
    </PortalPanelShell>
  );
}
