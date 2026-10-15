'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Stethoscope, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  TriageDisclosure,
  UrgencyChip,
  HandoffChip,
  fmtDateTime,
  type TriageSessionSummaryView,
} from '@/components/pawz/telemedicine/triage-shared';

// ============================================================================
// Tele-triage queue — Telemedicine Portal §9.1.2, vet/staff face.
// Every Pawzsly tele-triage session in the tenant, highest urgency first
// (the order the API returns — the urgency score leads). Triage hands
// off, it doesn't diagnose: this queue is where staff watch intakes move
// from collected → escalated → handed off to a consult (§2.1) → referred
// out (§5.2). Gated at the API on the portal identity (admin / employee /
// vet scopes).
// ============================================================================

interface QueueCounts {
  total: number;
  byUrgency: Record<string, number>;
  unlinked: number;
  emergencies: number;
}

const TIERS = ['EMERGENCY', 'URGENT', 'ROUTINE', 'INFO'] as const;

export default function TriageQueuePage() {
  const [sessions, setSessions] = useState<TriageSessionSummaryView[]>([]);
  const [counts, setCounts] = useState<QueueCounts | null>(null);
  const [disclosure, setDisclosure] = useState('');
  const [tier, setTier] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    setLoading(true);
    const qs = tier ? `?urgency=${tier}` : '';
    fetch(`/api/admin/telemedicine/triage${qs}`, { cache: 'no-store' })
      .then(async (r) => {
        if (r.status === 401) {
          setDenied(true);
          return null;
        }
        return r.ok ? r.json() : null;
      })
      .then((d) => {
        if (!d) return;
        setSessions(Array.isArray(d.sessions) ? d.sessions : []);
        setCounts(d.counts ?? null);
        setDisclosure(typeof d.disclosure === 'string' ? d.disclosure : '');
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [tier]);

  return (
    <div className="p-6 space-y-5">
      <div>
        <h1 className="text-[20px] font-bold flex items-center gap-2">
          <Stethoscope className="size-5" /> Tele-triage queue
        </h1>
        <p className="text-[13px] text-muted-foreground mt-0.5">
          Pawzsly tele-triage sessions — symptom intake and urgency scores, highest urgency
          first. The intake passes to the vet when a session hands off to a consult.
        </p>
      </div>

      {denied ? (
        <div className="bg-card border border-border rounded-xl shadow-card px-5 py-8 text-center">
          <p className="text-[14px] font-medium">Staff sign-in required</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            The triage queue is a working surface for admin, employee, and vet accounts.
          </p>
        </div>
      ) : (
        <>
          {counts ? (
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => setTier(null)}
                className={cn(
                  'text-[12px] font-medium px-3 py-1.5 rounded-full border transition-colors',
                  tier === null
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-card border-border hover:border-primary/40',
                )}
              >
                All · {counts.total}
              </button>
              {TIERS.map((t) => (
                <button
                  key={t}
                  onClick={() => setTier(tier === t ? null : t)}
                  className={cn(
                    'text-[12px] font-medium px-3 py-1.5 rounded-full border transition-colors',
                    tier === t
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-card border-border hover:border-primary/40',
                  )}
                >
                  {t} · {counts.byUrgency[t] ?? 0}
                </button>
              ))}
              <span className="text-[12px] text-muted-foreground self-center ml-1">
                {counts.unlinked} awaiting handoff · {counts.emergencies} emergencies
              </span>
            </div>
          ) : null}

          <div className="bg-card border border-border rounded-xl shadow-card">
            {loading ? (
              <p className="px-5 py-6 text-[13px] text-muted-foreground">
                Loading the queue…
              </p>
            ) : sessions.length === 0 ? (
              <div className="px-5 py-8 text-center">
                <Stethoscope className="size-8 mx-auto text-muted-foreground/50" />
                <p className="text-[14px] font-medium mt-3">No triage sessions</p>
                <p className="text-[13px] text-muted-foreground mt-1">
                  {tier
                    ? `No ${tier} sessions in the queue.`
                    : 'Pawzsly has not collected any tele-triage sessions yet.'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {sessions.map((s) => (
                  <Link
                    key={s.id}
                    href={`/admin/telemedicine/triage/${s.id}`}
                    className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-muted/40 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium truncate">
                        {s.petName || 'Pet not identified'}
                        {' · '}
                        <span className="text-muted-foreground font-normal">
                          {s.symptomsText}
                        </span>
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        {fmtDateTime(s.createdAt)}
                        {s.redFlags.length > 0
                          ? ` · ${s.redFlags.length} red flag${s.redFlags.length === 1 ? '' : 's'}`
                          : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <UrgencyChip urgency={s.aiUrgency} />
                      <HandoffChip handoff={s.handoff} />
                      <ChevronRight className="size-4 text-muted-foreground" />
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {disclosure ? <TriageDisclosure text={disclosure} /> : null}
        </>
      )}
    </div>
  );
}
