'use client';
import { EnrollmentsAdminSurface } from '@/components/pawz/LmsEnrollmentSurfaces';

// LMS admin — Enrollments. The full enrollments surface (also mounted as
// the Enrollments tab in the LMS dashboard console).
export default function LmsEnrollmentPage() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Enrollments</h1>
        <p className="text-[13px] text-muted-foreground mt-1">LMS admin — learner enrollments, status, and progress across the academy.</p>
      </div>
      <EnrollmentsAdminSurface />
    </div>
  );
}
