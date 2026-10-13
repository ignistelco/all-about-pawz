// ============================================================================
// Admin LMS (Learning Center) types.
// Source schema: lms.* (separate Postgres schema, NOT exposed via PostgREST
// until the schema is added to "Exposed schemas" + grants are applied).
// Agent B builds /api/admin/lms/* routes. These types define the contract.
// Reference: feature tree Section "LMS" (Identity, Curriculum, Delivery,
//   AI Teaching, Progress, Assessment, Skills) in FULL_FEATURE_TREE.txt.
// ============================================================================

export type CourseStatus = "draft" | "published" | "archived";
export type LessonType = "video" | "article" | "quiz" | "assignment" | "live";
export type EnrollmentStatus =
  | "enrolled"
  | "in_progress"
  | "completed"
  | "dropped";

export interface Pathway {
  id: string;
  name: string;
  description: string | null;
  courseCount: number;
  enrollmentCount: number;
  isPublished: boolean;
  createdAt: string | null;
}

export interface Course {
  id: string;
  pathwayId: string | null;
  title: string;
  slug: string;
  description: string | null;
  thumbnailUrl: string | null;
  status: CourseStatus;
  lessonCount: number;
  enrollmentCount: number;
  estimatedMinutes: number | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface Lesson {
  id: string;
  courseId: string;
  title: string;
  slug: string;
  lessonType: LessonType;
  contentUrl: string | null;
  bodyMarkdown: string | null;
  sortOrder: number;
  durationMinutes: number | null;
  isPublished: boolean;
  createdAt: string | null;
}

export interface Enrollment {
  id: string;
  courseId: string;
  courseTitle: string | null;
  studentId: string;
  studentName: string | null;
  status: EnrollmentStatus;
  progressPercent: number;
  completedLessons: number;
  totalLessons: number;
  enrolledAt: string | null;
  completedAt: string | null;
}

export interface CreateCourseInput {
  title: string;
  description?: string | null;
  pathwayId?: string | null;
}

export interface CreateLessonInput {
  courseId: string;
  title: string;
  lessonType: LessonType;
  bodyMarkdown?: string | null;
  contentUrl?: string | null;
  sortOrder?: number;
}

export interface PathwayListResponse {
  pathways: Pathway[];
  total: number;
}

export interface CourseListResponse {
  courses: Course[];
  total: number;
}

export interface LessonListResponse {
  lessons: Lesson[];
  total: number;
}

export interface EnrollmentListResponse {
  enrollments: Enrollment[];
  total: number;
}
