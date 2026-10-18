'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Loader2, PawPrint } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';

// ============================================================================
// Style Records (the groomer "Pets" surface) — real data: the pets from
// the employee's own appointments, GET /api/employee/pets (crm_pets joined
// through crm_appointment_pets, ownership-scoped server-side), with the
// handling notes and alerts staff need before the next groom. Honest
// empty state. (Replaces the previous store-backed mock pets view.)
// ============================================================================

interface PetRow {
  id: string;
  name: string;
  breed: string | null;
  first_name: string | null;
  last_name: string | null;
  handling_notes: string | null;
  permanent_alert: string | null;
  // crm_pets.medical_alert / special_handling are BOOLEAN flags (the note
  // text lives in medical_notes) — typed as strings they rendered as
  // `{true}` in JSX, i.e. never displayed at all.
  medical_alert: boolean;
  medical_notes: string | null;
  special_handling: boolean;
  nervous: boolean;
  aggressive: boolean;
  senior: boolean;
  puppy: boolean;
  visits: number;
  last_visit: string | null;
}

const TZ = 'America/Chicago';
const fmtDay = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' }) : '—';

export default function GroomerPetsPage() {
  const currentUser = useAppStore((s) => s.currentUser);
  const userId = currentUser?.id;
  const [pets, setPets] = useState<PetRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/employee/pets?user_id=${encodeURIComponent(userId)}`, { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to load pets');
      setPets(Array.isArray(j.pets) ? j.pets : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load pets');
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const flag = (label: string, tone: string) => (
    <span className={cn('inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase', tone)}>
      {label}
    </span>
  );

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 bg-background p-6 md:p-8">
      <div>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">Style Records</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          The pets you’ve groomed — handling notes, alerts, and visit history from your real appointments.
        </p>
      </div>

      {loading ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 flex items-center justify-center gap-2 text-muted-foreground text-[13px]">
          <Loader2 className="size-4 animate-spin" /> Loading pets…
        </div>
      ) : error ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <p className="text-[13px] text-destructive">{error}</p>
          <button onClick={load} className="mt-3 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer">
            Retry
          </button>
        </div>
      ) : pets.length === 0 ? (
        <div className="bg-card border border-border rounded-xl shadow-card p-10 text-center">
          <PawPrint className="size-8 text-muted-foreground mx-auto mb-3" />
          <p className="text-[13px] text-muted-foreground">
            No pets yet — pets appear here once appointments are assigned to you.
          </p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {pets.map((p) => (
            <div key={p.id} className="bg-card border border-border rounded-xl shadow-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[14px] font-semibold text-foreground">{p.name}</p>
                  <p className="text-[12px] text-muted-foreground">
                    {p.breed || 'Breed not on file'}
                    {[p.first_name, p.last_name].filter(Boolean).join(' ') ? ` · ${[p.first_name, p.last_name].filter(Boolean).join(' ')}` : ''}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[11px] text-muted-foreground">Visits</p>
                  <p className="text-[14px] font-semibold tabular-nums text-foreground">{p.visits}</p>
                </div>
              </div>
              <div className="flex gap-1.5 flex-wrap">
                {p.aggressive && flag('Aggressive', 'bg-destructive/10 text-destructive border-destructive/20')}
                {p.nervous && flag('Nervous', 'bg-warning/10 text-warning border-warning/20')}
                {p.medical_alert && flag('Medical Alert', 'bg-destructive/10 text-destructive border-destructive/20')}
                {p.special_handling && flag('Special Handling', 'bg-warning/10 text-warning border-warning/20')}
                {p.senior && flag('Senior', 'bg-muted text-muted-foreground border-border')}
                {p.puppy && flag('Puppy', 'bg-primary/10 text-primary border-primary/20')}
              </div>
              {p.permanent_alert && (
                <p className="flex items-start gap-1.5 text-[12px] text-destructive">
                  <AlertTriangle className="size-3.5 mt-0.5 shrink-0" /> {p.permanent_alert}
                </p>
              )}
              {p.medical_notes && (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Medical notes</p>
                  <p className="text-[12px] text-foreground/90 mt-0.5 whitespace-pre-wrap">{p.medical_notes}</p>
                </div>
              )}
              {p.handling_notes && (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Handling notes</p>
                  <p className="text-[12px] text-foreground/90 mt-0.5 whitespace-pre-wrap">{p.handling_notes}</p>
                </div>
              )}
              <p className="text-[11px] text-muted-foreground">Last visit {fmtDay(p.last_visit)}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
