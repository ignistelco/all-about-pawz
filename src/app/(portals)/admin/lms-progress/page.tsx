'use client';
import { LearnerTrackingSurface } from '@/components/pawz/LmsReportingSurfaces';

// B.9.9 — Learner Tracking. The full tracking surface (also mounted as the
// Learner Progress tab in the LMS dashboard console).
export default function LmsProgressPage() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Learner Tracking</h1>
        <p className="text-[13px] text-muted-foreground mt-1">LMS analytics — per-learner progress, completion, attendance, and risk across the academy.</p>
      </div>
      <LearnerTrackingSurface />
    </div>
  );
}
