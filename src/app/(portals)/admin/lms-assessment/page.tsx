'use client';
import { QuizReportingSurface } from '@/components/pawz/LmsReportingSurfaces';
import { GradingQueueSurface, QuizAuthoringSurface, RubricsSurface, SubmissionsSurface } from '@/components/pawz/LmsAssessmentSurfaces';

// LMS admin — Assessment & Grading (§13.7): quiz reporting (B.9.10) plus the
// grading queue, quiz authoring, rubrics, and learner submissions. The four
// assessment surfaces were previously reachable only as LMS dashboard tabs;
// they are mounted here so the dedicated Assessment page carries the whole
// section.
export default function LmsAssessmentPage() {
  return (
    <div className="p-6 space-y-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Assessment &amp; Grading</h1>
        <p className="text-[13px] text-muted-foreground mt-1">Quizzes, attempts, scores, grade book reporting, the grading queue, rubrics, and learner submissions.</p>
      </div>
      <QuizReportingSurface />
      <GradingQueueSurface />
      <QuizAuthoringSurface />
      <RubricsSurface />
      <SubmissionsSurface />
    </div>
  );
}
