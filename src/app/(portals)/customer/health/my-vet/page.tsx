'use client';

// My Vet — My Pet Health tree (§4.3).
//
// The vet on file is REAL data: at every booking's pre-visit check-in
// the customer names their vet (name + phone), and those answers travel
// with the booking to the salon. This page reads them back from
// /api/customer/appointments (the `vet` field the API derives from each
// booking's questionnaire) and shows the customer the vet the salon
// will actually call — per pet, with the appointment it came from.
// When no check-in has captured a vet yet, the page says exactly where
// the vet gets collected instead of showing an invented record.
//
// The telemedicine doors (§19) stay under the same card row: the Pet
// Owner Experience (book/request a telemedicine vet, the practice
// directory) lives one click from the customer's vet page.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, Stethoscope, Search, Phone, Loader2 } from 'lucide-react';
import { PortalEmptyState } from '@/components/pawz/PortalEmptyState';

interface BookingVet {
  bookingId: string;
  dogName: string | null;
  date: string | null;
  vetName: string;
  vetPhone: string;
}

function formatDate(d: string | null): string | null {
  if (!d) return null;
  const parsed = new Date(`${d}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return d;
  return parsed.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

function TelemedicineDoors() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-10 sm:px-6 lg:px-10">
      <div className="grid gap-3 sm:grid-cols-2">
        <Link
          href="/customer/health/telemedicine"
          className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 shadow-card hover:border-primary/40 transition-colors"
        >
          <Stethoscope className="size-5 text-primary shrink-0" />
          <span>
            <span className="block text-[13px] font-medium">Telemedicine</span>
            <span className="block text-[12px] text-muted-foreground">
              Book a doctor, or request a doc.
            </span>
          </span>
        </Link>
        <Link
          href="/customer/health/telemedicine/directory"
          className="flex items-center gap-3 rounded-xl border border-border bg-card p-4 shadow-card hover:border-primary/40 transition-colors"
        >
          <Search className="size-5 text-primary shrink-0" />
          <span>
            <span className="block text-[13px] font-medium">Find a vet</span>
            <span className="block text-[12px] text-muted-foreground">
              Telemedicine vets and local practices near you.
            </span>
          </span>
        </Link>
      </div>
    </div>
  );
}

export default function MyVetPage() {
  const [vets, setVets] = useState<BookingVet[] | null>(null);

  useEffect(() => {
    let alive = true;
    fetch('/api/customer/appointments')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive) return;
        // The registry answers { upcoming, past } — past is sorted most
        // recent first, so a vet captured at the latest completed
        // check-in leads; upcoming bookings' check-ins follow.
        const bookings: any[] = [
          ...(Array.isArray(d?.past) ? d.past : []),
          ...(Array.isArray(d?.upcoming) ? d.upcoming : []),
        ];
        const seen = new Set<string>();
        const out: BookingVet[] = [];
        for (const b of bookings) {
          const name = String(b?.vet?.name || '').trim();
          const phone = String(b?.vet?.phone || '').trim();
          if (!name && !phone) continue;
          const key = `${String(b?.dogName || '').toLowerCase()}|${name.toLowerCase()}|${phone}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({
            bookingId: String(b?.id || ''),
            dogName: b?.dogName ? String(b.dogName) : null,
            date: b?.date ? String(b.date) : null,
            vetName: name,
            vetPhone: phone,
          });
        }
        setVets(out);
      })
      .catch(() => {
        if (alive) setVets([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Still reading the bookings — show a quiet loading row rather than
  // flashing the "no vet yet" state at a customer who has one on file.
  if (vets === null) {
    return (
      <div>
        <div className="mx-auto flex w-full max-w-3xl items-center gap-2 px-4 py-16 text-sm text-muted-foreground sm:px-6 lg:px-10">
          <Loader2 className="size-4 animate-spin" /> Loading your vet on file…
        </div>
        <TelemedicineDoors />
      </div>
    );
  }

  if (vets.length === 0) {
    return (
      <div>
        <PortalEmptyState
          icon={Building2}
          title="My Vet"
          description="So we can act fast in an emergency, we collect your vet's name and phone number in the pre-visit check-in for each appointment — it travels with the booking to the salon team. Once you've completed a check-in, your vet will show here."
          cta={{ label: 'Go to My Appointments', href: '/customer/appointments' }}
        />
        <TelemedicineDoors />
      </div>
    );
  }

  return (
    <div>
      <div className="mx-auto w-full max-w-3xl px-4 pt-10 pb-6 sm:px-6 lg:px-10">
        <div className="flex items-center gap-2.5">
          <Building2 className="size-5 text-primary" />
          <h1 className="font-bar text-2xl font-semibold tracking-tight text-foreground">My Vet</h1>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          The vet the salon has on file for your pets — captured in the pre-visit check-in
          and sent to the salon team with the appointment, so we can act fast in an
          emergency. To change it, update the vet details in the check-in for your next
          appointment.
        </p>
        <div className="mt-6 space-y-3">
          {vets.map((v) => {
            const when = formatDate(v.date);
            return (
              <div
                key={`${v.bookingId}-${v.vetName}-${v.vetPhone}`}
                className="rounded-xl border border-border bg-card p-4 shadow-card"
              >
                <p className="text-[15px] font-semibold text-foreground">
                  {v.vetName || 'Vet practice on file'}
                </p>
                {v.vetPhone ? (
                  <a
                    href={`tel:${v.vetPhone.replace(/[^0-9+]/g, '')}`}
                    className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
                  >
                    <Phone className="size-3.5" /> {v.vetPhone}
                  </a>
                ) : null}
                <p className="mt-1.5 text-[12px] text-muted-foreground">
                  {v.dogName ? `For ${v.dogName}` : 'For your pet'}
                  {when
                    ? ` · from the check-in for the ${when} appointment`
                    : ' · from a pre-visit check-in'}
                </p>
              </div>
            );
          })}
        </div>
      </div>
      <TelemedicineDoors />
    </div>
  );
}
