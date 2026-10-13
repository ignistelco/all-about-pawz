'use client';
import { MediaLibrarySurface } from '@/components/pawz/LmsCurriculumSurfaces';

// LMS admin — Media Library. The full media surface (also mounted as the
// Media Library tab in the LMS dashboard console).
export default function LmsMediaPage() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Media Library</h1>
        <p className="text-[13px] text-muted-foreground mt-1">LMS admin — media assets, SCORM packages, transcription, and accessibility across the academy.</p>
      </div>
      <MediaLibrarySurface />
    </div>
  );
}
