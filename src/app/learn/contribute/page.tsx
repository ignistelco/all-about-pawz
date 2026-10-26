'use client';

import type { CSSProperties } from 'react';
import { TeachStudio } from '@/components/pawz/TeachStudio';
import { PortalThemeApplier } from '@/components/pawz/PortalThemeApplier';

// Contributor door — reachable by any signed-in identity, not only
// vet-portal accounts: an invited contributor who is not a vet lands
// here, accepts their invitation, and drafts for that course. Admin
// publish remains the gate; nothing here publishes.
const fontVars = {
  "--font-bar": "'DM Sans'",
  "--font-sans": "'DM Sans'",
  "--font-display": "'Questrial'",
} as CSSProperties;

export default function ContributorDoorPage() {
  return (
    <div className="pawz-theme min-h-screen bg-background text-foreground" style={fontVars}>
      <link rel="stylesheet" href="/fonts/fonts.css" />
      <PortalThemeApplier />
      <TeachStudio />
    </div>
  );
}
