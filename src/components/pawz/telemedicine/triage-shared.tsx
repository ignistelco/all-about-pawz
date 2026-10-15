'use client';

import Link from 'next/link';
import { Siren, CalendarPlus } from 'lucide-react';
import { cn } from '@/lib/utils';

// ============================================================================
// §9 tele-triage — shared presentational pieces for the section's faces
// (owner list/detail, staff queue/detail). View types mirror the triage
// API shapes (src/lib/telemedicine/triage.ts) — presentation only; every
// routing decision arrives already made in `action`, computed server-side
// by the one urgency gate. No component here re-derives an action from an
// urgency value.
// ============================================================================

export interface TriageActionView {
  kind: 'emergency' | 'book';
  label: string;
  href: string;
}

export interface TriageSessionSummaryView {
  id: string;
  petId: string | null;
  petName: string | null;
  symptomsText: string;
  aiUrgency: string | null;
  redFlags: string[];
  escalatedToBooking: boolean;
  consultationId: string | null;
  handoff: 'intake' | 'escalated' | 'linked_consult' | 'referral_routed';
  createdAt: string;
  action: TriageActionView;
}

export interface TriageSessionDetailView extends TriageSessionSummaryView {
  aiRecommendation: string | null;
  aiModel: string | null;
  followUpQuestions: string[];
  retrievedDocIds: string[];
  clientId: string | null;
  linkedConsult: {
    id: string;
    status: string;
    vetName: string | null;
    petName: string | null;
  } | null;
  referral: {
    id: string;
    practiceName: string | null;
    specialty: string | null;
    status: string;
    sentAt: string | null;
  } | null;
}

export const fmtDateTime = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
};

export const urgencyTone = (u: string | null) =>
  u === 'EMERGENCY'
    ? 'bg-destructive/10 text-destructive border-destructive/30'
    : u === 'URGENT'
      ? 'bg-amber-500/10 text-amber-700 border-amber-500/30 dark:text-amber-400'
      : u === 'ROUTINE'
        ? 'bg-primary/10 text-primary border-primary/20'
        : 'bg-muted text-muted-foreground border-border';

export function UrgencyChip({ urgency }: { urgency: string | null }) {
  if (!urgency) return null;
  return (
    <span
      className={cn(
        'inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase tracking-wide',
        urgencyTone(urgency),
      )}
    >
      {urgency}
    </span>
  );
}

export const handoffLabel = (h: TriageSessionSummaryView['handoff']) =>
  h === 'referral_routed'
    ? 'Referral routed'
    : h === 'linked_consult'
      ? 'Handed off to consult'
      : h === 'escalated'
        ? 'Escalated — awaiting consult'
        : 'Intake collected';

export function HandoffChip({ handoff }: { handoff: TriageSessionSummaryView['handoff'] }) {
  return (
    <span
      className={cn(
        'inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase tracking-wide',
        handoff === 'referral_routed'
          ? 'bg-success/10 text-success border-success/20'
          : handoff === 'linked_consult'
            ? 'bg-success/10 text-success border-success/20'
            : handoff === 'escalated'
              ? 'bg-amber-500/10 text-amber-700 border-amber-500/30 dark:text-amber-400'
              : 'bg-muted text-muted-foreground border-border',
      )}
    >
      {handoffLabel(handoff)}
    </span>
  );
}

/** The routing action the urgency score decided for this session. */
export function TriageActionButton({ action }: { action: TriageActionView }) {
  if (action.kind === 'emergency') {
    return (
      <Link
        href={action.href}
        className="inline-flex items-center gap-1.5 text-[12px] font-semibold px-3 py-1.5 rounded-lg bg-destructive text-destructive-foreground hover:bg-destructive/90 transition-colors"
      >
        <Siren className="size-3.5" /> {action.label}
      </Link>
    );
  }
  return (
    <Link
      href={action.href}
      className="inline-flex items-center gap-1.5 text-[12px] font-semibold px-3 py-1.5 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
    >
      <CalendarPlus className="size-3.5" /> {action.label}
    </Link>
  );
}

/** §9.5 disclosure (pawzsly-ai-tele-triage) — text is verbatim interface copy. */
export function TriageDisclosure({ text }: { text: string }) {
  return (
    <div className="bg-muted/50 border border-border rounded-xl px-4 py-3">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
        AI tele-triage disclosure
      </p>
      <p className="text-[12px] text-muted-foreground mt-1 leading-relaxed">{text}</p>
    </div>
  );
}

/**
 * §9.1.2's Messages half reads triage_messages — a designed store that
 * does not exist yet (creating it is the owner's pending ruling), so no
 * transcript is surfaced. This note is the honest state, shown where the
 * transcript would live: the collected intake IS the handoff payload.
 */
export function TriageMessagesNote() {
  return (
    <div className="px-5 py-4">
      <p className="text-[13px] font-medium">Session messages</p>
      <p className="text-[12px] text-muted-foreground mt-1 leading-relaxed">
        A message-by-message transcript isn&apos;t stored for triage sessions yet. What
        Pawzsly collected is the intake above — and that intake is what passes to the
        veterinarian when the session hands off to a consult.
      </p>
    </div>
  );
}
