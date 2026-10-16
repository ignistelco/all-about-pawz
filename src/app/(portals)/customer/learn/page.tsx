'use client';

// ============================================================================
// Customer Portal — Learn (the classroom, imported into the portal).
//
// This is the /classroom face living inside the customer portal, per the
// owner's ruling: the LMS is two-fold — the admin authors, the student
// learns HERE, on the same account (no separate Learning sign-in). The face
// is rebuilt on the PORTALS design system (.pawz-theme): white canvas and
// cards, gray text and borders, teal primary (#007C7D), Hanken Grotesk —
// none of the standalone classroom's own skin (cream/gold/Playfair, its
// separate stylesheet) comes with it.
//
// Data: GET /api/customer/learn reads the real `lms` schema — the person's
// enrollments + progress + each course's modules, the published course
// catalog (the admin↔portal publish bridge: a course published in admin
// lands here WITH its published modules), and their learning streak +
// reading progress. POST /api/customer/learn enrolls:
// a real lms.enrollments row, written when the course has a published
// curriculum version — otherwise the card says so honestly. A customer with
// no enrollments gets an honest not-enrolled state over the real catalog;
// nothing here is sample data.
// ============================================================================

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock,
  GraduationCap,
  Layers,
  LifeBuoy,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  LearnerProfilePortalPanel,
  type LearnerProfileData,
} from '@/components/pawz/LmsEnrollmentSurfaces';
import {
  CommunityPortalPanel,
  LibraryPortalPanel,
  NotebookPortalPanel,
  StudySpacePortalPanel,
  type ReadingProgressData,
  type StreakData,
} from '@/components/pawz/LmsDeliverySurfaces';
import {
  AssignmentsPortalPanel,
  QuizzesPortalPanel,
  ReviewsPortalPanel,
} from '@/components/pawz/LmsAssessmentSurfaces';
import { LEARN_SECTIONS } from '@/components/pawz/customer/learn-sections';
import { AchievementsPortalPanel } from '@/components/pawz/LmsSkillsSurfaces';
import { AiTutorPortalPanel } from '@/components/pawz/LmsAiTeachingSurfaces';
import { AiTutorChatPanel } from '@/components/pawz/LmsTutorChat';
import {
  MessagesPortalPanel,
  NotificationsPortalPanel,
  SupportResourcesPortalPanel,
  type AnnouncementData,
  type CommunityResourceData,
  type ConversationData,
  type InAppMessageData,
  type LearnerReminderData,
  type NavigatorCheckInData,
  type NotificationCenterData,
  type NotificationPreferenceData,
  type ResourceDirectoryData,
  type UserNotificationData,
  type WellnessCheckinData,
} from '@/components/pawz/LmsCommsSurfaces';
import {
  FilesPortalPanel,
  type FileFolderData,
  type FileUploadData,
  type SharedLinkData,
  type StorageUsageData,
} from '@/components/pawz/LmsWorkspaceSurfaces';

interface CourseInfo {
  id: string;
  title: string;
  code: string | null;
  slug: string;
  description: string | null;
  courseType: string;
  difficultyLevel: string;
  totalEstimatedHours: number | null;
  coverImageUrl: string | null;
  category: string | null;
}

interface ModuleInfo {
  id: string;
  title: string;
  slug: string;
  sortOrder: number;
  isRequired: boolean;
  estimatedMinutes: number | null;
  lessonsCount: number;
  progress: {
    status: string;
    progressPercentage: number;
    lessonsCompleted: number;
    lessonsTotal: number;
  } | null;
}

interface Enrollment {
  id: string;
  status: string;
  deliveryMode: string;
  enrolledAt: string | null;
  completedAt: string | null;
  lastActivityAt: string | null;
  progressPercentage: number;
  lessonsCompleted: number;
  lessonsTotal: number;
  course: CourseInfo;
  modules: ModuleInfo[];
}

interface CatalogCourse extends CourseInfo {
  enrolled: boolean;
  /** True when the course also has a published curriculum version — the
   *  only state in which the enroll write path can mint a real enrollment. */
  enrollable: boolean;
}

interface LearnPayload {
  learnerName: string | null;
  profile: LearnerProfileData | null;
  enrollments: Enrollment[];
  catalog: CatalogCourse[];
  streaks: StreakData[];
  readingProgress: ReadingProgressData[];
  announcements: AnnouncementData[];
  inAppMessages: InAppMessageData[];
  conversations: ConversationData[];
  notificationCenter: NotificationCenterData[];
  userNotifications: UserNotificationData[];
  notificationPreferences: NotificationPreferenceData[];
  learnerReminders: LearnerReminderData[];
  wellnessCheckins: WellnessCheckinData[];
  navigatorCheckIns: NavigatorCheckInData[];
  communityResources: CommunityResourceData[];
  resourceDirectory: ResourceDirectoryData[];
  fileFolders: FileFolderData[];
  fileUploads: FileUploadData[];
  sharedLinks: SharedLinkData[];
  storageUsage: StorageUsageData[];
}

const TYPE_LABEL: Record<string, string> = {
  program: 'Program',
  course: 'Course',
  certification_prep: 'Certification prep',
};

const typeLabel = (t: string): string =>
  TYPE_LABEL[t] ?? (t ? t.replaceAll('_', ' ') : 'Course');

const prettyDate = (iso: string | null): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};

const statusChip = (status: string): { label: string; className: string } => {
  switch (status.toLowerCase()) {
    case 'active':
      return { label: 'Active', className: 'bg-primary/10 text-primary' };
    case 'completed':
      return { label: 'Completed', className: 'bg-success/10 text-success' };
    case 'paused':
    case 'suspended':
      return { label: 'Paused', className: 'bg-muted text-muted-foreground' };
    case 'dropped':
    case 'withdrawn':
      return { label: 'Withdrawn', className: 'bg-muted text-muted-foreground' };
    default:
      return {
        label: status ? status.replaceAll('_', ' ') : 'Enrolled',
        className: 'bg-muted text-muted-foreground',
      };
  }
};

export default function LearnPage() {
  const [data, setData] = useState<LearnPayload | null>(null);
  const [unauthorized, setUnauthorized] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [openCourseId, setOpenCourseId] = useState<string | null>(null);
  const [enrollingId, setEnrollingId] = useState<string | null>(null);
  const [enrollError, setEnrollError] = useState<{ courseId: string; message: string } | null>(null);

  // Loading is DERIVED — never set synchronously inside an effect body
  // (the portal's React 19 convention).
  const loading = data === null && !unauthorized && !pageError;

  const load = useCallback(() => {
    fetch('/api/customer/learn')
      .then(async (r) => {
        if (r.status === 401) {
          setUnauthorized(true);
          return null;
        }
        if (!r.ok) {
          setPageError('Could not load your courses right now.');
          return null;
        }
        return r.json();
      })
      .then((d) => {
        if (!d) return;
        setData({
          learnerName: d.learnerName ?? null,
          profile: d.profile ?? null,
          enrollments: Array.isArray(d.enrollments) ? d.enrollments : [],
          catalog: Array.isArray(d.catalog) ? d.catalog : [],
          streaks: Array.isArray(d.streaks) ? d.streaks : [],
          readingProgress: Array.isArray(d.readingProgress) ? d.readingProgress : [],
          announcements: Array.isArray(d.announcements) ? d.announcements : [],
          inAppMessages: Array.isArray(d.inAppMessages) ? d.inAppMessages : [],
          conversations: Array.isArray(d.conversations) ? d.conversations : [],
          notificationCenter: Array.isArray(d.notificationCenter) ? d.notificationCenter : [],
          userNotifications: Array.isArray(d.userNotifications) ? d.userNotifications : [],
          notificationPreferences: Array.isArray(d.notificationPreferences) ? d.notificationPreferences : [],
          learnerReminders: Array.isArray(d.learnerReminders) ? d.learnerReminders : [],
          wellnessCheckins: Array.isArray(d.wellnessCheckins) ? d.wellnessCheckins : [],
          navigatorCheckIns: Array.isArray(d.navigatorCheckIns) ? d.navigatorCheckIns : [],
          communityResources: Array.isArray(d.communityResources) ? d.communityResources : [],
          resourceDirectory: Array.isArray(d.resourceDirectory) ? d.resourceDirectory : [],
          fileFolders: Array.isArray(d.fileFolders) ? d.fileFolders : [],
          fileUploads: Array.isArray(d.fileUploads) ? d.fileUploads : [],
          sharedLinks: Array.isArray(d.sharedLinks) ? d.sharedLinks : [],
          storageUsage: Array.isArray(d.storageUsage) ? d.storageUsage : [],
        });
        setPageError(null);
      })
      .catch(() => setPageError('Could not load your courses right now.'));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Deep-link support (?course=<id>) — other surfaces (the employee
  // Training face, §6.5) link straight at one course; when the payload
  // arrives, open the named course if it is among the learner's
  // enrollments or the published catalog.
  useEffect(() => {
    if (!data || openCourseId) return;
    const wanted = new URLSearchParams(window.location.search).get('course');
    if (!wanted) return;
    const enrolled = data.enrollments.find((e) => e.course.id === wanted);
    if (enrolled) setOpenCourseId(enrolled.course.id);
  }, [data, openCourseId]);

  // Enroll — POST writes a real lms.enrollments row server-side; on success
  // the payload is refetched, so the course moves up into My Courses with
  // its classes and a 0% progress state.
  const enroll = async (course: CatalogCourse) => {
    setEnrollingId(course.id);
    setEnrollError(null);
    try {
      const res = await fetch('/api/customer/learn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ courseId: course.id }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEnrollError({
          courseId: course.id,
          message: d?.message || d?.error || 'Could not enroll — please try again.',
        });
        return;
      }
      setOpenCourseId(course.id);
      load();
    } catch {
      setEnrollError({ courseId: course.id, message: 'Network problem — please try again.' });
    } finally {
      setEnrollingId(null);
    }
  };

  // ---------------------------------------------------------------------------
  // 401 — session expired mid-visit (the layout gate normally handles this)
  // ---------------------------------------------------------------------------
  if (unauthorized) {
    return (
      <div className="mx-auto w-full max-w-2xl p-6 md:p-8">
        <div className="rounded-xl border bg-card p-8 text-center shadow-sm">
          <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-muted">
            <GraduationCap className="size-7 text-primary" />
          </div>
          <h1 className="mt-4 text-[24px] font-semibold text-foreground">
            Sign in to open your classroom
          </h1>
          <p className="mt-1.5 text-[13.5px] leading-relaxed text-muted-foreground">
            Your session has expired. Sign in again to see your courses and
            progress.
          </p>
          <Button
            asChild
            className="mt-5 h-10 rounded-lg px-5 text-[12px] font-bold uppercase tracking-[0.12em]"
          >
            <Link href="/access-customer">Sign in</Link>
          </Button>
        </div>
      </div>
    );
  }

  const enrollments = data?.enrollments ?? [];
  const catalog = data?.catalog ?? [];

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6 p-6 md:p-8">
      {/* Page header */}
      <div>
        <p className="text-[10.5px] font-bold uppercase tracking-[0.22em] text-primary">
          Learning Center
        </p>
        <h1 className="mt-1.5 text-[28px] font-semibold leading-tight text-foreground">
          My Learning
        </h1>
        <p className="mt-1 text-[13.5px] text-muted-foreground">
          {data?.learnerName ? `Welcome back, ${data.learnerName}. ` : ''}
          Your classroom lives on this account — your courses, curriculum, and
          progress, no separate sign-in.
        </p>
      </div>

      {/* Classroom sections — the pages behind the canvas components
          (§6.16 dock): each destination is a real page on real data. */}
      <nav aria-label="Learning Center sections" className="flex flex-wrap gap-1.5">
        {LEARN_SECTIONS.filter((s) => s.key !== 'home').map((s) => {
          const Icon = s.icon;
          return (
            <Link
              key={s.key}
              href={s.href}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-[12px] font-semibold text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
            >
              <Icon className="size-3.5" aria-hidden="true" />
              {s.label}
            </Link>
          );
        })}
      </nav>

      {loading ? (
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-44 rounded-xl" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Skeleton className="h-36 rounded-xl" />
            <Skeleton className="h-36 rounded-xl" />
          </div>
        </div>
      ) : pageError ? (
        <div className="rounded-xl border bg-card p-6 text-center shadow-sm">
          <AlertTriangle className="mx-auto size-7 text-warning" />
          <p className="mt-3 text-[14px] font-medium text-foreground">{pageError}</p>
          <Button
            variant="outline"
            onClick={() => {
              setPageError(null);
              load();
            }}
            className="mt-4 h-10 rounded-lg text-[12px] font-semibold"
          >
            Try again
          </Button>
        </div>
      ) : (
        <>
          {/* ---------------------- Learner profile ---------------------- */}
          <LearnerProfilePortalPanel profile={data?.profile ?? null} />

          {/* --------------- Study space (Cluster 3 portal) --------------- */}
          <StudySpacePortalPanel streaks={data?.streaks ?? []} />

          {/* ------------------------- My courses ------------------------- */}
          <section aria-label="My courses" className="space-y-4">
            <h2 className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
              <GraduationCap className="size-4.5 text-primary" aria-hidden="true" />
              My courses
              {enrollments.length > 0 && (
                <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                  {enrollments.length}
                </span>
              )}
            </h2>

            {enrollments.length === 0 ? (
              <div className="rounded-xl border bg-card p-8 text-center shadow-sm">
                <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-muted">
                  <BookOpen className="size-7 text-primary" />
                </div>
                <h3 className="mt-4 text-[18px] font-semibold text-foreground">
                  You&apos;re not enrolled in a course yet
                </h3>
                <p className="mx-auto mt-1.5 max-w-md text-[13.5px] leading-relaxed text-muted-foreground">
                  Browse the published programs below — you can enroll right
                  here in any program whose curriculum is published, and your
                  course, its modules, and your progress will appear in this
                  space.
                </p>
                <p className="mt-4 text-[12.5px] text-muted-foreground">
                  <Link
                    href="/customer/help"
                    className="inline-flex items-center gap-1.5 font-semibold text-primary underline-offset-2 hover:underline"
                  >
                    <LifeBuoy className="size-3.5" />
                    Questions about a program? Ask support
                  </Link>
                </p>
              </div>
            ) : (
              enrollments.map((e) => {
                const chip = statusChip(e.status);
                const pct = Math.max(0, Math.min(100, Math.round(e.progressPercentage)));
                const open = openCourseId === e.course.id;
                const enrolled = prettyDate(e.enrolledAt);
                const lastActive = prettyDate(e.lastActivityAt);
                return (
                  <article
                    key={e.id}
                    className="overflow-hidden rounded-xl border bg-card shadow-sm"
                  >
                    <div className="p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="text-[17px] font-semibold leading-snug text-foreground">
                            {e.course.title}
                          </h3>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {e.course.code && (
                              <span className="rounded-full bg-muted px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                                {e.course.code}
                              </span>
                            )}
                            <span className="rounded-full bg-muted px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                              {typeLabel(e.course.courseType)}
                            </span>
                            {e.course.difficultyLevel && (
                              <span className="rounded-full bg-muted px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                                {e.course.difficultyLevel}
                              </span>
                            )}
                            <span
                              className={cn(
                                'rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide',
                                chip.className,
                              )}
                            >
                              {chip.label}
                            </span>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-[20px] font-semibold tabular-nums text-foreground">
                            {pct}%
                          </p>
                          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                            complete
                          </p>
                        </div>
                      </div>

                      {/* Progress — teal on gray, the portal treatment */}
                      <div
                        className="mt-4 h-2 overflow-hidden rounded-full bg-muted"
                        role="progressbar"
                        aria-valuenow={pct}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`${e.course.title} progress`}
                      >
                        <div
                          className="h-full rounded-full bg-primary transition-[width]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>

                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted-foreground">
                        {e.lessonsTotal > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <CheckCircle2 className="size-3.5 text-primary" />
                            {e.lessonsCompleted} of {e.lessonsTotal} lessons done
                          </span>
                        )}
                        {enrolled && (
                          <span className="inline-flex items-center gap-1">
                            <CalendarDays className="size-3.5" />
                            Enrolled {enrolled}
                          </span>
                        )}
                        {lastActive && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="size-3.5" />
                            Last activity {lastActive}
                          </span>
                        )}
                        {e.course.totalEstimatedHours != null && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="size-3.5" />
                            {e.course.totalEstimatedHours} hours
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setOpenCourseId(open ? null : e.course.id)}
                        aria-expanded={open}
                        className="mt-4 inline-flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-[0.08em] text-primary transition-colors hover:text-foreground"
                      >
                        <Layers className="size-3.5" />
                        {open ? 'Hide curriculum' : 'View curriculum'}
                        <ChevronDown
                          className={cn('size-3.5 transition-transform', open && 'rotate-180')}
                        />
                      </button>
                    </div>

                    {open && (
                      <div className="border-t bg-muted/40 px-5 py-4">
                        {e.modules.length > 0 ? (
                          <ol className="space-y-2.5">
                            {e.modules.map((m, i) => (
                              <li
                                key={m.id}
                                className="flex items-baseline justify-between gap-3 rounded-lg border bg-card px-3.5 py-2.5"
                              >
                                <span className="flex min-w-0 items-baseline gap-2.5">
                                  <span className="shrink-0 text-[11px] font-bold tabular-nums text-muted-foreground">
                                    {String(i + 1).padStart(2, '0')}
                                  </span>
                                  <span className="min-w-0">
                                    <span className="block truncate text-[13px] font-semibold text-foreground">
                                      {m.title}
                                    </span>
                                    <span className="mt-0.5 block text-[11.5px] text-muted-foreground">
                                      {m.lessonsCount > 0
                                        ? `${m.lessonsCount} ${m.lessonsCount === 1 ? 'lesson' : 'lessons'}`
                                        : 'Lessons coming'}
                                      {m.estimatedMinutes != null &&
                                        ` · ${m.estimatedMinutes} min`}
                                      {m.isRequired && ' · Required'}
                                    </span>
                                  </span>
                                </span>
                                {m.progress ? (
                                  <span className="shrink-0 text-[11px] font-semibold tabular-nums text-primary">
                                    {Math.round(m.progress.progressPercentage)}%
                                  </span>
                                ) : (
                                  <span className="shrink-0 text-[11px] font-medium text-muted-foreground">
                                    Not started
                                  </span>
                                )}
                              </li>
                            ))}
                          </ol>
                        ) : (
                          <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                            This course&apos;s curriculum is being prepared —
                            its modules will appear here as the school
                            publishes them.
                          </p>
                        )}
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </section>

          {/* ------- Notebook, library, community (Cluster 3 portal) ------- */}
          <NotebookPortalPanel />

          <LibraryPortalPanel readingProgress={data?.readingProgress ?? []} />

          <CommunityPortalPanel />

          {/* ------- Quizzes, assignments, reviews (Cluster 4 portal) ------- */}
          <QuizzesPortalPanel />

          <AssignmentsPortalPanel />

          <ReviewsPortalPanel />

          {/* ------- Achievements: badges, points, leaderboards (Cluster 5 portal) ------- */}
          <AchievementsPortalPanel />

          {/* ------- AI tutor: the live tutor chat, then its records (Cluster 6 portal) ------- */}
          <AiTutorChatPanel />

          <AiTutorPortalPanel />

          {/* ------- Messages & announcements (Cluster 7 portal) ------- */}
          <MessagesPortalPanel
            announcements={data?.announcements ?? []}
            inAppMessages={data?.inAppMessages ?? []}
            conversations={data?.conversations ?? []}
          />

          {/* ------- Notifications & reminders (Cluster 7 portal) ------- */}
          <NotificationsPortalPanel
            notificationCenter={data?.notificationCenter ?? []}
            userNotifications={data?.userNotifications ?? []}
            notificationPreferences={data?.notificationPreferences ?? []}
            learnerReminders={data?.learnerReminders ?? []}
          />

          {/* ------- Support & resources (Cluster 7 portal) ------- */}
          <SupportResourcesPortalPanel
            wellnessCheckins={data?.wellnessCheckins ?? []}
            navigatorCheckIns={data?.navigatorCheckIns ?? []}
            communityResources={data?.communityResources ?? []}
            resourceDirectory={data?.resourceDirectory ?? []}
          />

          {/* ------- My files & workspace (Cluster 10 portal) ------- */}
          <FilesPortalPanel
            fileFolders={data?.fileFolders ?? []}
            fileUploads={data?.fileUploads ?? []}
            sharedLinks={data?.sharedLinks ?? []}
            storageUsage={data?.storageUsage ?? []}
          />

          {/* ------------------------- Catalog ------------------------- */}
          <section aria-label="Course catalog" className="space-y-4">
            <div>
              <h2 className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
                <BookOpen className="size-4.5 text-primary" aria-hidden="true" />
                Course catalog
                {catalog.length > 0 && (
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">
                    {catalog.length} published
                  </span>
                )}
              </h2>
              <p className="mt-1 text-[12.5px] text-muted-foreground">
                Published programs from the school. Enroll right here — your
                customer account is your learner account, so there&apos;s no
                second sign-in to create. A program whose curriculum is still
                being prepared says so on its card.
              </p>
            </div>

            {catalog.length === 0 ? (
              <div className="rounded-xl border bg-card p-6 shadow-sm">
                <p className="text-[13px] leading-relaxed text-muted-foreground">
                  No courses are published yet. When the school publishes a
                  program, it will appear here.
                </p>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {catalog.map((c) => (
                  <article
                    key={c.id}
                    className="flex flex-col rounded-xl border bg-card p-5 shadow-sm transition-shadow hover:shadow-md"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-[15.5px] font-semibold leading-snug text-foreground">
                        {c.title}
                      </h3>
                      {c.enrolled && (
                        <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-primary">
                          Enrolled
                        </span>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {c.code && (
                        <span className="rounded-full bg-muted px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                          {c.code}
                        </span>
                      )}
                      <span className="rounded-full bg-muted px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {typeLabel(c.courseType)}
                      </span>
                      {c.difficultyLevel && (
                        <span className="rounded-full bg-muted px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                          {c.difficultyLevel}
                        </span>
                      )}
                      {c.totalEstimatedHours != null && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">
                          <Clock className="size-3" />
                          {c.totalEstimatedHours} hrs
                        </span>
                      )}
                    </div>
                    {c.description && (
                      <p className="mt-3 line-clamp-3 text-[13px] leading-relaxed text-muted-foreground">
                        {c.description}
                      </p>
                    )}
                    <div className="mt-auto pt-4">
                      {c.enrolled ? (
                        <p className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-primary">
                          <CheckCircle2 className="size-4" />
                          In your courses above
                        </p>
                      ) : c.enrollable ? (
                        <>
                          <Button
                            onClick={() => enroll(c)}
                            disabled={enrollingId === c.id}
                            className="h-9 rounded-lg px-4 text-[12px] font-bold uppercase tracking-[0.08em]"
                          >
                            {enrollingId === c.id ? 'Enrolling…' : 'Enroll now'}
                          </Button>
                          {enrollError?.courseId === c.id && (
                            <p className="mt-2 text-[11.5px] font-medium text-destructive" role="alert">
                              {enrollError.message}
                            </p>
                          )}
                        </>
                      ) : (
                        <p className="inline-flex items-center gap-1.5 text-[12px] leading-relaxed text-muted-foreground">
                          <Clock className="size-3.5 shrink-0" />
                          Curriculum in preparation — enrollment opens when
                          the school publishes it.
                        </p>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
