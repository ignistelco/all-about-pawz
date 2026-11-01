'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';

// Telemedicine §2.4.2 — one consult's event timeline, over
// GET /api/telemed/sessions/:id/events. Everything shown comes from
// the encounter stores the video webhooks and the session lifecycle
// write; a session with only its request on record shows exactly
// that, honestly.

type Timeline = {
  session: {
    id: string;
    status: string;
    patientState: string | null;
    chiefComplaint: string | null;
    urgencyLevel: string | null;
    scheduledAt: string | null;
    createdAt: string;
  };
  events: Array<{ at: string; kind: string; label: string; detail: string | null }>;
  participants: Array<{
    displayName: string | null;
    email: string | null;
    joinTime: string | null;
    leaveTime: string | null;
    durationSeconds: number | null;
    status: string | null;
  }>;
  transcript: {
    recorded: boolean;
    messageCount: number | null;
    characterCount: number | null;
    fetchedAt: string | null;
  };
};

export default function SessionTimelinePage() {
  const params = useParams();
  const id = String(params?.id ?? '');
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    (async () => {
      const res = await fetch(`/api/telemed/sessions/${id}/events`);
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Could not load this session.');
        return;
      }
      setTimeline(body?.timeline ?? null);
    })().catch(() => setError('Could not load this session.'));
  }, [id]);

  return (
    <div className="mx-auto max-w-3xl px-6 py-8">
      <Link href="/vet/sessions" className="text-sm text-orange-600 hover:underline">
        ← Consultations
      </Link>
      {error ? (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      ) : !timeline ? (
        <p className="mt-6 text-sm text-neutral-500">Loading…</p>
      ) : (
        <>
          <h1 className="mt-3 text-2xl font-semibold text-neutral-900">Session timeline</h1>
          <p className="mt-1 text-sm text-neutral-500">
            {timeline.session.status}
            {timeline.session.patientState ? ` · ${timeline.session.patientState}` : ''}
            {timeline.session.urgencyLevel ? ` · ${timeline.session.urgencyLevel}` : ''}
            {timeline.session.chiefComplaint ? ` · ${timeline.session.chiefComplaint}` : ''}
          </p>

          <ol className="mt-6 space-y-0 border-l-2 border-neutral-200">
            {timeline.events.map((e, i) => (
              <li key={i} className="relative py-2 pl-6">
                <span className="absolute -left-[5px] top-3.5 h-2 w-2 rounded-full bg-orange-500" />
                <div className="text-sm font-medium text-neutral-900">{e.label}</div>
                <div className="text-xs text-neutral-400">
                  {new Date(e.at).toLocaleString()} · {e.kind}
                  {e.detail ? ` · ${e.detail}` : ''}
                </div>
              </li>
            ))}
          </ol>
          {timeline.events.length === 0 ? (
            <p className="mt-4 text-sm text-neutral-500">
              No events recorded for this session yet.
            </p>
          ) : null}

          <h2 className="mt-8 text-base font-semibold text-neutral-900">Participants</h2>
          {timeline.participants.length === 0 ? (
            <p className="mt-2 text-sm text-neutral-500">
              No video participants recorded — attendance lands here when the
              video provider reports it after a session.
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-neutral-100 rounded-lg border border-neutral-200 text-sm">
              {timeline.participants.map((p, i) => (
                <li key={i} className="px-4 py-2 text-neutral-700">
                  {p.displayName ?? 'Participant'}
                  {p.email ? ` · ${p.email}` : ''}
                  {p.joinTime ? ` · joined ${new Date(p.joinTime).toLocaleTimeString()}` : ''}
                  {p.leaveTime ? ` · left ${new Date(p.leaveTime).toLocaleTimeString()}` : ''}
                  {p.durationSeconds != null ? ` · ${Math.round(p.durationSeconds / 60)} min` : ''}
                </li>
              ))}
            </ul>
          )}

          <h2 className="mt-8 text-base font-semibold text-neutral-900">Transcript</h2>
          <p className="mt-2 text-sm text-neutral-600">
            {timeline.transcript.recorded
              ? `Recorded${timeline.transcript.messageCount != null ? ` · ${timeline.transcript.messageCount} messages` : ''}${timeline.transcript.fetchedAt ? ` · fetched ${new Date(timeline.transcript.fetchedAt).toLocaleString()}` : ''}.`
              : 'No chat transcript recorded for this session.'}
          </p>
        </>
      )}
    </div>
  );
}
