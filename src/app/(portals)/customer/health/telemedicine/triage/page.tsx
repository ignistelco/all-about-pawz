'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Stethoscope, ChevronRight } from 'lucide-react';
import {
  TriageDisclosure,
  UrgencyChip,
  HandoffChip,
  fmtDateTime,
  type TriageSessionSummaryView,
} from '@/components/pawz/telemedicine/triage-shared';

// ============================================================================
// Tele-triage sessions — Telemedicine Portal §9.1.2, owner face.
// The customer's own Pawzsly tele-triage sessions: what the AI collected
// (symptom intake, urgency score), where each session sits in the §2.1
// handoff, and the routing action its urgency score decided (§10.1).
// Sessions Pawzsly collected without an account identity belong to no
// owner and never appear here — the API enforces that in SQL.
// ============================================================================

export default function MyTriageSessionsPage() {
  const [sessions, setSessions] = useState<TriageSessionSummaryView[]>([]);
  const [disclosure, setDisclosure] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/customer/telemedicine/triage', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { sessions: [] }))
      .then((d) => {
        setSessions(Array.isArray(d.sessions) ? d.sessions : []);
        setDisclosure(typeof d.disclosure === 'string' ? d.disclosure : '');
      })
      .catch(() => setSessions([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="p-6 space-y-5">
      <div>
        <h1 className="text-[20px] font-bold flex items-center gap-2">
          <Stethoscope className="size-5" /> Tele-triage sessions
        </h1>
        <p className="text-[13px] text-muted-foreground mt-0.5">
          Health check-ins Pawzsly collected for your pets — the intake a vet sees when a
          session hands off to a consult.
        </p>
      </div>

      <div className="bg-card border border-border rounded-xl shadow-card">
        {loading ? (
          <p className="px-5 py-6 text-[13px] text-muted-foreground">
            Loading your triage sessions…
          </p>
        ) : sessions.length === 0 ? (
          <div className="px-5 py-8 text-center">
            <Stethoscope className="size-8 mx-auto text-muted-foreground/50" />
            <p className="text-[14px] font-medium mt-3">No triage sessions yet</p>
            <p className="text-[13px] text-muted-foreground mt-1">
              When you ask Pawzsly about a health concern, the check-in is saved here with
              its urgency score — and it passes to the vet if you book a consult from it.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {sessions.map((s) => (
              <Link
                key={s.id}
                href={`/customer/health/telemedicine/triage/${s.id}`}
                className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-muted/40 transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-[13px] font-medium truncate">
                    {s.petName || 'Your pet'}
                    {' · '}
                    <span className="text-muted-foreground font-normal">
                      {s.symptomsText}
                    </span>
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {fmtDateTime(s.createdAt)}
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
    </div>
  );
}
