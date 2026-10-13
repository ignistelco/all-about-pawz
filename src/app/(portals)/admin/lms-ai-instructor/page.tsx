'use client';
import { AiInstructorConfigSurface } from '@/components/pawz/LmsAiTeachingSurfaces';

// LMS admin — AI Instructor. The full AI instructor configuration surface
// (also mounted as the AI Instructor Config tab in the LMS dashboard
// console): personas, persona configurations, co-instructor assignments,
// model configs, prompt templates, safety filters, and usage tracking.
export default function LmsAiInstructorPage() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">AI Instructor</h1>
        <p className="text-[13px] text-muted-foreground mt-1">LMS admin — AI instructor personas, model configurations, prompt templates, safety filters, and usage metering.</p>
      </div>
      <AiInstructorConfigSurface />
    </div>
  );
}
