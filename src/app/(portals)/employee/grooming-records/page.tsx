'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Pin, StickyNote } from 'lucide-react';
import { useAppStore } from '@/lib/store';

// ============================================================================
// Handling Notes (the groomer "Grooming Records" surface) — real data:
// every note on the employee's own appointments from GET /api/employee/notes
// (crm_notes, ownership-scoped server-side). Notes are written from the
// schedule's per-appointment Note tool. Honest empty state.
// (Replaces the previous store-backed mock records view.)
// ============================================================================

interface NoteRow {
  id: string;
  body: string;
  note_type: string | null;
  is_pinned: boolean;
  created_at: string;
  appointment_id: string | null;
  appointment_number: string | null;
  pet_names: string | null;
  first_name: string | null;
  last_name: string | null;
}

const TZ = 'America/Chicago';
const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export default function GroomerGroomingRecordsPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [notes, setNotes] = useState<NoteRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/employee/notes?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to load notes');
      setNotes(Array.isArray(j.notes) ? j.notes : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load notes');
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
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Handling Notes</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Notes on your appointments — coat condition, behavior, anything the next groomer needs. Add new ones from My Schedule.
        </p>
      </div>

      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 flex items-center justify-center gap-2 text-muted-foreground text-[13px]">
          <Loader2 className="size-4 animate-spin" /> Loading notes…
        </div>
      ) : error ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <p className="text-[13px] text-destructive">{error}</p>
          <button onClick={load} className="mt-3 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer">
            Retry
          </button>
        </div>
      ) : notes.length === 0 ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <StickyNote className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            No notes yet. Open an appointment on My Schedule and use its Note tool — handling notes land here and on the pet’s record.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {notes.map((n) => (
            <div key={n.id} className="bg-card border border-border rounded-xl shadow-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-foreground">
                    {n.pet_names || 'Pet'}
                    {[n.first_name, n.last_name].filter(Boolean).join(' ') ? (
                      <span className="text-muted-foreground font-normal"> · {[n.first_name, n.last_name].filter(Boolean).join(' ')}</span>
                    ) : null}
                    {n.appointment_number ? <span className="text-muted-foreground font-normal"> · {n.appointment_number}</span> : null}
                  </p>
                  <p className="text-[13px] text-foreground/90 mt-1 whitespace-pre-wrap">{n.body}</p>
                </div>
                <div className="text-right shrink-0 space-y-1">
                  <p className="text-[11px] text-muted-foreground">{fmtWhen(n.created_at)}</p>
                  {n.is_pinned && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border bg-warning/10 text-warning border-warning/20 uppercase">
                      <Pin className="size-3" /> Pinned
                    </span>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
