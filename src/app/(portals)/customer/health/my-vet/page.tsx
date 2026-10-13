'use client';

// My Vet — My Pet Health tree. Honest state: there is no per-pet vet
// contact field yet. Vet name + phone ARE captured on every booking's
// pre-visit check-in (the questionnaire on My Appointments) and go to
// the salon with the appointment — this page says exactly that instead
// of pointing at a pet form that has no vet field.
import { Building2 } from 'lucide-react';
import { PortalEmptyState } from '@/components/pawz/PortalEmptyState';

export default function MyVetPage() {
  return (
    <PortalEmptyState
      icon={Building2}
      title="My Vet"
      description="So we can act fast in an emergency, we collect your vet's name and phone number in the pre-visit check-in for each appointment — it travels with the booking to the salon team."
      cta={{ label: 'Go to My Appointments', href: '/customer/appointments' }}
    />
  );
}
