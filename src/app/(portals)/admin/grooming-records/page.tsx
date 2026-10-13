'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { GroomingRecordsView } from '@/components/pawz/GroomingRecordsView';
import type { GroomingRecord } from '@/lib/types';

// ============================================================================
// Grooming Records & Style Notes — REAL data from
// GET /api/admin/crm/grooming-records (completed appointments + their
// clinical record rows). This page previously rendered the zustand
// store's GROOMING_RECORDS mock seed and never touched the database.
// ============================================================================

export default function GroomingRecordsPage() {
  const [records, setRecords] = useState<GroomingRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/crm/grooming-records?limit=500', { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to load grooming records');
      const rows: GroomingRecord[] = (Array.isArray(j.records) ? j.records : []).map((r: any) => ({
        id: String(r.id),
        petName: r.petName ?? '—',
        breed: r.breed ?? '—',
        petEmoji: '🐾',
        date: r.date ?? '—',
        serviceName: r.serviceName ?? 'Grooming',
        groomer: r.groomer ?? 'Unassigned',
        amount: Number(r.amount ?? 0),
        status: r.status === 'Paid' ? 'Paid' : 'Pending',
        cutDetails: r.cutDetails || undefined,
        coatCondition: r.coatCondition || undefined,
      }));
      setRecords(rows);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load grooming records');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-24 text-muted-foreground text-[13px]">
        <Loader2 className="size-4 animate-spin" /> Loading grooming records…
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <p className="text-[13px] text-destructive">{error}</p>
        <button
          onClick={load}
          className="mt-3 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-[12px] font-semibold cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  return <GroomingRecordsView records={records} />;
}
