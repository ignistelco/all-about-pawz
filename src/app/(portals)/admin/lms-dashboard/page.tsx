'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';
import { GraduationCap, BookOpen, FolderOpen, Users, PawPrint, TrendingUp, ClipboardCheck, Award, HeartHandshake, Bell, ShieldCheck, ArrowRightLeft, Bot, LayoutGrid, Search, ChevronRight, FileText, Truck, Video } from 'lucide-react';
import type { DawgNavSection } from '@/lib/types';
import { LearnerTrackingSurface, QuizReportingSurface, LearnerFeedbackSurface } from '@/components/pawz/LmsReportingSurfaces';
import { PathwaysSurface, CourseAuthoringSurface, LessonsContentSurface, PublishingSurface, MediaLibrarySurface, DeliveryModesSurface } from '@/components/pawz/LmsCurriculumSurfaces';
import { CohortsSurface, EnrollmentsAdminSurface, PacingSurface, LearnerRecordsSurface } from '@/components/pawz/LmsEnrollmentSurfaces';
import { LiveCommunitySurface } from '@/components/pawz/LmsDeliverySurfaces';
import { GradingQueueSurface, QuizAuthoringSurface, RubricsSurface, SubmissionsSurface } from '@/components/pawz/LmsAssessmentSurfaces';
import { SkillsRegistrySurface, CredentialsSurface, BadgesGamificationSurface } from '@/components/pawz/LmsSkillsSurfaces';
import { AiTeachingSessionsSurface, AiConsentSurface, AiEscalationSurface, AiAssessmentSurface, AiInstructorConfigSurface, AiContentStudioSurface, AiRagCorpusSurface, AiRoleplaySurface } from '@/components/pawz/LmsAiTeachingSurfaces';
import { AnnouncementsSurface, NotificationsSurface, SupportReferralsSurface, SafetyWellnessSurface } from '@/components/pawz/LmsCommsSurfaces';
import { ClockHoursSurface, AuditLedgerSurface, FunderReportsSurface, OutcomesSurface } from '@/components/pawz/LmsComplianceSurfaces';
import { BridgeSyncSurface } from '@/components/pawz/LmsBridgeSurfaces';

// ============================================================================
// LMS Admin Portal — tabbed layout matching the Settings page design.
//
// Left nav: categorized tabs (13 LMS domains grouped into 5 categories).
// Right panel: the active tab's component.
//
// Each tab is a real component — not a flat placeholder. Components fetch
// from the lms.* schema tables via /api/admin/lms/* endpoints.
// ============================================================================

type LmsTabId =
  | 'overview'
  | 'pathways' | 'courses' | 'lessons' | 'versioning'
  | 'media-library' | 'scorm' | 'delivery' | 'live-community'
  | 'cohorts' | 'enrollments' | 'pacing' | 'learner-records'
  | 'ai-sessions' | 'consent' | 'escalation' | 'ai-assessment'
  | 'progress' | 'clock-hours'
  | 'grading-queue' | 'quizzes' | 'quiz-reporting' | 'rubrics' | 'submissions'
  | 'skills' | 'credentials' | 'badges'
  | 'referrals' | 'safety' | 'outcomes' | 'learner-feedback'
  | 'announcements' | 'notifications'
  | 'audit-ledger' | 'funder-reports'
  | 'bridge' | 'ai-config' | 'ai-content' | 'ai-rag' | 'ai-roleplay';

interface TabConfig {
  id: LmsTabId;
  label: string;
  icon: React.ElementType;
  badge?: string;
}

interface TabCategory {
  title: string;
  tabs: TabConfig[];
}

const TAB_CATEGORIES: TabCategory[] = [
  {
    title: 'ACADEMY OVERVIEW',
    tabs: [
      { id: 'overview', label: 'Dashboard', icon: LayoutGrid },
    ],
  },
  {
    title: '2. CURRICULUM',
    tabs: [
      { id: 'pathways', label: 'Pathways', icon: GraduationCap },
      { id: 'courses', label: 'Courses', icon: BookOpen },
      { id: 'lessons', label: 'Lessons & Content Blocks', icon: BookOpen },
      { id: 'versioning', label: 'Publishing & Versions', icon: ShieldCheck },
    ],
  },
  {
    title: '3. MEDIA & 4. DELIVERY',
    tabs: [
      { id: 'media-library', label: 'Media Library', icon: FolderOpen },
      { id: 'delivery', label: 'Delivery Modes', icon: Truck },
      { id: 'live-community', label: 'Live & Community', icon: Video },
      { id: 'cohorts', label: 'Cohorts', icon: Users },
      { id: 'enrollments', label: 'Enrollments', icon: Users },
      { id: 'pacing', label: 'Pacing Schedules', icon: TrendingUp },
      { id: 'learner-records', label: 'Learner Records', icon: FileText },
    ],
  },
  {
    title: '5. AI & 6. PROGRESS',
    tabs: [
      { id: 'ai-sessions', label: 'AI Teaching Sessions', icon: PawPrint },
      { id: 'consent', label: 'AI Consent Gate', icon: ShieldCheck },
      { id: 'escalation', label: 'Human Escalation Queue', icon: HeartHandshake },
      { id: 'ai-assessment', label: 'AI Assessment & Remediation', icon: Bot },
      { id: 'progress', label: 'Learner Progress', icon: TrendingUp },
      { id: 'clock-hours', label: 'Clock-Hour Ledger', icon: ClipboardCheck, badge: 'Audit' },
    ],
  },
  {
    title: '7. ASSESSMENT & 8. CREDENTIALS',
    tabs: [
      { id: 'grading-queue', label: 'Grading Queue', icon: ClipboardCheck },
      { id: 'quizzes', label: 'Quiz Bank', icon: BookOpen },
      { id: 'quiz-reporting', label: 'Quiz Reporting', icon: TrendingUp },
      { id: 'rubrics', label: 'Rubrics', icon: ClipboardCheck },
      { id: 'submissions', label: 'Artifact Submissions', icon: FolderOpen },
      { id: 'skills', label: 'Skills Registry', icon: Award },
      { id: 'credentials', label: 'Credentials & Diplomas', icon: Award },
      { id: 'badges', label: 'Badges', icon: Award },
    ],
  },
  {
    title: '9. SUPPORT & 10. COMMS',
    tabs: [
      { id: 'referrals', label: 'Support Referrals', icon: HeartHandshake },
      { id: 'safety', label: 'Safety Incidents', icon: ShieldCheck },
      { id: 'outcomes', label: 'Workforce Outcomes', icon: TrendingUp },
      { id: 'learner-feedback', label: 'Learner Feedback', icon: HeartHandshake },
      { id: 'announcements', label: 'Announcements', icon: Bell },
      { id: 'notifications', label: 'Notification Log', icon: Bell },
    ],
  },
  {
    title: '11. COMPLIANCE & 12. BRIDGE',
    tabs: [
      { id: 'audit-ledger', label: 'Audit Ledger', icon: ShieldCheck, badge: 'Immutable' },
      { id: 'funder-reports', label: 'Funder Reports', icon: FileText },
      { id: 'bridge', label: 'Platform Bridge', icon: ArrowRightLeft },
    ],
  },
  {
    title: '13. AI INSTRUCTOR',
    tabs: [
      { id: 'ai-config', label: 'AI Instructor Config', icon: Bot },
      { id: 'ai-content', label: 'AI Content Studio', icon: Bot },
      { id: 'ai-rag', label: 'RAG Corpus', icon: BookOpen },
      { id: 'ai-roleplay', label: 'Roleplay Studio', icon: PawPrint },
    ],
  },
];

const ALL_TABS: TabConfig[] = TAB_CATEGORIES.flatMap((c) => c.tabs);

export default function LMSDashboardPage() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<LmsTabId>('overview');
  const [search, setSearch] = useState('');
  const [stats, setStats] = useState<{ courses: number; pathways: number; enrollments: number; sessions: number | string }>({ courses: 0, pathways: 0, enrollments: 0, sessions: '—' });

  useEffect(() => {
    fetch('/api/courses')
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d?.courses) setStats(prev => ({ ...prev, courses: d.courses.length })); })
      .catch(() => {});
    // Real academy counts from the lms schema via the existing admin LMS API.
    // If the read is not exposed yet, the count stays at its honest initial
    // state rather than a hardcoded figure.
    fetch('/api/admin/lms/pathways?limit=1')
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d && !d._empty && typeof d.total === 'number') setStats(prev => ({ ...prev, pathways: d.total })); })
      .catch(() => {});
    fetch('/api/admin/lms/enrollments?limit=1')
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d && !d._empty && typeof d.total === 'number') setStats(prev => ({ ...prev, enrollments: d.total })); })
      .catch(() => {});
  }, []);

  const filteredCategories = TAB_CATEGORIES.map(cat => ({
    ...cat,
    tabs: cat.tabs.filter(t => !search || t.label.toLowerCase().includes(search.toLowerCase())),
  })).filter(cat => cat.tabs.length > 0);

  const activeTabConfig = ALL_TABS.find(t => t.id === activeTab);

  return (
    <div className="flex h-full min-h-screen bg-background">
      {/* LEFT NAV — tabbed sidebar */}
      <div className="w-[280px] shrink-0 border-r border-border bg-card overflow-y-auto custom-scrollbar">
        <div className="p-4 border-b border-border">
          <h1 className="text-[16px] font-semibold tracking-tight text-foreground flex items-center gap-2">
            <GraduationCap className="size-5" /> Leashed Academy
          </h1>
          <p className="text-[11px] text-muted-foreground mt-0.5">LMS Admin Controls</p>
        </div>

        {/* Search */}
        <div className="p-3 border-b border-border">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
            <input
              type="text" value={search} onChange={e => setSearch(e.target.value)}
              placeholder="Search LMS modules…"
              className="w-full border border-border rounded-lg pl-8 pr-3 py-1.5 text-[12px] focus:outline-none focus:border-primary"
            />
          </div>
        </div>

        {/* Tab categories */}
        <nav className="py-2">
          {filteredCategories.map((cat) => (
            <div key={cat.title} className="mb-1">
              <p className="px-4 pt-3 pb-1 text-[9px] font-bold uppercase tracking-[0.14em] text-muted-foreground/60">
                {cat.title}
              </p>
              {cat.tabs.map(tab => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      'w-full flex items-center gap-2.5 px-4 py-2 text-[13px] font-medium transition-colors cursor-pointer text-left',
                      isActive
                        ? 'bg-primary/10 text-primary border-r-2 border-primary'
                        : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                    )}
                  >
                    <Icon className="size-4 shrink-0" />
                    <span className="flex-1 truncate">{tab.label}</span>
                    {tab.badge && (
                      <span className="text-[8px] font-bold uppercase px-1.5 py-0.5 rounded bg-warning/10 text-warning">
                        {tab.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </div>

      {/* RIGHT PANEL — active tab content */}
      <div className="flex-1 overflow-y-auto custom-scrollbar">
        {/* Header bar */}
        <div className="sticky top-0 z-10 bg-card border-b border-border px-6 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            {activeTabConfig && <activeTabConfig.icon className="size-4 text-muted-foreground" />}
            <h2 className="text-[15px] font-semibold text-foreground">{activeTabConfig?.label}</h2>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
            <span>{stats.pathways} pathways</span>
            <span>·</span>
            <span>{stats.courses} courses</span>
          </div>
        </div>

        {/* Tab content */}
        <div className="p-6">
          <LmsTabContent tabId={activeTab} stats={stats} />
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// Tab Content Router — renders the right component for each tab
// ============================================================================
function LmsTabContent({ tabId, stats }: { tabId: LmsTabId; stats: any }) {
  switch (tabId) {
    case 'overview':
      return <OverviewTab stats={stats} />;

    // 2. Curriculum
    case 'pathways':
      return <PathwaysSurface />;
    case 'courses':
      return <CourseAuthoringSurface />;
    case 'lessons':
      return <LessonsContentSurface />;
    case 'versioning':
      return <PublishingSurface />;

    // 3. Media & 4. Delivery
    case 'media-library':
      return <MediaLibrarySurface />;
    case 'delivery':
      return <DeliveryModesSurface />;
    case 'live-community':
      return <LiveCommunitySurface />;
    case 'cohorts':
      return <CohortsSurface />;
    case 'enrollments':
      return <EnrollmentsAdminSurface />;
    case 'pacing':
      return <PacingSurface />;
    case 'learner-records':
      return <LearnerRecordsSurface />;

    // 5. AI & 6. Progress
    case 'ai-sessions':
      return <AiTeachingSessionsSurface />;
    case 'consent':
      return <AiConsentSurface />;
    case 'escalation':
      return <AiEscalationSurface />;
    case 'ai-assessment':
      return <AiAssessmentSurface />;
    case 'progress':
      return <LearnerTrackingSurface />;
    case 'clock-hours':
      return <ClockHoursSurface />;

    // 7. Assessment & 8. Credentials
    case 'grading-queue':
      return <GradingQueueSurface />;
    case 'quizzes':
      return <QuizAuthoringSurface />;
    case 'quiz-reporting':
      return <QuizReportingSurface />;
    case 'rubrics':
      return <RubricsSurface />;
    case 'submissions':
      return <SubmissionsSurface />;
    case 'skills':
      return <SkillsRegistrySurface />;
    case 'credentials':
      return <CredentialsSurface />;
    case 'badges':
      return <BadgesGamificationSurface />;

    // 9. Support & 10. Comms
    case 'referrals':
      return <SupportReferralsSurface />;
    case 'safety':
      return <SafetyWellnessSurface />;
    case 'outcomes':
      return <OutcomesSurface />;
    case 'learner-feedback':
      return <LearnerFeedbackSurface />;
    case 'announcements':
      return <AnnouncementsSurface />;
    case 'notifications':
      return <NotificationsSurface />;

    // 11. Compliance & 12. Bridge
    case 'audit-ledger':
      return <AuditLedgerSurface />;
    case 'funder-reports':
      return <FunderReportsSurface />;
    case 'bridge':
      return <BridgeSyncSurface />;

    // 13. AI Instructor
    case 'ai-config':
      return <AiInstructorConfigSurface />;
    case 'ai-content':
      return <AiContentStudioSurface />;
    case 'ai-rag':
      return <AiRagCorpusSurface />;
    case 'ai-roleplay':
      return <AiRoleplaySurface />;

    default:
      return <div className="text-muted-foreground">Select a module from the left.</div>;
  }
}

// ============================================================================
// TAB COMPONENTS — each is a real shell with tables, forms, and data hooks
// ============================================================================

// --- Overview ---
function OverviewTab({ stats }: { stats: any }) {
  const cards = [
    { label: 'Pathways', value: stats.pathways, sub: 'Career pathways in lms.pathways' },
    { label: 'Courses', value: stats.courses, sub: 'Authored curriculum' },
    { label: 'Enrollments', value: stats.enrollments, sub: 'Enrollments in lms.enrollments' },
    { label: 'AI Sessions', value: stats.sessions, sub: 'Teaching sessions · count API pending' },
  ];
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {cards.map(c => (
          <div key={c.label} className="border border-border bg-card rounded-xl p-5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">{c.label}</p>
            <p className="text-3xl font-bold text-foreground mt-2">{c.value}</p>
            <p className="text-[11px] text-muted-foreground mt-1">{c.sub}</p>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="border border-border rounded-xl p-5">
          <h3 className="text-[14px] font-semibold mb-2">Curriculum Status</h3>
          <p className="text-[13px] text-muted-foreground">Pathways, courses, and lessons are authored under Curriculum. Published courses land in the customer portal's Learn face with their classes.</p>
        </div>
        <div className="border border-border rounded-xl p-5">
          <h3 className="text-[14px] font-semibold mb-2">Compliance Status</h3>
          <p className="text-[13px] text-muted-foreground">Clock-hour records live in the Clock-Hour Ledger. The audit trail and funder/state-board reporting live under Compliance &amp; Bridge.</p>
        </div>
      </div>
    </div>
  );
}

// --- Generic tab shell (used by all domain tabs until wired) ---
function DomainTabShell({ title, description, columns, tables }: { title: string; description: string; columns: string[]; tables: string[] }) {
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-[16px] font-semibold text-foreground">{title}</h3>
        <p className="text-[13px] text-muted-foreground mt-1">{description}</p>
      </div>
      <div className="border border-border rounded-lg overflow-hidden">
        <div className="bg-muted/40 px-4 py-2.5 border-b border-border">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Data Table</span>
        </div>
        <table className="w-full text-sm">
          <thead className="bg-muted/20">
            <tr>
              {columns.map(col => (
                <th key={col} className="px-4 py-2 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{col}</th>
              ))}
              <th className="px-4 py-2 text-right text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-border">
              <td colSpan={columns.length + 1} className="px-4 py-8 text-center text-[13px] text-muted-foreground">
                No records yet. Data will appear here when wired to {tables.join(', ')}.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

// --- 2. Curriculum + 3. Media & 4. Delivery ---
// Real per-table surfaces live in @/components/pawz/LmsCurriculumSurfaces
// (Cluster 1: pathways, course authoring, lessons/content, publishing,
// media library, delivery modes) and are mounted by the router above.
// Real per-table surfaces for Cohorts / Enrollments / Pacing / Learner
// Records live in @/components/pawz/LmsEnrollmentSurfaces (Cluster 2:
// cohorts + cohort panels, program tracks, mass enrollment batches,
// pacing schedules, emergency contacts, guardian consents, minor records)
// and are mounted by the router above.
// The Live & Community tab's per-table surfaces live in
// @/components/pawz/LmsDeliverySurfaces (Cluster 3: live sessions +
// breakout rooms + recordings, meetings + participants, discussions +
// replies, forum threads + posts, Q&A threads, mentorship matches);
// Cluster 3's learner-facing homes stand on the customer Learn page.

// --- 5. AI & 6. Progress ---
// Real per-table surfaces for the AI Teaching Sessions, AI Consent Gate,
// Human Escalation Queue, and AI Assessment & Remediation tabs live in
// @/components/pawz/LmsAiTeachingSurfaces (Cluster 6: ai_teaching_sessions
// + turn logs + tutor messages + session summaries + telemetry,
// ai_consent_gates, ai_escalation_queue, human_escalation_routing,
// ai_safety_incidents, ai_competency_assessments,
// ai_remediation_recommendations) and are mounted by the router above.
// NOTE: the old Consent Gate shell also named lms.consent_records — that
// table belongs to Cluster 8 (Compliance); its component stands in the
// Audit Ledger surface (LmsComplianceSurfaces.tsx).
// NOTE: lms.ai_safety_incidents is also named in the Safety Incidents
// placeholder below — that naming belongs to Cluster 7 and stays until
// that cluster mounts its surface; the table's Cluster 6 home is the
// Human Escalation Queue surface.
// ClockHoursTab placeholder replaced by Cluster 8's ClockHoursSurface
// (src/components/pawz/LmsComplianceSurfaces.tsx): clock_hour_ledger +
// clock_hour_audit_view.

// --- 7. Assessment & 8. Credentials ---
// Real per-table surfaces for the Grading Queue, Quiz Bank (authoring),
// Rubrics, and Artifact Submissions tabs live in
// @/components/pawz/LmsAssessmentSurfaces (Cluster 4: submission reviews,
// grading workflow, grading scales, grade book categories, assignments,
// question variants, oral/practical assessments, rubrics + criteria,
// artifact submissions + attachments + storage) and are mounted by the
// router above. Quiz definitions/questions/settings and attempt reporting
// stand in Quiz Reporting (LmsReportingSurfaces) — not rebuilt here.
// Real per-table surfaces for the Skills Registry, Credentials &
// Diplomas, and Badges tabs live in @/components/pawz/LmsSkillsSurfaces
// (Cluster 5: skill domains, skills, skill progress, skill sign-offs +
// sign-off events, credential definitions + definition skills +
// requirements, issued credentials, credential verifications, credential
// sync log, salon conversions, badge definitions, learner badges,
// learner points, point transactions, leaderboards + snapshots,
// gamification settings) and are mounted by the router above.
// NOTE: lms.salon_conversions was also named in the old Platform Bridge
// placeholder — Cluster 9's bridge surface does not duplicate it; the
// table's Cluster 5 home is the Credentials surface.

// --- 9. Support & 10. Comms ---
// ReferralsTab placeholder replaced by Cluster 7's SupportReferralsSurface
// (src/components/pawz/LmsCommsSurfaces.tsx): support_referrals + its
// support_case_notes panel + navigator profiles/caseloads/check-ins +
// benefits-cliff coaching.
// SafetyTab placeholder replaced by Cluster 7's SafetyWellnessSurface
// (src/components/pawz/LmsCommsSurfaces.tsx): safety_incidents +
// crisis_response_log + learner_wellness_checkins. NOTE: the shell also
// named lms.ai_safety_incidents — its Cluster 6 home is the Human
// Escalation Queue in LmsAiTeachingSurfaces.tsx; it is not duplicated here.
// OutcomesTab placeholder replaced by Cluster 8's OutcomesSurface
// (src/components/pawz/LmsComplianceSurfaces.tsx): workforce_outcomes +
// workforce_placement_tracking. NOTE: the shell also named
// lms.benefits_cliff_coaching — its Cluster 7 home is the Support &
// Navigators surface in LmsCommsSurfaces.tsx; it is not duplicated here.
// AnnouncementsTab placeholder replaced by Cluster 7's AnnouncementsSurface
// (src/components/pawz/LmsCommsSurfaces.tsx): announcements (live) +
// message_templates.
// NotificationsTab placeholder replaced by Cluster 7's NotificationsSurface
// (src/components/pawz/LmsCommsSurfaces.tsx): notification_center +
// user_notifications + notification_queue + its notification_delivery_log
// panel.

// --- 11. Compliance & 12. Bridge ---
// AuditLedgerTab placeholder replaced by Cluster 8's AuditLedgerSurface
// (src/components/pawz/LmsComplianceSurfaces.tsx): platform_audit_log +
// its audit_trail_details panel + consent_records +
// data_retention_policies. NOTE: the shell also named
// lms.clock_hour_audit_view — its single home is the Clock Hours
// surface, per the component map.
// FunderReportsTab placeholder replaced by Cluster 8's
// FunderReportsSurface (src/components/pawz/LmsComplianceSurfaces.tsx):
// compliance_report_runs + compliance_documents + funder_reports.
// BridgeTab placeholder replaced by Cluster 9's BridgeSyncSurface
// (src/components/pawz/LmsBridgeSurfaces.tsx): commerce_sync_queue +
// crm_sync_queue + platform_bridge_sync_log + conversion_records +
// free_license_grants + webhook_log. NOTE: the shell also named
// lms.salon_conversions — its Cluster 5 home is the Credentials
// surface in LmsSkillsSurfaces.tsx; it is not duplicated here.

// --- 13. AI Instructor ---
// Real per-table surfaces for the AI Instructor Config, AI Content
// Studio, RAG Corpus, and Roleplay Studio tabs live in
// @/components/pawz/LmsAiTeachingSurfaces (Cluster 6: ai_instructor_
// personas + persona configurations + co-instructor assignments,
// ai_model_configs, ai_prompt_templates, ai_safety_filters,
// ai_usage_tracking, ai_content_drafts, ai_content_approval_queue,
// ai_generated_lectures + lecture approval queue, ai_assessment_
// generation_jobs, ai_test_case_generation, rag_sources,
// ai_rag_documents + rag chunks + rag queries, roleplay_scenarios,
// ai_roleplay_evaluations) and are mounted by the router above. The AI
// Instructor Config surface also stands on /admin/lms-ai-instructor and
// the AI Teaching Sessions surface on /admin/lms-ai-teaching.
