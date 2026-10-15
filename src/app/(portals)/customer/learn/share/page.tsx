'use client';

import { Share2, Users } from 'lucide-react';
import {
  LearnEmptyState,
  LearnSectionShell,
  LearnSectionStates,
  prettyDate,
  useLearnSection,
} from '@/components/pawz/customer/learn-sections';

interface SharePayload {
  sharedLinks: {
    id: string;
    resourceType: string | null;
    shareType: string | null;
    expiresAt: string | null;
    accessCount: number;
    createdAt: string | null;
  }[];
  studyGroups: {
    id: string;
    groupName: string;
    description: string | null;
    currentMembers: number;
    maxMembers: number | null;
    myRole: string | null;
  }[];
}

export default function LearnSharePage() {
  const { data, unauthorized, pageError, loading, reload } = useLearnSection<SharePayload>('share');
  const shares = data?.sharedLinks ?? [];
  const groups = data?.studyGroups ?? [];
  const blocked = unauthorized || !!pageError || loading;
  const nothing = shares.length === 0 && groups.length === 0;

  return (
    <LearnSectionShell
      active="share"
      title="Share"
      intro="What you've shared and the study groups you're in."
    >
      <LearnSectionStates unauthorized={unauthorized} pageError={pageError} loading={loading} onRetry={reload} />
      {!blocked && nothing && (
        <LearnEmptyState icon={Share2} title="Nothing shared yet">
          You haven&apos;t created any share links, and you&apos;re not in any
          study groups yet. Sharing happens from inside your classroom.
        </LearnEmptyState>
      )}
      {!blocked && !nothing && (
        <div className="space-y-6">
          {shares.length > 0 && (
            <section aria-label="Your share links" className="space-y-2.5">
              <h2 className="text-[15px] font-semibold text-foreground">Your share links</h2>
              {shares.map((s) => (
                <div key={s.id} className="flex items-baseline justify-between gap-3 rounded-xl border bg-card px-4 py-3.5 shadow-sm">
                  <span className="min-w-0">
                    <span className="block text-[14px] font-semibold text-foreground">
                      {(s.resourceType || 'Resource').replaceAll('_', ' ')}
                    </span>
                    <span className="mt-0.5 block text-[12px] text-muted-foreground">
                      {s.shareType ? `${s.shareType.replaceAll('_', ' ')} · ` : ''}
                      Created {prettyDate(s.createdAt) ?? ''}
                      {s.expiresAt ? ` · expires ${prettyDate(s.expiresAt)}` : ''}
                    </span>
                  </span>
                  <span className="shrink-0 text-[12px] font-medium tabular-nums text-muted-foreground">
                    {s.accessCount} {s.accessCount === 1 ? 'open' : 'opens'}
                  </span>
                </div>
              ))}
            </section>
          )}

          {groups.length > 0 && (
            <section aria-label="Study groups" className="space-y-2.5">
              <h2 className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
                <Users className="size-4 text-primary" /> Study groups
              </h2>
              {groups.map((g) => (
                <div key={g.id} className="rounded-xl border bg-card p-5 shadow-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <h3 className="text-[14.5px] font-semibold text-foreground">{g.groupName}</h3>
                    <span className="text-[12px] text-muted-foreground">
                      {g.currentMembers}{g.maxMembers != null ? ` / ${g.maxMembers}` : ''} members
                    </span>
                  </div>
                  {g.myRole && (
                    <p className="mt-1 text-[12px] text-muted-foreground">
                      You&apos;re a {g.myRole}
                    </p>
                  )}
                  {g.description && (
                    <p className="mt-2 text-[12.5px] leading-relaxed text-muted-foreground">{g.description}</p>
                  )}
                </div>
              ))}
            </section>
          )}

        </div>
      )}
    </LearnSectionShell>
  );
}
