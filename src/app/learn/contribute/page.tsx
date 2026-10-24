'use client';

import { TeachStudio } from '@/components/pawz/TeachStudio';

// Contributor door — reachable by any signed-in identity, not only
// vet-portal accounts: an invited contributor who is not a vet lands
// here, accepts their invitation, and drafts for that course. Admin
// publish remains the gate; nothing here publishes.
export default function ContributorDoorPage() {
  return <TeachStudio />;
}
