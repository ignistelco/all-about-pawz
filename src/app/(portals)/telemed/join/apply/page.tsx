import Link from 'next/link';
import { ExternalLink } from 'lucide-react';

// /telemed/join/apply — the veterinarian application now lives behind the
// one typed partner door, like every other path: sign in, then step 1 of
// the veterinarian application. This page is the in-portal entry to that
// door (the legacy embedded VetWizard that posted drafts to
// /api/partner-applications/vet is retired).
export default function VetApplyPage() {
  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">Apply as a veterinarian</h1>
        <p className="text-sm text-muted-foreground mt-1">
          The veterinarian application runs through the partner application — the same door as
          every partner path. Sign in and your application opens at step 1; answers save as
          you go.
        </p>
      </div>

      <section className="rounded-lg border bg-card p-5 space-y-3">
        <h2 className="text-base font-semibold text-foreground">Veterinarian track</h2>
        <p className="text-sm text-muted-foreground">
          Join as a telemedicine veterinarian — credentialed per state, routed consults near
          you — or as a referral partner. Your licensed states decide which path your
          application follows.
        </p>
        <Link
          href="/onboarding?type=veterinarian"
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Start your application <ExternalLink className="size-3.5" />
        </Link>
      </section>
    </div>
  );
}
