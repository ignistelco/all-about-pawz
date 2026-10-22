import type { ReactNode } from "react";

// Prerender scope (owner doctrine, 2026-10-22): authenticated interiors
// are never statically prerendered — the build generates the public
// site only. Passthrough layout: it exists solely to carry this route
// segment config for the instructor pages (client components, which
// cannot export segment config themselves); it renders no chrome.
export const dynamic = "force-dynamic";

export default function LearnInstructorLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
