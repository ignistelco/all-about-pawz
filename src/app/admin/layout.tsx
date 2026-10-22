// The admin page IS the full shell (sidebar + header + content).
// No wrapper needed — the page renders its own layout.
// Prerender scope (owner doctrine, 2026-10-22): authenticated interiors
// are never statically prerendered — the build generates the public
// site only. This changes build/render mode only.
export const dynamic = "force-dynamic";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
