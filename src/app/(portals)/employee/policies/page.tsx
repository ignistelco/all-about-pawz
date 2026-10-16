'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, FileText, Loader2, ScrollText } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Employee · Policies (F4 policy list + H3 my acceptances, employee read
// leg) — the published policies that govern the shop, read from the same
// doc store (doc_articles, policy type) the admin publishes, plus the signed-in
// employee's own acceptance records from the acceptance registry.
// Read-only: policy authoring is admin-side.
// ============================================================================

interface Policy {
  id: string;
  title: string;
  body: string;
  sortOrder: number | null;
  updatedAt: string | null;
}

interface Acceptance {
  id: string;
  pageId: string;
  pageVersion: number;
  acceptedAt: string;
}

const fmtDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-US', {
        timeZone: 'America/Chicago',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : null;

export default function EmployeePoliciesPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [acceptances, setAcceptances] = useState<Acceptance[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/employee/policies?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to load policies');
      setPolicies(Array.isArray(j.policies) ? j.policies : []);
      setAcceptances(Array.isArray(j.acceptances) ? j.acceptances : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load policies');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Policies</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          The published policies for this shop — the same set customers see and the admin maintains.
        </p>
      </div>

      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-8 text-[13px] text-muted-foreground flex items-center gap-2">
          <Loader2 className="size-4 animate-spin" /> Loading policies…
        </div>
      ) : error ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-8 text-[13px] text-destructive">{error}</div>
      ) : (
        <>
          {policies.length === 0 ? (
            <div className="bg-card border border-border rounded-xl shadow-card p-8 text-center">
              <ScrollText className="size-8 mx-auto text-muted-foreground/50" />
              <p className="text-[14px] font-medium text-foreground mt-3">No published policies</p>
              <p className="text-[13px] text-muted-foreground mt-1">
                When management publishes a policy, it appears here.
              </p>
            </div>
          ) : (
            <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden divide-y divide-border">
              {policies.map((p) => {
                const open = openId === p.id;
                return (
                  <div key={p.id}>
                    <button
                      onClick={() => setOpenId(open ? null : p.id)}
                      className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/30 transition-colors cursor-pointer"
                    >
                      <div className="size-9 rounded-lg bg-primary/10 text-primary border border-primary/20 flex items-center justify-center shrink-0">
                        <FileText className="size-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[13px] font-medium text-foreground truncate">{p.title}</p>
                        {fmtDate(p.updatedAt) && (
                          <p className="text-[11px] text-muted-foreground">Updated {fmtDate(p.updatedAt)}</p>
                        )}
                      </div>
                      <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-180')} />
                    </button>
                    {open && (
                      <div className="px-4 pb-4 pl-16">
                        <p className="text-[13px] text-foreground/90 whitespace-pre-wrap leading-relaxed">{p.body}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
            <div className="bg-muted/40 border-b border-border px-4 py-2.5">
              <span className="text-[13px] font-medium text-foreground">My policy acceptances</span>
            </div>
            {acceptances.length === 0 ? (
              <p className="p-6 text-[13px] text-muted-foreground">
                No acceptances on record for you yet. When you accept a published policy or page,
                the acceptance is recorded here with its version and date.
              </p>
            ) : (
              <div className="divide-y divide-border">
                {acceptances.map((a) => (
                  <div key={a.id} className="px-4 py-3 flex items-center justify-between gap-4">
                    <p className="text-[13px] text-foreground">
                      Policy page <span className="tabular-nums">{a.pageId.slice(0, 8)}…</span>
                      <span className="text-muted-foreground"> · version {a.pageVersion}</span>
                    </p>
                    <span className="text-[12px] text-muted-foreground shrink-0">Accepted {fmtDate(a.acceptedAt)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
