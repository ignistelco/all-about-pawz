import { permanentRedirect } from "next/navigation"

// /policies — RETIRED (owner ruling 2026-10-20): the standalone policies
// index is gone. Legal & Policies live in the Help Center, and every
// legal link on the site routes there. This stub keeps the legacy URL
// resolving to the Legal home instead of 404ing.
export default function PoliciesIndexRedirect() {
  permanentRedirect("/docs/legal")
}
