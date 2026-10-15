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
// Tele-triage session detail — Telemedicine Portal §9.1.2, vet/staff face.
// The full collected intake as it passes to the veterinarian at §2.1 —
// symptoms, urgency score, red flags, follow-up questions, the triage
// note — and the handoff chain: intake → escalated → consult linked →
// referral routed (§5.2, read from telemed_referrals). Read-only: the
// clinical call belongs to the vet on the consult, not to this surface.
// ============================================================================

export default function TriageSessionDetailPage() {
  const params = useParams<{ id: string }>();
  const [session, setSession] = useState<TriageSessionDetailView | null>(null);
  const [disclosure, setDisclosure] = useState('');
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'denied'>(
    'loading',
  );

  useEffect(() => {
    fetch(`/api/admin/telemedicine/triage/${params.id}`, { cache: 'no-store' })
      .then(async (r) => {
        if (r.status === 401) {
          setState('denied');
          return null;
        }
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
        href="/admin/telemedicine/triage"
        className="inline-flex items-center gap-1.5 text-[12px] font-medium text-primary hover:underline"
      >
        <ArrowLeft className="size-3.5" /> Triage queue
      </Link>

      {state === 'loading' ? (
        <p className="text-[13px] text-muted-foreground">Loading session…</p>
      ) : state === 'denied' ? (
        <div className="bg-card border border-border rounded-xl shadow-card px-5 py-8 text-center">
          <p className="text-[14px] font-medium">Staff sign-in required</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            The triage queue is a working surface for admin, employee, and vet accounts.
          </p>
        </div>
      ) : state === 'missing' || !session ? (
        <div className="bg-card border border-border rounded-xl shadow-card px-5 py-8 text-center">
          <p className="text-[14px] font-medium">Session not found</p>
          <p className="text-[13px] text-muted-foreground mt-1">
            No triage session with this id in this tenant.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-[20px] font-bold">
                {session.petName || 'Pet not identified'} — triage session
              </h1>
              <p className="text-[13px] text-muted-foreground mt-0.5">
                {fmtDateTime(session.createdAt)}
                {session.aiModel ? ` · collected by ${session.aiModel}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <UrgencyChip urgency={session.aiUrgency} />
              <HandoffChip handoff={session.handoff} />
            </div>
          </div>

          <div className="bg-card border border-border rounded-xl shadow-card">
            <div className="px-5 py-4 border-b border-border">
              <h2 className="font-bar text-[15px] font-semibold">
                Intake — passes to the vet at handoff
              </h2>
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
                    Follow-up questions asked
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
                    Triage note (recommendation at intake)
                  </p>
                  <p className="text-[13px] mt-1 leading-relaxed">
                    {session.aiRecommendation}
                  </p>
                </div>
              ) : null}
              {session.retrievedDocIds.length > 0 ? (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                    Knowledge retrieved during triage
                  </p>
                  <p className="text-[13px] mt-1">
                    {session.retrievedDocIds.length} document
                    {session.retrievedDocIds.length === 1 ? '' : 's'}
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          <div className="bg-card border border-border rounded-xl shadow-card">
            <div className="px-5 py-4 border-b border-border">
              <h2 className="font-bar text-[15px] font-semibold">Handoff</h2>
            </div>
            <div className="px-5 py-4 space-y-3">
              {session.linkedConsult ? (
                <p className="text-[13px]">
                  Handed off to a consult
                  {session.linkedConsult.vetName
                    ? ` with Dr. ${session.linkedConsult.vetName}`
                    : ' (awaiting a vet match)'}
                  {' · '}
                  status: {session.linkedConsult.status.replace('_', ' ')}.
                </p>
              ) : null}
              {session.referral ? (
                <p className="text-[13px]">
                  Referred out to {session.referral.practiceName || 'a local practice'}
                  {session.referral.specialty
                    ? ` (${session.referral.specialty})`
                    : ''}{' '}
                  · {session.referral.status}
                  {session.referral.sentAt
                    ? ` · sent ${fmtDateTime(session.referral.sentAt)}`
                    : ''}
                  .
                </p>
              ) : null}
              {!session.linkedConsult && !session.referral ? (
                <p className="text-[13px] text-muted-foreground">
                  Not handed off yet
                  {session.escalatedToBooking
                    ? ' — the pipeline escalated this session, but no consult carries the link.'
                    : '.'}
                </p>
              ) : null}
              <div className="flex items-center gap-3">
                <span className="text-[12px] text-muted-foreground">
                  Routing the urgency score decides:
                </span>
                <TriageActionButton action={session.action} />
              </div>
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
