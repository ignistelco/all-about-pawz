'use client';
import { LearnerFeedbackSurface } from '@/components/pawz/LmsReportingSurfaces';

// B.9.11 — Learner Feedback Tools. The full feedback surface (also mounted
// as the Learner Feedback tab in the LMS dashboard console).
export default function LmsSupportPage() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Learner Feedback</h1>
        <p className="text-[13px] text-muted-foreground mt-1">LMS analytics — course reviews, review summaries, peer feedback, and feedback templates.</p>
      </div>
      <LearnerFeedbackSurface />
    </div>
  );
}
