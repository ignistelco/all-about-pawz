'use client';

// My Vet — My Pet Health tree. Honest state: there is no per-pet vet
// contact field yet. Vet name + phone ARE captured on every booking's
// pre-visit check-in (the questionnaire on My Appointments) and go to
// the salon with the appointment — this page says exactly that instead
// of pointing at a pet form that has no vet field.
//
// §19 (2026-10-14) adds the telemedicine doors under the same card: the
// Pet Owner Experience (book/request a telemedicine vet, the local
// practice directory) lives one click from the customer's vet page.
import Link from 'next/link';
import { Building2, Stethoscope, Search } from 'lucide-react';
import { PortalEmptyState } from '@/components/pawz/PortalEmptyState';

export default function MyVetPage() {
  return (
    <div>
      <PortalEmptyState
        icon={Building2}
        title="My Vet"
        description="So we can act fast in an emergency, we collect your vet's name and phone number in the pre-visit check-in for each appointment — it travels with the booking to the salon team."
        cta={{ label: 'Go to My Appointments', href: '/customer/appointments' }}
      />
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
    </div>
  );
}
