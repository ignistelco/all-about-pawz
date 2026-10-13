import { redirect } from 'next/navigation';

// ============================================================================
// Health Records — merged into My Pets & Records (owner ruling 2026-10-13:
// "pets and my record should be combined"). The combined surface lives at
// /customer/pets: each pet card carries its profile AND its records
// (vaccination photos + notes, completed grooms with notes and price) on
// the same /api/customer/pets/records data this page used to render alone.
//
// This route stays as a DOOR, not a dead end: the nav's Records item and
// any bookmark land here and route straight into the combined surface.
// ============================================================================

export default function HealthRecordsPage() {
  redirect('/customer/pets');
}
