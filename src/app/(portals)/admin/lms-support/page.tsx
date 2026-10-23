'use client';
import { LearnerFeedbackSurface } from '@/components/pawz/LmsReportingSurfaces';
import { SupportReferralsSurface, SafetyWellnessSurface } from '@/components/pawz/LmsCommsSurfaces';

// LMS admin — Whole-Human Support (§13.9): navigator referrals + caseloads,
// safety & wellness, plus the learner feedback tools (B.9.11). The support
// surfaces were previously reachable only as LMS dashboard tabs; they are
// mounted here so the dedicated Support page carries the whole section.
export default function LmsSupportPage() {
  return (
    <div className="p-6 space-y-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Learner Support</h1>
        <p className="text-[13px] text-muted-foreground mt-1">Whole-human support — navigator referrals and caseloads, safety and wellness check-ins, and learner feedback tools.</p>
      </div>
      <SupportReferralsSurface />
      <SafetyWellnessSurface />
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-foreground">Learner Feedback</h2>
        <p className="text-[13px] text-muted-foreground mt-1">Course reviews, review summaries, peer feedback, and feedback templates.</p>
      </div>
      <LearnerFeedbackSurface />
    </div>
  );
}
