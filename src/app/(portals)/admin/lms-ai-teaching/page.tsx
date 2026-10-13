'use client';
import { AiTeachingSessionsSurface } from '@/components/pawz/LmsAiTeachingSurfaces';

// LMS admin — AI Teaching. The full AI teaching sessions surface (also
// mounted as the AI Teaching Sessions tab in the LMS dashboard console):
// sessions, turn logs, tutor messages, session summaries, and telemetry.
export default function LmsAiTeachingPage() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">AI Teaching</h1>
        <p className="text-[13px] text-muted-foreground mt-1">LMS admin — AI instructor sessions, turn-by-turn conversation logs, tutor messages, session summaries, and telemetry.</p>
      </div>
      <AiTeachingSessionsSurface />
    </div>
  );
}
