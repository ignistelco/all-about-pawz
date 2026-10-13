'use client';
import { QuizReportingSurface } from '@/components/pawz/LmsReportingSurfaces';

// B.9.10 — Quiz and Assessment Reporting. The full reporting surface (also
// mounted as the Quiz Reporting tab in the LMS dashboard console).
export default function LmsAssessmentPage() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Quiz &amp; Assessment Reporting</h1>
        <p className="text-[13px] text-muted-foreground mt-1">LMS analytics — quizzes, attempts, scores, and grade book reporting.</p>
      </div>
      <QuizReportingSurface />
    </div>
  );
}
