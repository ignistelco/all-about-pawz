'use client';

// Employee · Policies — "My policy acceptances" panel. Acceptance records
// are the signed-in employee's personal data, not document reading, so
// this panel still fetches /api/employee/policies — and renders ONLY the
// response's acceptances; the response's policies field is ignored (the
// policy list itself is rendered from the compiled document library).

import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useAppStore } from '@/lib/store';

interface Acceptance {
  id: string;
  pageId: string;
  pageVersion: number;
  acceptedAt: string;
}

interface PolicyRow {
  id: string;
  title: string;
  currentVersion: number;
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

export function PolicyAcceptances() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [acceptances, setAcceptances] = useState<Acceptance[]>([]);
  const [policies, setPolicies] = useState<PolicyRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accepting, setAccepting] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!userId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/employee/policies?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to load acceptances');
      setAcceptances(Array.isArray(j.acceptances) ? j.acceptances : []);
      setPolicies(
        (Array.isArray(j.policies) ? j.policies : []).map((p: any) => ({
          id: String(p.id),
          title: String(p.title),
          currentVersion: Number(p.currentVersion ?? 1),
        })),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load acceptances');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  // H3 write leg: record acceptance of the policy's current version
  // (POST /api/employee/policies → cms_policy_acceptances).
  const accept = async (policyId: string) => {
    if (!userId) return;
    setAccepting(policyId);
    setError(null);
    try {
      const res = await fetch(`/api/employee/policies`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId, policy_id: policyId }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to record acceptance');
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to record acceptance');
    } finally {
      setAccepting(null);
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  return (
    <div className="bg-card border border-border rounded-xl shadow-card overflow-hidden">
      <div className="bg-muted/40 border-b border-border px-4 py-2.5">
        <span className="text-[13px] font-medium text-foreground">My policy acceptances</span>
      </div>
      {loading ? (
        <p className="p-6 text-[13px] text-muted-foreground flex items-center gap-2">
          <Loader2 className="size-4 animate-spin" /> Loading your acceptances…
        </p>
      ) : error ? (
        <p className="p-6 text-[13px] text-destructive">{error}</p>
      ) : (
        <>
          {policies.length > 0 && (
            <div className="divide-y divide-border border-b border-border">
              {policies.map((p) => {
                const mine = acceptances
                  .filter((a) => a.pageId === p.id)
                  .sort((a, b) => b.pageVersion - a.pageVersion)[0];
                const current = mine && mine.pageVersion >= p.currentVersion;
                return (
                  <div key={p.id} className="px-4 py-3 flex items-center justify-between gap-4">
                    <p className="text-[13px] text-foreground">
                      {p.title}
                      <span className="text-muted-foreground"> · current version {p.currentVersion}</span>
                      {mine && (
                        <span className="text-muted-foreground">
                          {' '}· you accepted v{mine.pageVersion} {fmtDate(mine.acceptedAt)}
                        </span>
                      )}
                    </p>
                    {current ? (
                      <span className="text-[12px] font-medium text-emerald-700 shrink-0">Accepted</span>
                    ) : (
                      <button
                        onClick={() => accept(p.id)}
                        disabled={accepting === p.id}
                        className="rounded-lg border border-border bg-card px-3 py-1.5 text-[12px] font-medium text-brand-teal hover:border-brand-teal/60 hover:bg-brand-teal/5 disabled:opacity-50 shrink-0"
                      >
                        {accepting === p.id ? 'Recording…' : mine ? `Re-accept v${p.currentVersion}` : 'Accept policy'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {acceptances.length === 0 && policies.length === 0 ? (
            <p className="p-6 text-[13px] text-muted-foreground">
              No acceptances on record for you yet. When you accept a published policy or page,
              the acceptance is recorded here with its version and date.
            </p>
          ) : acceptances.length === 0 ? null : (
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
        </>
      )}
    </div>
  );
}
