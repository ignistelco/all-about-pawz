import { permanentRedirect } from "next/navigation";
// Owner routing doctrine 2026-10-22: a true move forwards PERMANENTLY (308), never 307.

// Step 15: the Legal Center lives at /legal. The Developer Portal no
// longer hosts a legal section; this legacy address forwards to the
// developer & partner terms in the Legal Center.
export default function DevelopersLegalRedirect() {
  permanentRedirect("/legal/developers-partners");
}
