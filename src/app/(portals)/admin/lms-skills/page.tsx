'use client';
import { SkillsRegistrySurface } from '@/components/pawz/LmsSkillsSurfaces';

// LMS admin — Skills. The full skills registry surface (also mounted as
// the Skills Registry tab in the LMS dashboard console).
export default function LmsSkillsPage() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Skills</h1>
        <p className="text-[13px] text-muted-foreground mt-1">LMS admin — skill domains, the skill registry, learner skill progress, and instructor sign-offs.</p>
      </div>
      <SkillsRegistrySurface />
    </div>
  );
}
