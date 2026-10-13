'use client';

// Pet Gallery — SA-152 View Pet Gallery: GET /api/customer/gallery —
// each pet's profile photo plus the grooming photos the salon marked
// customer-visible (signed URLs from the private grooming-photos
// bucket). Honest empty state per pet.
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Camera, Loader2, PawPrint } from 'lucide-react';
import { PortalEmptyState } from '@/components/pawz/PortalEmptyState';

interface GalleryPhoto {
  url: string;
  caption: string | null;
  photoType: string | null;
  takenAt: string | null;
  source: string;
}
interface GalleryPet {
  id: string;
  name: string;
  photoUrl: string | null;
  photos: GalleryPhoto[];
}

const fmtDay = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', year: 'numeric' }) : '';

export default function PetGalleryPage() {
  const [pets, setPets] = useState<GalleryPet[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/customer/gallery', { cache: 'no-store' });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || 'Could not load your gallery');
      setPets(Array.isArray(j.pets) ? j.pets : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load your gallery');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <Link href="/customer/pets" className="inline-flex items-center gap-1 text-[12px] font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-3.5" /> Back to my pets
        </Link>
        <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground mt-2">Pet Gallery</h1>
        <p className="text-[13px] text-muted-foreground mt-1">
          Photos of your pets — profile pictures and the after-groom shots the salon shares with you.
        </p>
      </div>

      {loading ? (
        <PortalEmptyState icon={Loader2} title="Loading your gallery…" description="Gathering your pets’ photos." />
      ) : error ? (
        <PortalEmptyState icon={Camera} title="We couldn’t load your gallery" description={error} />
      ) : pets.length === 0 ? (
        <PortalEmptyState
          icon={PawPrint}
          title="No pets yet"
          description="Add a pet to your account and their photos will collect here — including the after-groom pictures from each visit."
        />
      ) : (
        pets.map((pet) => (
          <section key={pet.id} className="space-y-3">
            <h2 className="text-[15px] font-semibold text-foreground">{pet.name}</h2>
            {!pet.photoUrl && pet.photos.length === 0 ? (
              <div className="rounded-xl border border-border bg-card p-6 text-[13px] text-muted-foreground">
                No photos of {pet.name} yet — after-groom photos from the salon will appear here.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                {pet.photoUrl && (
                  <figure className="rounded-xl overflow-hidden border border-border bg-card">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={pet.photoUrl} alt={`${pet.name} profile photo`} className="w-full aspect-square object-cover" />
                    <figcaption className="px-3 py-2 text-[11px] text-muted-foreground">Profile photo</figcaption>
                  </figure>
                )}
                {pet.photos.map((p, i) => (
                  <figure key={`${p.url}-${i}`} className="rounded-xl overflow-hidden border border-border bg-card">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.url} alt={p.caption || `${pet.name} grooming photo`} className="w-full aspect-square object-cover" />
                    <figcaption className="px-3 py-2 text-[11px] text-muted-foreground">
                      {p.caption || (p.photoType ? `${p.photoType} groom` : 'Grooming photo')}
                      {p.takenAt ? ` · ${fmtDay(p.takenAt)}` : ''}
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
          </section>
        ))
      )}
    </div>
  );
}
