'use client';
import Link from 'next/link';
import { CourseAuthoringSurface } from '@/components/pawz/LmsCurriculumSurfaces';

// LMS admin — Curriculum Authoring. The full authoring surface (also
// mounted as the Courses tab in the LMS dashboard console).
export default function LmsCurriculumPage() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Curriculum Authoring</h1>
        <p className="text-[13px] text-muted-foreground mt-1">LMS admin — courses, modules, and the curriculum tree across the academy.</p>
        <p className="mt-2 text-[12.5px] text-muted-foreground">
          Authoring a course end to end? Use the{' '}
          <Link href="/admin/lms-authoring" className="font-semibold text-primary underline-offset-2 hover:underline">
            Authoring Tool
          </Link>{' '}
          — category tree, ordered module/lesson editing, and publishing in one flow. This bench stays for table-level work.
        </p>
      </div>
      <CourseAuthoringSurface />
    </div>
  );
}
