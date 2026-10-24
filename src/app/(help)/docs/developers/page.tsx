import { permanentRedirect } from "next/navigation";
// Owner routing doctrine 2026-10-22: a true move forwards PERMANENTLY (308), never 307.

// The Developer Portal is its own surface at /developers: this legacy
// Help Center address forwards there (the owner's ruling: developers
// never sit inside the Help Center).
export default function DevelopersRedirect() {
  permanentRedirect("/developers");
}
