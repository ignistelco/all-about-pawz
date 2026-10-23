'use client';
import { SkillsRegistrySurface, CredentialsSurface, BadgesGamificationSurface } from '@/components/pawz/LmsSkillsSurfaces';

// LMS admin — Skills & Credential Registry (§13.8): the skills registry plus
// credentials and badges/gamification. The credentials and badges surfaces
// were previously reachable only as LMS dashboard tabs; they are mounted
// here so the dedicated Skills page carries the whole section.
export default function LmsSkillsPage() {
  return (
    <div className="p-6 space-y-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Skills &amp; Credentials</h1>
        <p className="text-[13px] text-muted-foreground mt-1">Skill domains, the skill registry, learner skill progress, instructor sign-offs, issued credentials, and badges.</p>
      </div>
      <SkillsRegistrySurface />
      <CredentialsSurface />
      <BadgesGamificationSurface />
    </div>
  );
}
