'use client';

import { TeachStudio } from '@/components/pawz/TeachStudio';

// Vet portal Teach section (registry: TELEMED_SECTIONS 'teach') — the
// vet/contributor authoring door, gated by instructor / vet-roster /
// accepted-contributor status in /api/vet/teach, never by admin scope.
export default function VetTeachPage() {
  return <TeachStudio />;
}
