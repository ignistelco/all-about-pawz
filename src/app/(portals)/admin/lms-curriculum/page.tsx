'use client';
import { CourseAuthoringSurface } from '@/components/pawz/LmsCurriculumSurfaces';

// LMS admin — Curriculum Authoring. The full authoring surface (also
// mounted as the Courses tab in the LMS dashboard console).
export default function LmsCurriculumPage() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Curriculum Authoring</h1>
        <p className="text-[13px] text-muted-foreground mt-1">LMS admin — courses, modules, and the curriculum tree across the academy.</p>
      </div>
      <CourseAuthoringSurface />
    </div>
  );
}
