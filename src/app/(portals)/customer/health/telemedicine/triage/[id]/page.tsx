'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, AlertTriangle } from 'lucide-react';
import {
  TriageDisclosure,
  TriageActionButton,
  TriageMessagesNote,
  UrgencyChip,
  HandoffChip,
  fmtDateTime,
  type TriageSessionDetailView,
} from '@/components/pawz/telemedicine/triage-shared';

// ============================================================================
// Tele-triage session detail — Telemedicine Portal §9.1.2, owner face.
// The collected intake exactly as it passes to the veterinarian at §2.1
// (symptoms, urgency, red flags, follow-ups, triage note), the handoff
// chain state, and the one routing action the urgency score decided
// (§10.1: an emergency offers ONLY the in-person route — "Book a Dr"
// never renders at EMERGENCY; the action arrives decided from the API).
// ============================================================================

export default function MyTriageSessionDetailPage() {
  const params = useParams<{ id: string }>();
  const [session, setSession] = useState<TriageSessionDetailView | null>(null);
  const [disclosure, setDisclosure] = useState('');
  const [state, setState] = useState<'loading' | 'ready' | 'missing'>('loading');

  useEffect(() => {
    fetch(`/api/customer/telemedicine/triage/${params.id}`, { cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) {
          setState('missing');
          return null;
        }
        return r.json();
      })
      .then((d) => {
        if (!d) return;
        setSession(d.session ?? null);
        setDisclosure(typeof d.disclosure === 'string' ? d.disclosure : '');
        setState(d.session ? 'ready' : 'missing');
      })
      .catch(() => setState('missing'));
  }, [params.id]);

  return (
    <div className="p-6 space-y-5">
      <Link
        href="/customer/health/telemedicine/triage"
        className="inline-flex items-center gap-1.5 text-[12px] font-medium text-primary hover:underline"
      >
        <ArrowLeft className="size-3.5" /> All triage sessions
      </Link>

      {state === 'loading' ? (
        <p className="text-[13px] text-muted-foreground">Loading session…</p>
      ) : state === 'missing' || !session ? (
        <div className="bg-card border border-border rounded-xl shadow-card px-5 py-8 text-center">
          <p className="text-[14px] font-medium">Session not found</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            This triage session doesn&apos;t exist, or it isn&apos;t on your account.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-[20px] font-bold">
                {session.petName || 'Your pet'} — triage check-in
              </h1>
              <p className="text-[13px] text-muted-foreground mt-0.5">
                {fmtDateTime(session.createdAt)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <UrgencyChip urgency={session.aiUrgency} />
              <HandoffChip handoff={session.handoff} />
            </div>
          </div>

          <div className="bg-card border border-border rounded-xl shadow-card">
            <div className="px-5 py-4 border-b border-border">
              <h2 className="font-bar text-[15px] font-semibold">What you told Pawzsly</h2>
            </div>
            <div className="px-5 py-4 space-y-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Symptoms
                </p>
                <p className="text-[13px] mt-1 leading-relaxed">{session.symptomsText}</p>
              </div>
              {session.redFlags.length > 0 ? (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-destructive flex items-center gap-1">
                    <AlertTriangle className="size-3" /> Red flags
                  </p>
                  <ul className="mt-1 space-y-1">
                    {session.redFlags.map((f, i) => (
                      <li key={i} className="text-[13px]">
                        {f}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {session.followUpQuestions.length > 0 ? (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Follow-up questions Pawzsly asked
                  </p>
                  <ul className="mt-1 space-y-1 list-disc list-inside">
                    {session.followUpQuestions.map((q, i) => (
                      <li key={i} className="text-[13px]">
                        {q}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {session.aiRecommendation ? (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Triage note — passes to the vet at intake
                  </p>
                  <p className="text-[13px] mt-1 leading-relaxed">
                    {session.aiRecommendation}
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          <div className="bg-card border border-border rounded-xl shadow-card">
            <div className="px-5 py-4 border-b border-border">
              <h2 className="font-bar text-[15px] font-semibold">What happens next</h2>
            </div>
            <div className="px-5 py-4 space-y-3">
              {session.linkedConsult ? (
                <p className="text-[13px]">
                  This intake is attached to a consult
                  {session.linkedConsult.vetName
                    ? ` with Dr. ${session.linkedConsult.vetName}`
                    : ''}
                  {' · '}
                  status: {session.linkedConsult.status.replace('_', ' ')}.
                </p>
              ) : null}
              {session.referral ? (
                <p className="text-[13px]">
                  Referred to {session.referral.practiceName || 'a local practice'}
                  {session.referral.specialty ? ` (${session.referral.specialty})` : ''} ·{' '}
                  {session.referral.status}.
                </p>
              ) : null}
              {!session.linkedConsult && !session.referral ? (
                <p className="text-[13px] text-muted-foreground">
                  This check-in hasn&apos;t been handed off yet.
                </p>
              ) : null}
              <TriageActionButton action={session.action} />
            </div>
            <div className="border-t border-border">
              <TriageMessagesNote />
            </div>
          </div>

          {disclosure ? <TriageDisclosure text={disclosure} /> : null}
        </>
      )}
    </div>
  );
}
