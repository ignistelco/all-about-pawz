import { NextResponse } from "next/server";
import { pgQueryStrict } from "@/lib/pg";
import { byCurriculumOrder } from "@/lib/lms/pinned";
import { sessionForSiteFlow } from "@/lib/portal-session-scope";

// ============================================================================
// /api/customer/learn — the classroom canvas's data route (the canvas is
// mounted in the customer portal at /customer/learn).
//
// The Learning Center lives in its OWN schema (`lms`) — PostgREST only
// exposes `public`, so this route reads it with schema-qualified SQL via the
// pg pool (the same reason src/lib/pg exists). Identity is the auth user:
// lms.enrollments.learner_user_id / lms.learner_profiles.user_id ARE the
// signed-in person's auth id (the learner account is the person's own
// account — no separate Learning sign-in).
//
// Session scope is DOOR-FREE (sessionForSiteFlow), deliberately NOT the
// customer portal's door: the canvas serves multiple audiences — a
// customer electing a course and an employee on mandated training open the
// same surface (Sunny, 2026-10-14) — so admission here is "any signed-in
// identity the app recognizes", and every read below stays keyed to that
// identity's own auth id. A staffer launched here from the employee
// portal's Training & Resources door (§6.5) reads their own enrollments
// through these same statements; nobody reads anyone else's rows, and an
// anonymous caller is refused exactly as before.
//
// Returns, all from real rows:
//   learnerName  — lms.learner_profiles.preferred_name, when a profile exists
//   profile      — the person's full lms.learner_profiles row (the portal
//                  learner-profile panel renders it), or null when none
//   enrollments  — the person's enrollments joined to their courses, with
//                  per-course modules and the person's module/lesson progress
//   catalog      — every PUBLISHED course (lms.courses.is_published), with an
//                  `enrolled` flag for the ones already on the person's list
//                  and an `enrollable` flag (see POST)
//
// POST { courseId } is the enroll write path — the publish bridge's other
// half. A course lands in the portal when the admin side publishes it
// (is_published) WITH its classes (published modules), and a customer can
// enroll when the course also has a PUBLISHED curriculum version
// (lms.course_versions.status = 'published') — the enrollment pins that
// version, exactly as lms.enrollments requires (course_version_id NOT NULL).
// A published course with no published version is a catalog listing only:
// enroll answers an honest 422 instead of writing a hollow enrollment.
//
// Honest by construction: a person with no enrollments gets an empty list
// (the page shows the catalog + a not-enrolled state), never sample data.
// ============================================================================

function noStore(body: Record<string, unknown>, status = 200): NextResponse {
  const res = NextResponse.json(body, { status });
  res.headers.set("Cache-Control", "no-store, max-age=0");
  return res;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const iso = (v: unknown): string | null =>
  v == null ? null : v instanceof Date ? v.toISOString() : String(v);

export async function GET() {
  try {
    const { user } = await sessionForSiteFlow();
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);

    const userId = user.authUserId;

    const [profileRows, enrollmentRows, moduleProgressRows, lessonCounts, catalogRows, streakRows, readingRows] =
      await Promise.all([
        pgQueryStrict<Record<string, any>>(
          `SELECT preferred_name, pronouns, bio, avatar_url, timezone,
                  language_preference, education_level, employment_status,
                  career_goals, marketing_opt_in, updated_at
             FROM lms.learner_profiles
            WHERE user_id = $1 ORDER BY created_at ASC LIMIT 1`,
          [userId],
        ),
        pgQueryStrict<Record<string, any>>(
          `SELECT e.id, e.status, e.delivery_mode, e.enrolled_at, e.completed_at,
                  e.last_activity_at, e.progress_percentage, e.course_version_id,
                  c.id AS course_id, c.title AS course_title, c.code AS course_code,
                  c.slug AS course_slug, c.description AS course_description,
                  c.course_type, c.difficulty_level, c.total_estimated_hours,
                  c.cover_image_url, c.category
             FROM lms.enrollments e
             JOIN lms.courses c ON c.id = e.course_id
            WHERE e.learner_user_id = $1
            ORDER BY CASE WHEN e.status = 'active' THEN 0 ELSE 1 END,
                     e.enrolled_at DESC`,
          [userId],
        ),
        pgQueryStrict<Record<string, any>>(
          `SELECT enrollment_id, module_id, status, progress_percentage,
                  lessons_completed, lessons_total
             FROM lms.module_progress WHERE learner_user_id = $1`,
          [userId],
        ),
        pgQueryStrict<{ enrollment_id: string; completed: number; total: number }>(
          `SELECT enrollment_id,
                  count(*) FILTER (WHERE status = 'completed')::int AS completed,
                  count(*)::int AS total
             FROM lms.lesson_progress WHERE learner_user_id = $1
            GROUP BY enrollment_id`,
          [userId],
        ),
        pgQueryStrict<Record<string, any>>(
          `SELECT id, title, code, slug, description, course_type, difficulty_level,
                  total_estimated_hours, cover_image_url, category,
                  state_board_approved,
                  EXISTS (SELECT 1 FROM lms.course_versions v
                           WHERE v.course_id = lms.courses.id
                             AND v.status = 'published') AS enrollable
             FROM lms.courses WHERE is_published
            ORDER BY sort_order, title`,
        ),
        pgQueryStrict<Record<string, any>>(
          `SELECT enrollment_id, current_streak_days, longest_streak_days,
                  last_active_date, streak_type
             FROM lms.streak_tracking WHERE learner_user_id = $1
            ORDER BY updated_at DESC`,
          [userId],
        ),
        pgQueryStrict<Record<string, any>>(
          `SELECT id, content_item_id, course_id, lesson_id, resource_id,
                  reading_status, progress_percentage, current_page, total_pages,
                  current_section, time_spent_seconds, last_read_at, completed_at
             FROM lms.reading_progress WHERE user_id = $1
            ORDER BY last_read_at DESC NULLS LAST, updated_at DESC
            LIMIT 25`,
          [userId],
        ),
      ]);

    // Modules for the enrolled courses (published only, in curriculum order),
    // each with its real lesson count.
    const courseIds = [...new Set(enrollmentRows.map((r) => String(r.course_id)))];
    const moduleRows = courseIds.length
      ? await pgQueryStrict<Record<string, any>>(
          `SELECT m.id, m.course_id, m.title, m.slug, m.sort_order, m.is_required,
                  m.estimated_minutes,
                  (SELECT count(*)::int FROM lms.lessons l
                    WHERE l.module_id = m.id AND l.is_published) AS lessons_count
             FROM lms.modules m
            WHERE m.is_published AND m.course_id = ANY($1::uuid[])
            ORDER BY m.sort_order, m.title`,
          [courseIds],
        )
      : [];

    const progressByKey = new Map<string, Record<string, any>>();
    for (const p of moduleProgressRows) {
      progressByKey.set(`${p.enrollment_id}:${p.module_id}`, p);
    }
    const lessonsByEnrollment = new Map<string, { completed: number; total: number }>();
    for (const l of lessonCounts) {
      lessonsByEnrollment.set(String(l.enrollment_id), l);
    }
    const modulesByCourse = new Map<string, Record<string, any>[]>();
    for (const m of moduleRows) {
      const list = modulesByCourse.get(String(m.course_id)) ?? [];
      list.push(m);
      modulesByCourse.set(String(m.course_id), list);
    }

    // Pinned-version serving (lib/lms/pinned): an enrollment's module
    // list comes from the version it pins — its modules and lesson
    // counts are the snapshot's, not the live tables a republish may
    // have rewritten. Snapshot rows carry draft-time is_published
    // flags, so lesson counts count every snapshot lesson in the
    // module (the snapshot IS the published curriculum).
    const pinnedModulesByCourse = new Map<string, Record<string, any>[]>();
    const pinnedVersionIds = [
      ...new Set(
        enrollmentRows
          .map((r) => r.course_version_id)
          .filter(Boolean)
          .map(String),
      ),
    ];
    if (pinnedVersionIds.length) {
      const versionRows = await pgQueryStrict<{
        id: string;
        content_snapshot: any;
      }>(
        `SELECT id::text AS id, content_snapshot
           FROM lms.course_versions
          WHERE id = ANY($1::uuid[])`,
        [pinnedVersionIds],
      );
      const snapByVersion = new Map(
        versionRows.map((v) => [String(v.id), v.content_snapshot]),
      );
      for (const e of enrollmentRows) {
        const snap = e.course_version_id
          ? snapByVersion.get(String(e.course_version_id))
          : null;
        if (!snap || typeof snap !== "object") continue;
        const mods: Record<string, any>[] = Array.isArray(snap.modules)
          ? snap.modules
          : [];
        const lessons: Record<string, any>[] = Array.isArray(snap.lessons)
          ? snap.lessons
          : [];
        pinnedModulesByCourse.set(
          String(e.course_id),
          byCurriculumOrder(mods).map((m) => ({
            ...m,
            lessons_count: lessons.filter(
              (l) => String(l.module_id) === String(m.id),
            ).length,
          })),
        );
      }
    }

    const enrollments = enrollmentRows.map((e) => {
      const lessonCount = lessonsByEnrollment.get(String(e.id));
      return {
        id: String(e.id),
        status: String(e.status || ""),
        deliveryMode: String(e.delivery_mode || ""),
        enrolledAt: iso(e.enrolled_at),
        completedAt: iso(e.completed_at),
        lastActivityAt: iso(e.last_activity_at),
        progressPercentage: num(e.progress_percentage),
        lessonsCompleted: lessonCount ? num(lessonCount.completed) : 0,
        lessonsTotal: lessonCount ? num(lessonCount.total) : 0,
        course: {
          id: String(e.course_id),
          title: String(e.course_title || ""),
          code: e.course_code ? String(e.course_code) : null,
          slug: String(e.course_slug || ""),
          description: e.course_description ? String(e.course_description) : null,
          courseType: String(e.course_type || ""),
          difficultyLevel: String(e.difficulty_level || ""),
          totalEstimatedHours:
            e.total_estimated_hours == null ? null : num(e.total_estimated_hours),
          coverImageUrl: e.cover_image_url ? String(e.cover_image_url) : null,
          category: e.category ? String(e.category) : null,
        },
        modules: (
          pinnedModulesByCourse.get(String(e.course_id)) ??
          modulesByCourse.get(String(e.course_id)) ??
          []
        ).map((m) => {
          const p = progressByKey.get(`${e.id}:${m.id}`);
          return {
            id: String(m.id),
            title: String(m.title || ""),
            slug: String(m.slug || ""),
            sortOrder: num(m.sort_order),
            isRequired: Boolean(m.is_required),
            estimatedMinutes:
              m.estimated_minutes == null ? null : num(m.estimated_minutes),
            lessonsCount: num(m.lessons_count),
            progress: p
              ? {
                  status: String(p.status || ""),
                  progressPercentage: num(p.progress_percentage),
                  lessonsCompleted: num(p.lessons_completed),
                  lessonsTotal: num(p.lessons_total),
                }
              : null,
          };
        }),
      };
    });

    const enrolledCourseIds = new Set(courseIds);
    // Authorship accreditation on the portal catalog: the same
    // instructor → profile join as the public catalog (lib/lms/authors).
    // Imported lazily so the catalog shape stays the only change here.
    const { getAuthorsByCourseIds } = await import("@/lib/lms/authors");
    const catalogAuthors = await getAuthorsByCourseIds(
      catalogRows.map((c) => String(c.id)),
    ).catch(() => ({} as Record<string, unknown[]>));
    const catalog = catalogRows.map((c) => ({
      id: String(c.id),
      title: String(c.title || ""),
      code: c.code ? String(c.code) : null,
      slug: String(c.slug || ""),
      description: c.description ? String(c.description) : null,
      courseType: String(c.course_type || ""),
      difficultyLevel: String(c.difficulty_level || ""),
      totalEstimatedHours:
        c.total_estimated_hours == null ? null : num(c.total_estimated_hours),
      coverImageUrl: c.cover_image_url ? String(c.cover_image_url) : null,
      category: c.category ? String(c.category) : null,
      stateBoardApproved: c.state_board_approved == null ? null : Boolean(c.state_board_approved),
      authors: (catalogAuthors[String(c.id)] as unknown[]) ?? [],
      enrolled: enrolledCourseIds.has(String(c.id)),
      enrollable: Boolean(c.enrollable),
    }));

    const profileRow = profileRows[0] ?? null;

    // Cluster 3 portal homes: the learner's own streak rows
    // (lms.streak_tracking) and reading progress (lms.reading_progress),
    // read live for the signed-in learner; empty means none recorded yet.
    const streaks = streakRows.map((r) => ({
      enrollmentId: r.enrollment_id ? String(r.enrollment_id) : null,
      currentStreakDays: num(r.current_streak_days),
      longestStreakDays: num(r.longest_streak_days),
      lastActiveDate: iso(r.last_active_date),
      streakType: r.streak_type ? String(r.streak_type) : null,
    }));
    const readingProgress = readingRows.map((r) => ({
      id: String(r.id),
      contentItemId: r.content_item_id ? String(r.content_item_id) : null,
      courseId: r.course_id ? String(r.course_id) : null,
      lessonId: r.lesson_id ? String(r.lesson_id) : null,
      resourceId: r.resource_id ? String(r.resource_id) : null,
      readingStatus: r.reading_status ? String(r.reading_status) : null,
      progressPercentage:
        r.progress_percentage == null ? null : num(r.progress_percentage),
      currentPage: r.current_page == null ? null : num(r.current_page),
      totalPages: r.total_pages == null ? null : num(r.total_pages),
      currentSection: r.current_section ? String(r.current_section) : null,
      timeSpentSeconds:
        r.time_spent_seconds == null ? null : num(r.time_spent_seconds),
      lastReadAt: iso(r.last_read_at),
      completedAt: iso(r.completed_at),
    }));

    // Cluster 7 portal homes: announcements published for the learner's
    // courses (or school-wide), their direct in-app messages, conversation
    // threads they participate in, notification center + notification log,
    // notification preferences, learner reminders, wellness + navigator
    // check-ins, and the active resource directories — all read live,
    // learner-scoped to the signed-in user.
    const boolOrNull = (v: any) =>
      v === null || v === undefined ? null : Boolean(v);
    const [
      announcementRows,
      inAppMessageRows,
      conversationRows,
      notifCenterRows,
      userNotifRows,
      notifPrefRows,
      reminderRows,
      wellnessRows,
      navigatorCheckInRows,
      communityResourceRows,
      resourceDirectoryRows,
    ] = await Promise.all([
      pgQueryStrict<Record<string, any>>(
        `SELECT id, title, audience_scope, published_at, body
           FROM lms.announcements
          WHERE is_published
            AND (course_id IS NULL OR course_id = ANY($1::uuid[]))
          ORDER BY published_at DESC NULLS LAST, created_at DESC
          LIMIT 10`,
        [courseIds],
      ),
      pgQueryStrict<Record<string, any>>(
        `SELECT id, sender_type, message_body, is_read, created_at
           FROM lms.in_app_messages
          WHERE recipient_id = $1
          ORDER BY created_at DESC
          LIMIT 25`,
        [userId],
      ),
      pgQueryStrict<Record<string, any>>(
        `SELECT c.id, c.title, c.conversation_type, c.last_message_at
           FROM lms.conversations c
           JOIN lms.conversation_participants p
             ON p.conversation_id = c.id AND p.user_id = $1 AND p.left_at IS NULL
          WHERE NOT c.is_archived
          ORDER BY c.last_message_at DESC NULLS LAST
          LIMIT 25`,
        [userId],
      ),
      pgQueryStrict<Record<string, any>>(
        `SELECT id, title, notification_type, category, priority, is_read, created_at
           FROM lms.notification_center
          WHERE user_id = $1
          ORDER BY created_at DESC
          LIMIT 25`,
        [userId],
      ),
      pgQueryStrict<Record<string, any>>(
        `SELECT id, title, notification_type, priority, is_read, created_at
           FROM lms.user_notifications
          WHERE user_id = $1
          ORDER BY created_at DESC
          LIMIT 25`,
        [userId],
      ),
      pgQueryStrict<Record<string, any>>(
        `SELECT id, category, preferred_channel, enabled
           FROM lms.notification_preferences
          WHERE user_id = $1
          ORDER BY category`,
        [userId],
      ),
      pgQueryStrict<Record<string, any>>(
        `SELECT id, reminder_type, scheduled_for, delivered
           FROM lms.learner_reminders
          WHERE user_id = $1
          ORDER BY scheduled_for DESC
          LIMIT 25`,
        [userId],
      ),
      pgQueryStrict<Record<string, any>>(
        `SELECT id, check_in_date, mood_rating, stress_level, sleep_quality, follow_up_status
           FROM lms.learner_wellness_checkins
          WHERE learner_user_id = $1
          ORDER BY check_in_date DESC
          LIMIT 10`,
        [userId],
      ),
      pgQueryStrict<Record<string, any>>(
        `SELECT id, check_in_date, check_in_type, topics_discussed, mood_assessment
           FROM lms.navigator_check_ins
          WHERE learner_user_id = $1
          ORDER BY check_in_date DESC
          LIMIT 10`,
        [userId],
      ),
      pgQueryStrict<Record<string, any>>(
        `SELECT id, resource_name, resource_type, organization_name, service_area
           FROM lms.community_resources
          WHERE is_active
          ORDER BY resource_name
          LIMIT 25`,
      ),
      pgQueryStrict<Record<string, any>>(
        `SELECT id, resource_name, resource_type, provider_organization,
                contact_phone, contact_email, city, state
           FROM lms.resource_directory
          WHERE is_active
          ORDER BY resource_name
          LIMIT 25`,
      ),
    ]);

    const announcements = announcementRows.map((r) => ({
      id: String(r.id),
      title: String(r.title || ""),
      audienceScope: r.audience_scope ? String(r.audience_scope) : null,
      publishedAt: iso(r.published_at),
      body: r.body ? String(r.body) : null,
    }));
    const inAppMessages = inAppMessageRows.map((r) => ({
      id: String(r.id),
      senderType: r.sender_type ? String(r.sender_type) : null,
      messageBody: r.message_body ? String(r.message_body) : null,
      isRead: boolOrNull(r.is_read),
      createdAt: iso(r.created_at),
    }));
    const conversations = conversationRows.map((r) => ({
      id: String(r.id),
      title: r.title ? String(r.title) : null,
      conversationType: r.conversation_type ? String(r.conversation_type) : null,
      lastMessageAt: iso(r.last_message_at),
    }));
    const notificationCenter = notifCenterRows.map((r) => ({
      id: String(r.id),
      title: r.title ? String(r.title) : null,
      notificationType: r.notification_type ? String(r.notification_type) : null,
      category: r.category ? String(r.category) : null,
      priority: r.priority ? String(r.priority) : null,
      isRead: boolOrNull(r.is_read),
      createdAt: iso(r.created_at),
    }));
    const userNotifications = userNotifRows.map((r) => ({
      id: String(r.id),
      title: r.title ? String(r.title) : null,
      notificationType: r.notification_type ? String(r.notification_type) : null,
      priority: r.priority ? String(r.priority) : null,
      isRead: boolOrNull(r.is_read),
      createdAt: iso(r.created_at),
    }));
    const notificationPreferences = notifPrefRows.map((r) => ({
      id: String(r.id),
      category: r.category ? String(r.category) : null,
      preferredChannel: r.preferred_channel ? String(r.preferred_channel) : null,
      enabled: boolOrNull(r.enabled),
    }));
    const learnerReminders = reminderRows.map((r) => ({
      id: String(r.id),
      reminderType: r.reminder_type ? String(r.reminder_type) : null,
      scheduledFor: iso(r.scheduled_for),
      delivered: boolOrNull(r.delivered),
    }));
    const wellnessCheckins = wellnessRows.map((r) => ({
      id: String(r.id),
      checkInDate: iso(r.check_in_date),
      moodRating: r.mood_rating == null ? null : num(r.mood_rating),
      stressLevel: r.stress_level ? String(r.stress_level) : null,
      sleepQuality: r.sleep_quality ? String(r.sleep_quality) : null,
      followUpStatus: r.follow_up_status ? String(r.follow_up_status) : null,
    }));
    const navigatorCheckIns = navigatorCheckInRows.map((r) => ({
      id: String(r.id),
      checkInDate: iso(r.check_in_date),
      checkInType: r.check_in_type ? String(r.check_in_type) : null,
      topicsDiscussed: Array.isArray(r.topics_discussed)
        ? r.topics_discussed.map(String)
        : [],
      moodAssessment: r.mood_assessment ? String(r.mood_assessment) : null,
    }));
    const communityResources = communityResourceRows.map((r) => ({
      id: String(r.id),
      resourceName: r.resource_name ? String(r.resource_name) : null,
      resourceType: r.resource_type ? String(r.resource_type) : null,
      organizationName: r.organization_name ? String(r.organization_name) : null,
      serviceArea: r.service_area ? String(r.service_area) : null,
    }));
    // Cluster 10 portal homes: the learner's workspace — folders,
    // uploads, links they created, and their storage usage row. The
    // shared-links read never selects password_hash or the share token.
    const [
      fileFolderRows,
      fileUploadRows,
      sharedLinkRows,
      storageUsageRows,
    ] = await Promise.all([
      pgQueryStrict<Record<string, any>>(
        `SELECT id, name, folder_type, course_id, file_count,
                total_size_bytes, is_shared
           FROM lms.file_folders
          WHERE user_id = $1 AND NOT is_archived
          ORDER BY sort_order, name
          LIMIT 25`,
        [userId],
      ),
      pgQueryStrict<Record<string, any>>(
        `SELECT id, file_name, file_type, file_size_bytes, upload_status,
                is_starred, download_count, created_at
           FROM lms.file_uploads
          WHERE user_id = $1
          ORDER BY created_at DESC
          LIMIT 25`,
        [userId],
      ),
      pgQueryStrict<Record<string, any>>(
        `SELECT id, resource_type, access_level, is_password_protected,
                expires_at, max_views, current_views, is_active
           FROM lms.shared_links
          WHERE created_by = $1
          ORDER BY created_at DESC
          LIMIT 25`,
        [userId],
      ),
      pgQueryStrict<Record<string, any>>(
        `SELECT id, total_files, total_size_bytes, storage_limit_bytes,
                last_calculated_at
           FROM lms.storage_usage
          WHERE user_id = $1
          LIMIT 1`,
        [userId],
      ),
    ]);

    const fileFolders = fileFolderRows.map((r) => ({
      id: String(r.id),
      name: r.name ? String(r.name) : null,
      folderType: r.folder_type ? String(r.folder_type) : null,
      courseId: r.course_id ? String(r.course_id) : null,
      fileCount: r.file_count == null ? null : num(r.file_count),
      totalSizeBytes:
        r.total_size_bytes == null ? null : num(r.total_size_bytes),
      isShared: boolOrNull(r.is_shared),
    }));
    const fileUploads = fileUploadRows.map((r) => ({
      id: String(r.id),
      fileName: r.file_name ? String(r.file_name) : null,
      fileType: r.file_type ? String(r.file_type) : null,
      fileSizeBytes: r.file_size_bytes == null ? null : num(r.file_size_bytes),
      uploadStatus: r.upload_status ? String(r.upload_status) : null,
      isStarred: boolOrNull(r.is_starred),
      downloadCount: r.download_count == null ? null : num(r.download_count),
      createdAt: iso(r.created_at),
    }));
    const sharedLinks = sharedLinkRows.map((r) => ({
      id: String(r.id),
      resourceType: r.resource_type ? String(r.resource_type) : null,
      accessLevel: r.access_level ? String(r.access_level) : null,
      isPasswordProtected: boolOrNull(r.is_password_protected),
      expiresAt: iso(r.expires_at),
      maxViews: r.max_views == null ? null : num(r.max_views),
      currentViews: r.current_views == null ? null : num(r.current_views),
      isActive: boolOrNull(r.is_active),
    }));
    const storageUsage = storageUsageRows.map((r) => ({
      id: String(r.id),
      totalFiles: r.total_files == null ? null : num(r.total_files),
      totalSizeBytes:
        r.total_size_bytes == null ? null : num(r.total_size_bytes),
      storageLimitBytes:
        r.storage_limit_bytes == null ? null : num(r.storage_limit_bytes),
      lastCalculatedAt: iso(r.last_calculated_at),
    }));

    const resourceDirectory = resourceDirectoryRows.map((r) => ({
      id: String(r.id),
      resourceName: r.resource_name ? String(r.resource_name) : null,
      resourceType: r.resource_type ? String(r.resource_type) : null,
      providerOrganization: r.provider_organization
        ? String(r.provider_organization)
        : null,
      contactPhone: r.contact_phone ? String(r.contact_phone) : null,
      contactEmail: r.contact_email ? String(r.contact_email) : null,
      city: r.city ? String(r.city) : null,
      state: r.state ? String(r.state) : null,
    }));

    return noStore({
      learnerName: profileRow?.preferred_name ?? null,
      profile: profileRow
        ? {
            preferredName: profileRow.preferred_name ?? null,
            pronouns: profileRow.pronouns ?? null,
            bio: profileRow.bio ?? null,
            avatarUrl: profileRow.avatar_url ?? null,
            timezone: profileRow.timezone ?? null,
            languagePreference: profileRow.language_preference ?? null,
            educationLevel: profileRow.education_level ?? null,
            employmentStatus: profileRow.employment_status ?? null,
            careerGoals: profileRow.career_goals ?? null,
            marketingOptIn:
              profileRow.marketing_opt_in === null || profileRow.marketing_opt_in === undefined
                ? null
                : Boolean(profileRow.marketing_opt_in),
            updatedAt: iso(profileRow.updated_at),
          }
        : null,
      enrollments,
      catalog,
      streaks,
      readingProgress,
      announcements,
      inAppMessages,
      conversations,
      notificationCenter,
      userNotifications,
      notificationPreferences,
      learnerReminders,
      wellnessCheckins,
      navigatorCheckIns,
      communityResources,
      resourceDirectory,
      fileFolders,
      fileUploads,
      sharedLinks,
      storageUsage,
    });
  } catch (err: any) {
    console.error("[GET /api/customer/learn]", err);
    return NextResponse.json(
      { error: err?.message || "Failed to load your learning" },
      { status: 500 },
    );
  }
}

// ---------------------------------------------------------------------------
// POST /api/customer/learn { courseId } — enroll the signed-in person.
//
// Writes ONE real lms.enrollments row (status 'active', progress 0) under
// the course's own tenant, pinned to the course's current published version.
// Re-enrolling in a course the person already holds (any non-dropped status)
// is idempotent: the existing enrollment comes back, no duplicate is minted.
// ---------------------------------------------------------------------------
export async function POST(req: Request) {
  try {
    const { user } = await sessionForSiteFlow();
    if (!user) return noStore({ error: "not_signed_in", code: "NO_SESSION" }, 401);

    const body = await req.json().catch(() => null);
    const courseId = String(body?.courseId || "");
    if (!courseId) {
      return noStore({ error: "course_required", message: "Choose a course to enroll in." }, 400);
    }

    const courseRows = await pgQueryStrict<Record<string, any>>(
      `SELECT id, tenant_id, title, is_published, delivery_modes
         FROM lms.courses WHERE id = $1::uuid`,
      [courseId],
    );
    const course = courseRows[0];
    if (!course || !course.is_published) {
      return noStore(
        {
          error: "course_not_published",
          message: "That course isn't published yet, so it can't be enrolled in.",
        },
        404,
      );
    }

    // The version the enrollment pins: the current published version,
    // else the highest-numbered published one.
    const versionRows = await pgQueryStrict<{ id: string }>(
      `SELECT id FROM lms.course_versions
        WHERE course_id = $1::uuid AND status = 'published'
        ORDER BY is_current DESC, version_number DESC
        LIMIT 1`,
      [courseId],
    );
    const version = versionRows[0];
    if (!version) {
      return noStore(
        {
          error: "curriculum_not_published",
          message:
            "This program is listed, but its curriculum hasn't been published yet — enrollment opens as soon as the school publishes it.",
        },
        422,
      );
    }

    const existingRows = await pgQueryStrict<{ id: string }>(
      `SELECT id FROM lms.enrollments
        WHERE learner_user_id = $1 AND course_id = $2::uuid
          AND status NOT IN ('dropped', 'withdrawn', 'cancelled')
        ORDER BY enrolled_at DESC LIMIT 1`,
      [user.authUserId, courseId],
    );
    if (existingRows[0]) {
      return noStore({ ok: true, enrollmentId: String(existingRows[0].id), alreadyEnrolled: true });
    }

    const modes = Array.isArray(course.delivery_modes) ? course.delivery_modes : [];
    const deliveryMode = modes.length ? String(modes[0]) : "self_paced";

    const inserted = await pgQueryStrict<{ id: string }>(
      `INSERT INTO lms.enrollments
         (id, tenant_id, learner_user_id, course_id, course_version_id,
          delivery_mode, status, enrolled_at, progress_percentage,
          is_minor, pinned_version_locked, metadata, created_at, updated_at)
       VALUES
         (gen_random_uuid(), $1, $2, $3::uuid, $4::uuid,
          $5, 'active', now(), 0,
          false, false, '{"source":"customer_portal"}'::jsonb, now(), now())
       RETURNING id`,
      [String(course.tenant_id), user.authUserId, courseId, String(version.id), deliveryMode],
    );

    return noStore({ ok: true, enrollmentId: String(inserted[0].id), alreadyEnrolled: false });
  } catch (err: any) {
    console.error("[POST /api/customer/learn]", err);
    return NextResponse.json(
      { error: err?.message || "Failed to enroll" },
      { status: 500 },
    );
  }
}
