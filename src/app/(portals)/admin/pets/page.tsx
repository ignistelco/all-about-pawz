'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useAppStore } from '@/lib/store';
import { PetsView, type PetRow } from '@/components/pawz/PetsView';

// ============================================================================
// Pets & Grooming Profiles — REAL data from GET /api/admin/crm/pets/profiles
// (crm_pets + owner/vaccination/last-groom rollups). This page previously
// rendered the zustand store's INITIAL_PETS mock seed and never touched
// the database.
// ============================================================================

export default function PetsPage() {
  const setActiveModal = useAppStore((s) => s.setActiveModal);
  const [pets, setPets] = useState<PetRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/crm/pets/profiles', { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Failed to load pets');
      setPets(Array.isArray(j.pets) ? j.pets : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load pets');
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
        <Loader2 className="size-4 animate-spin" /> Loading pets…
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

  return <PetsView pets={pets} onAddPet={() => setActiveModal('pet')} />;
}
