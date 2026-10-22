import type { ReactNode } from "react";

// Prerender scope (owner doctrine, 2026-10-22): authenticated interiors
// are never statically prerendered — the build generates the public
// site only. Passthrough layout: it exists solely to carry this route
// segment config for the account page (a client component, which
// cannot export segment config itself); it renders no chrome.
export const dynamic = "force-dynamic";

export default function AccountLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
