// ============================================================================
// Admin LMS (Learning Center) hooks — TanStack Query wrappers for
// /api/admin/lms/*.
// NOTE: Hooks target the agreed /api/admin/lms/* contract. A failed read
// rejects through react-query's error state — never a fabricated empty.
// The lms Postgres schema must be exposed via PostgREST
// (dashboard "Exposed schemas" + GRANTs) before these return data.
// Types: @/lib/admin/lms
// ============================================================================

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type {
  Pathway,
  PathwayListResponse,
  Course,
  CourseListResponse,
  CreateCourseInput,
  Lesson,
  LessonListResponse,
  CreateLessonInput,
  Enrollment,
  EnrollmentListResponse,
} from "@/lib/admin/lms";

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    throw new Error(body.error || `Request failed (${r.status})`);
  }
  return r.json() as Promise<T>;
}

// ---- Pathways ----

export function usePathways() {
  return useQuery({
    queryKey: ["admin", "lms", "pathways"],
    queryFn: async (): Promise<PathwayListResponse> => {
      return api<PathwayListResponse>("/api/admin/lms/pathways");
    },
    staleTime: 60_000,
  });
}

// ---- Courses ----

export function useCourses(pathwayId?: string, limit = 200) {
  return useQuery({
    queryKey: ["admin", "lms", "courses", pathwayId ?? "", limit],
    queryFn: async (): Promise<CourseListResponse> => {
      const params = new URLSearchParams({ limit: String(limit) });
      if (pathwayId) params.set("pathwayId", pathwayId);
      return api<CourseListResponse>(
        `/api/admin/lms/courses?${params}`,
      );
    },
    staleTime: 60_000,
  });
}

export function useCourse(id: string | null) {
  return useQuery({
    queryKey: ["admin", "lms", "course", id],
    queryFn: async (): Promise<Course | null> => {
      if (!id) return null;
      const res = await api<{ course: Course }>(
        `/api/admin/lms/courses/${encodeURIComponent(id)}`,
      );
      return res.course;
    },
    enabled: !!id,
    staleTime: 60_000,
  });
}

export function useCreateCourse() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCourseInput) =>
      api<{ course: Course }>("/api/admin/lms/courses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin", "lms", "courses"] });
      qc.invalidateQueries({ queryKey: ["admin", "lms", "pathways"] });
    },
  });
}

// ---- Lessons ----

export function useLessons(courseId: string | null) {
  return useQuery({
    queryKey: ["admin", "lms", "lessons", courseId],
    queryFn: async (): Promise<LessonListResponse> => {
      if (!courseId) return { lessons: [], total: 0 };
      return api<LessonListResponse>(
        `/api/admin/lms/lessons?courseId=${encodeURIComponent(courseId)}`,
      );
    },
    enabled: !!courseId,
    staleTime: 60_000,
  });
}

export function useCreateLesson() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateLessonInput) =>
      api<{ lesson: Lesson }>("/api/admin/lms/lessons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      }),
    onSuccess: (_res, input) => {
      qc.invalidateQueries({
        queryKey: ["admin", "lms", "lessons", input.courseId],
      });
      qc.invalidateQueries({ queryKey: ["admin", "lms", "courses"] });
    },
  });
}

// ---- Enrollments ----

export function useEnrollments(courseId?: string, limit = 200) {
  return useQuery({
    queryKey: ["admin", "lms", "enrollments", courseId ?? "", limit],
    queryFn: async (): Promise<EnrollmentListResponse> => {
      const params = new URLSearchParams({ limit: String(limit) });
      if (courseId) params.set("courseId", courseId);
      return api<EnrollmentListResponse>(
        `/api/admin/lms/enrollments?${params}`,
      );
    },
    staleTime: 60_000,
  });
}

export type { Pathway, Course, Lesson, Enrollment };
